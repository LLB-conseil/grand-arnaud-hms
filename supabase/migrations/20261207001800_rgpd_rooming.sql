-- 1800 – Phase 7 : droits RGPD (accès / effacement) et rooming lists de groupes
set search_path = public, extensions;

insert into public.permissions (code, module, label)
values ('gdpr.manage', 'securite', 'Exporter ou anonymiser les données d''un client (RGPD)')
on conflict (code) do nothing;
insert into public.role_permissions (role, permission) values ('direction', 'gdpr.manage') on conflict do nothing;

-- ---------------------------------------------------------------------
-- Journal d'audit : caviardage contrôlé des données personnelles lors d'une anonymisation
-- (le journal reste non modifiable par ailleurs ; seules les valeurs personnelles sont masquées)
-- ---------------------------------------------------------------------
create or replace function public.audit_logs_protect()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' and current_setting('app.audit_purge', true) = 'on' then
    return old;
  end if;
  if tg_op = 'UPDATE' and current_setting('app.audit_redact', true) = 'on'
     and new.id = old.id and new.occurred_at = old.occurred_at and new.action = old.action
     and new.actor_id is not distinct from old.actor_id and new.table_name is not distinct from old.table_name
     and new.record_id is not distinct from old.record_id and new.context = old.context then
    return new;
  end if;
  raise exception 'Le journal d''audit est en lecture seule';
end $$;

create or replace function public.jsonb_redact(j jsonb, p_keys text[])
returns jsonb language sql immutable set search_path = public as $$
  select case when j is null then null else
    (select coalesce(jsonb_object_agg(k, case when k = any(p_keys) and v <> 'null'::jsonb then '"[anonymisé]"'::jsonb else v end), '{}'::jsonb)
       from jsonb_each(j) as e(k, v)) end
$$;

create or replace function public.redact_audit(p_tables text[], p_person uuid, p_fk text, p_keys text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.audit_redact', 'on', true);
  update public.audit_logs
     set old_data = public.jsonb_redact(old_data, p_keys), new_data = public.jsonb_redact(new_data, p_keys)
   where table_name = any(p_tables)
     and (record_id = p_person::text or old_data->>p_fk = p_person::text or new_data->>p_fk = p_person::text);
  perform set_config('app.audit_redact', 'off', true);
end $$;
revoke execute on function public.redact_audit(text[], uuid, text, text[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Droit d'accès : export complet des données d'un client hébergement
-- ---------------------------------------------------------------------
create or replace function public.export_guest_data(p_guest uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.has_perm('gdpr.manage') then raise exception 'Droit insuffisant'; end if;
  if not exists (select 1 from public.guests where id = p_guest) then raise exception 'Client introuvable'; end if;
  select jsonb_build_object(
    'export_du', now(),
    'responsable_du_traitement', (select jsonb_build_object('nom', e.name, 'adresse', concat_ws(' ', e.address_line, e.postal_code, e.city), 'email', e.email, 'telephone', e.phone)
                                    from public.establishments e join public.guests g on g.establishment_id = e.id where g.id = p_guest),
    'identite', (select to_jsonb(g) - 'establishment_id' from public.guests g where g.id = p_guest),
    'preferences', coalesce((select jsonb_agg(jsonb_build_object('categorie', category, 'valeur', value, 'le', created_at)) from public.guest_preferences where guest_id = p_guest), '[]'),
    'commentaires_internes', coalesce((select jsonb_agg(jsonb_build_object('note', note, 'le', created_at)) from public.guest_internal_notes where guest_id = p_guest), '[]'),
    'sejours', coalesce((select jsonb_agg(jsonb_build_object('numero', r.number, 'statut', r.status, 'arrivee', r.arrival_date, 'depart', r.departure_date,
                          'adultes', r.adults, 'enfants', r.children, 'demandes_particulieres', r.special_requests, 'motif', r.stay_purpose,
                          'occupants', (select jsonb_agg(rr.occupant_name) from public.reservation_rooms rr where rr.reservation_id = r.id and rr.occupant_name is not null))
                          order by r.arrival_date) from public.reservations r where r.guest_id = p_guest), '[]'),
    'echanges', coalesce((select jsonb_agg(jsonb_build_object('type', kind, 'objet', subject, 'contenu', body, 'le', occurred_at) order by occurred_at) from public.interactions where guest_id = p_guest), '[]'),
    'factures', coalesce((select jsonb_agg(jsonb_build_object('numero', number, 'type', kind, 'date', issue_date, 'total_ttc', total_ttc) order by issue_date)
                          from public.invoices where guest_id = p_guest and status = 'emise'), '[]'),
    'paiements', coalesce((select jsonb_agg(jsonb_build_object('date', p.received_on, 'montant', p.amount, 'reference', p.reference))
                           from public.payments p join public.reservations r on r.id = p.reservation_id where r.guest_id = p_guest), '[]'),
    'contacts_commerciaux_lies', coalesce((select jsonb_agg(to_jsonb(c) - 'establishment_id') from public.contacts c where c.guest_id = p_guest), '[]')
  ) into v;
  insert into public.audit_logs (actor_id, action, table_name, record_id, context)
  values (auth.uid(), 'EXPORT', 'guests', p_guest::text, jsonb_build_object('motif', 'droit d''accès RGPD'));
  return v;
end $$;
revoke execute on function public.export_guest_data(uuid) from public, anon;
grant execute on function public.export_guest_data(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Droit à l'effacement : anonymisation d'un client hébergement
-- Les factures émises sont conservées (obligation légale de 10 ans) avec l'identité figée à l'émission.
-- ---------------------------------------------------------------------
create or replace function public.anonymize_guest(p_guest uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_keys text[] := array['first_name','last_name','email','phone','address_line','postal_code','city','country','note','value',
                               'occupant_name','special_requests','subject','body','payer_name','partner_first_name','partner_last_name','job_title'];
begin
  if not public.has_perm('gdpr.manage') then raise exception 'Droit insuffisant'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Indiquez le motif (demande du client, fin de conservation…)'; end if;
  if exists (select 1 from public.guests where id = p_guest and anonymized_at is not null) then raise exception 'Client déjà anonymisé'; end if;
  if exists (select 1 from public.reservations where guest_id = p_guest
              and status in ('demande','option','confirmee','en_sejour') and departure_date >= current_date) then
    raise exception 'Ce client a un séjour en cours ou à venir : anonymisation impossible pour l''instant';
  end if;

  update public.guests set first_name = null, last_name = 'Client anonymisé', email = null, phone = null, address_line = null,
         postal_code = null, city = null, country = null, marketing_consent = false, marketing_consent_at = null, anonymized_at = now()
   where id = p_guest;
  delete from public.guest_preferences where guest_id = p_guest;
  delete from public.guest_internal_notes where guest_id = p_guest;
  update public.reservations set special_requests = null where guest_id = p_guest;
  update public.reservation_rooms set occupant_name = null where reservation_id in (select id from public.reservations where guest_id = p_guest);
  update public.interactions set subject = '[anonymisé]', body = null where guest_id = p_guest;
  update public.payments set payer_name = null where reservation_id in (select id from public.reservations where guest_id = p_guest);

  perform public.redact_audit(array['guests','guest_preferences','guest_internal_notes','interactions'], p_guest, 'guest_id', v_keys);
  perform public.redact_audit(array['reservations'], p_guest, 'guest_id', v_keys);
  insert into public.audit_logs (actor_id, action, table_name, record_id, context)
  values (auth.uid(), 'ANONYMIZE', 'guests', p_guest::text, jsonb_build_object('motif', p_reason));
end $$;
revoke execute on function public.anonymize_guest(uuid, text) from public, anon;
grant execute on function public.anonymize_guest(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Mêmes droits pour un contact commercial (mariés, organisateurs de séminaires…)
-- ---------------------------------------------------------------------
create or replace function public.export_contact_data(p_contact uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.has_perm('gdpr.manage') then raise exception 'Droit insuffisant'; end if;
  if not exists (select 1 from public.contacts where id = p_contact) then raise exception 'Contact introuvable'; end if;
  select jsonb_build_object(
    'export_du', now(),
    'responsable_du_traitement', (select jsonb_build_object('nom', e.name, 'adresse', concat_ws(' ', e.address_line, e.postal_code, e.city), 'email', e.email, 'telephone', e.phone)
                                    from public.establishments e join public.contacts c on c.establishment_id = e.id where c.id = p_contact),
    'identite', (select to_jsonb(c) - 'establishment_id' from public.contacts c where c.id = p_contact),
    'societe', (select co.name from public.companies co join public.contacts c on c.company_id = co.id where c.id = p_contact),
    'demandes', coalesce((select jsonb_agg(jsonb_build_object('titre', title, 'etape', stage, 'date_souhaitee', desired_date, 'personnes', guests_count,
                          'budget', budget_estimate, 'besoins', needs, 'cree_le', created_at)) from public.leads where contact_id = p_contact), '[]'),
    'evenements', coalesce((select jsonb_agg(jsonb_build_object('reference', reference, 'titre', title, 'statut', status, 'debut', start_at, 'fin', end_at, 'personnes', guests_count))
                            from public.events where contact_id = p_contact), '[]'),
    'devis', coalesce((select jsonb_agg(jsonb_build_object('numero', number, 'version', version, 'statut', status, 'total_ttc', total_ttc, 'envoye_le', sent_at, 'accepte_le', accepted_at))
                       from public.quotes where contact_id = p_contact), '[]'),
    'factures', coalesce((select jsonb_agg(jsonb_build_object('numero', number, 'type', kind, 'date', issue_date, 'total_ttc', total_ttc))
                          from public.invoices where contact_id = p_contact and status = 'emise'), '[]'),
    'echanges', coalesce((select jsonb_agg(jsonb_build_object('type', kind, 'objet', subject, 'contenu', body, 'le', occurred_at) order by occurred_at)
                          from public.interactions where contact_id = p_contact), '[]')
  ) into v;
  insert into public.audit_logs (actor_id, action, table_name, record_id, context)
  values (auth.uid(), 'EXPORT', 'contacts', p_contact::text, jsonb_build_object('motif', 'droit d''accès RGPD'));
  return v;
end $$;
revoke execute on function public.export_contact_data(uuid) from public, anon;
grant execute on function public.export_contact_data(uuid) to authenticated;

create or replace function public.anonymize_contact(p_contact uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_keys text[] := array['first_name','last_name','partner_first_name','partner_last_name','email','phone','address_line','postal_code','city',
                               'job_title','subject','body','needs','title','next_action','lost_reason','internal_notes','day_of_info'];
begin
  if not public.has_perm('gdpr.manage') then raise exception 'Droit insuffisant'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Indiquez le motif (demande de la personne, fin de conservation…)'; end if;
  if exists (select 1 from public.contacts where id = p_contact and anonymized_at is not null) then raise exception 'Contact déjà anonymisé'; end if;
  if exists (select 1 from public.events where contact_id = p_contact and status in ('demande','option','confirme','en_cours') and end_at >= now()) then
    raise exception 'Ce contact a un événement en cours ou à venir : anonymisation impossible pour l''instant';
  end if;

  update public.contacts set first_name = null, last_name = 'Contact anonymisé', partner_first_name = null, partner_last_name = null,
         email = null, phone = null, address_line = null, postal_code = null, city = null, job_title = null,
         marketing_consent = false, anonymized_at = now()
   where id = p_contact;
  update public.leads set title = 'Demande anonymisée', needs = null, next_action = null, lost_reason = null where contact_id = p_contact;
  update public.events set title = 'Événement anonymisé ' || reference, internal_notes = null, day_of_info = null where contact_id = p_contact;
  update public.interactions set subject = '[anonymisé]', body = null where contact_id = p_contact;

  perform public.redact_audit(array['contacts','leads','events','interactions'], p_contact, 'contact_id', v_keys);
  insert into public.audit_logs (actor_id, action, table_name, record_id, context)
  values (auth.uid(), 'ANONYMIZE', 'contacts', p_contact::text, jsonb_build_object('motif', p_reason));
end $$;
revoke execute on function public.anonymize_contact(uuid, text) from public, anon;
grant execute on function public.anonymize_contact(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Rooming lists : rattachement des réservations à un groupe et nom des occupants
-- ---------------------------------------------------------------------
create or replace function public.save_reservation(p jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_guest uuid := nullif(p->>'guest_id', '')::uuid;
  v_est uuid := (p->>'establishment_id')::uuid;
  v_rr uuid;
  v_status public.reservation_status := coalesce(nullif(p->>'status', ''), 'demande')::public.reservation_status;
begin
  if v_guest is null then
    if coalesce(p->'guest'->>'last_name', '') = '' then raise exception 'Le nom du client est obligatoire'; end if;
    insert into public.guests (establishment_id, first_name, last_name, email, phone, address_line, postal_code, city, country)
    values (v_est, nullif(p->'guest'->>'first_name', ''), p->'guest'->>'last_name', nullif(p->'guest'->>'email', ''),
            nullif(p->'guest'->>'phone', ''), nullif(p->'guest'->>'address_line', ''), nullif(p->'guest'->>'postal_code', ''),
            nullif(p->'guest'->>'city', ''), nullif(p->'guest'->>'country', ''))
    returning id into v_guest;
  end if;

  if v_id is null then
    insert into public.reservations (establishment_id, guest_id, channel_id, status, arrival_date, departure_date, adults, children,
           rate_plan_id, stay_purpose, special_requests, booking_conditions, cancellation_policy, deposit_required, option_expires_at,
           external_ref, eta, etd, group_id)
    values (v_est, v_guest, (p->>'channel_id')::uuid, 'demande', (p->>'arrival_date')::date, (p->>'departure_date')::date,
            coalesce((p->>'adults')::int, 1), coalesce((p->>'children')::int, 0), nullif(p->>'rate_plan_id', '')::uuid,
            nullif(p->>'stay_purpose', ''), nullif(p->>'special_requests', ''), nullif(p->>'booking_conditions', ''),
            nullif(p->>'cancellation_policy', ''), coalesce((p->>'deposit_required')::numeric, 0),
            nullif(p->>'option_expires_at', '')::timestamptz, nullif(p->>'external_ref', ''),
            nullif(p->>'eta', '')::time, nullif(p->>'etd', '')::time, nullif(p->>'group_id', '')::uuid)
    returning id into v_id;
    insert into public.reservation_rooms (reservation_id, room_type_id, room_id, arrival_date, departure_date, adults, children,
           nightly_rate_ttc, occupant_name)
    values (v_id, (p->>'room_type_id')::uuid, nullif(p->>'room_id', '')::uuid, (p->>'arrival_date')::date, (p->>'departure_date')::date,
            coalesce((p->>'adults')::int, 1), coalesce((p->>'children')::int, 0), coalesce((p->>'nightly_rate_ttc')::numeric, 0),
            nullif(p->>'occupant_name', ''));
  else
    select id into v_rr from public.reservation_rooms where reservation_id = v_id order by created_at limit 1;
    if v_rr is null then
      insert into public.reservation_rooms (reservation_id, room_type_id, room_id, arrival_date, departure_date, nightly_rate_ttc, occupant_name)
      values (v_id, (p->>'room_type_id')::uuid, nullif(p->>'room_id', '')::uuid, (p->>'arrival_date')::date,
              (p->>'departure_date')::date, coalesce((p->>'nightly_rate_ttc')::numeric, 0), nullif(p->>'occupant_name', ''));
    else
      update public.reservation_rooms set
        room_type_id = (p->>'room_type_id')::uuid, room_id = nullif(p->>'room_id', '')::uuid,
        arrival_date = (p->>'arrival_date')::date, departure_date = (p->>'departure_date')::date,
        adults = coalesce((p->>'adults')::int, 1), children = coalesce((p->>'children')::int, 0),
        nightly_rate_ttc = coalesce((p->>'nightly_rate_ttc')::numeric, 0),
        occupant_name = case when p ? 'occupant_name' then nullif(p->>'occupant_name', '') else occupant_name end
      where id = v_rr;
    end if;
    update public.reservations set
      guest_id = v_guest, channel_id = (p->>'channel_id')::uuid,
      arrival_date = (p->>'arrival_date')::date, departure_date = (p->>'departure_date')::date,
      adults = coalesce((p->>'adults')::int, 1), children = coalesce((p->>'children')::int, 0),
      rate_plan_id = nullif(p->>'rate_plan_id', '')::uuid, stay_purpose = nullif(p->>'stay_purpose', ''),
      special_requests = nullif(p->>'special_requests', ''), booking_conditions = nullif(p->>'booking_conditions', ''),
      cancellation_policy = nullif(p->>'cancellation_policy', ''),
      deposit_required = coalesce((p->>'deposit_required')::numeric, 0),
      option_expires_at = nullif(p->>'option_expires_at', '')::timestamptz, external_ref = nullif(p->>'external_ref', ''),
      eta = nullif(p->>'eta', '')::time, etd = nullif(p->>'etd', '')::time,
      group_id = case when p ? 'group_id' then nullif(p->>'group_id', '')::uuid else group_id end
    where id = v_id;
  end if;

  update public.reservations set status = v_status where id = v_id and status is distinct from v_status;
  return v_id;
end $$;

-- Vue de la rooming list (droits de l'utilisateur appliqués)
create or replace view public.v_rooming_list with (security_invoker = true) as
select r.group_id, r.id as reservation_id, r.number, r.status, rr.id as reservation_room_id, rr.room_id, ro.number as room_number, ro.name as room_name,
       rr.arrival_date, rr.departure_date, rr.adults, rr.children, rr.occupant_name, rr.nightly_rate_ttc,
       g.id as guest_id, g.first_name, g.last_name, r.special_requests, r.eta
  from public.reservations r
  join public.reservation_rooms rr on rr.reservation_id = r.id
  left join public.rooms ro on ro.id = rr.room_id
  join public.guests g on g.id = r.guest_id
 where r.group_id is not null;
