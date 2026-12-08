-- 2000 – Corrections issues de l'audit du 08/12/2026
-- E1 factures TTC exactes · E2 paiements au-delà du solde · E4 conservation des données
-- E5 journal des profils et de l'établissement · M3 modifications concurrentes · M5 formats de fichiers · M6 limitation RGPD

-- ---------------------------------------------------------------------
-- E5 – Journal : profils (activation, désactivation) et établissement (mentions légales)
-- ---------------------------------------------------------------------
drop trigger if exists trg_profiles_audit on public.profiles;
create trigger trg_profiles_audit after insert or delete or update on public.profiles
  for each row execute function public.audit_row();
drop trigger if exists trg_establishments_audit on public.establishments;
create trigger trg_establishments_audit after insert or delete or update on public.establishments
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- M5 – Documents d'événements : formats autorisés uniquement
-- ---------------------------------------------------------------------
do $do$ begin if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
update storage.buckets set allowed_mime_types = array[
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword', 'application/vnd.ms-excel', 'text/plain']
 where id = 'event-documents';
end if; end $do$;

-- ---------------------------------------------------------------------
-- E1 – Factures à prix TTC (hébergement) : la TVA est extraite du TTC affiché,
-- le total facturé est donc exactement le prix annoncé au client.
-- ---------------------------------------------------------------------
alter table public.invoice_items add column if not exists line_ttc numeric(12,2);
comment on column public.invoice_items.line_ttc is 'Montant TTC de la ligne quand le prix est exprimé TTC (hébergement, extras) ; la TVA du taux est alors extraite du TTC.';

create or replace function public.recompute_invoice(p_inv uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_ht numeric := 0; v_vat numeric := 0; v_bd jsonb := '[]'; r record; b_ht numeric; b_vat numeric;
begin
  for r in select vat_rate,
                  coalesce(sum(line_ht) filter (where line_ttc is null), 0) as ht_lines,
                  coalesce(sum(line_ttc) filter (where line_ttc is not null), 0) as ttc_lines
             from public.invoice_items where invoice_id = p_inv group by vat_rate order by vat_rate loop
    -- part HT : TVA calculée sur la base ; part TTC : base extraite du TTC, TVA = TTC – base
    b_ht  := r.ht_lines + round(r.ttc_lines / (1 + r.vat_rate / 100), 2);
    b_vat := round(r.ht_lines * r.vat_rate / 100, 2) + (r.ttc_lines - round(r.ttc_lines / (1 + r.vat_rate / 100), 2));
    v_ht := v_ht + b_ht; v_vat := v_vat + b_vat;
    v_bd := v_bd || jsonb_build_object('rate', r.vat_rate, 'base_ht', b_ht, 'vat', b_vat);
  end loop;
  perform set_config('app.recompute', 'on', true);
  update public.invoices set total_ht = v_ht, total_vat = v_vat, total_ttc = v_ht + v_vat, vat_breakdown = v_bd where id = p_inv;
  perform set_config('app.recompute', 'off', true);
end $$;

-- Une ligne par période au même tarif (« 3 nuits du 13/01 au 16/01/2028 ») plutôt qu'une ligne par nuit
create or replace function public.create_invoice_from_reservation(p_res uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare r record; v_inv uuid;
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant'; end if;
  select * into r from public.reservations where id = p_res;
  if not found then raise exception 'Réservation introuvable'; end if;
  insert into public.invoices (establishment_id, kind, activity, reservation_id, guest_id, due_date)
  values (r.establishment_id, 'facture', 'hebergement', r.id, r.guest_id, r.departure_date) returning id into v_inv;

  insert into public.invoice_items (invoice_id, label, nature, service_date, quantity, unit_price_ht, vat_rate, line_ttc, sort_order)
  select v_inv,
         'Hébergement – ' || g.type_name || coalesce(' – ' || g.room_label, '') || ' – ' || g.nights || case when g.nights > 1 then ' nuits' else ' nuit' end
           || ' du ' || to_char(g.first_night, 'DD/MM/YYYY') || ' au ' || to_char(g.last_night + 1, 'DD/MM/YYYY'),
         'hebergement', g.first_night, g.nights, round(g.rate_ttc / (1 + g.vat_rate / 100), 4), g.vat_rate, g.rate_ttc * g.nights, 0
    from (select rt.name as type_name, coalesce(ro.name, ro.number) as room_label, n.rate_ttc, n.vat_rate,
                 count(*) as nights, min(n.stay_date) as first_night, max(n.stay_date) as last_night
            from public.reservation_rooms rr
            join public.reservation_room_nights n on n.reservation_room_id = rr.id
            join public.room_types rt on rt.id = rr.room_type_id
            left join public.rooms ro on ro.id = rr.room_id
           where rr.reservation_id = p_res
           group by rr.id, rt.name, ro.name, ro.number, n.rate_ttc, n.vat_rate) g
   order by g.first_night;

  insert into public.invoice_items (invoice_id, label, nature, service_date, quantity, unit_price_ht, vat_rate, line_ttc, sort_order)
  select v_inv, c.label, c.nature, c.charge_date, c.quantity, round(c.unit_price_ttc / (1 + c.vat_rate / 100), 4), c.vat_rate,
         round(c.quantity * c.unit_price_ttc, 2), 1
    from public.reservation_charges c where c.reservation_id = p_res and c.invoiced_in is null;
  update public.reservation_charges set invoiced_in = v_inv where reservation_id = p_res and invoiced_in is null;
  return v_inv;
end $$;

-- L'avoir reprend aussi le TTC des lignes, pour annuler exactement la facture
create or replace function public.create_credit_note(p_invoice uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare i record; v_av uuid;
begin
  if not public.has_perm('billing.issue') then raise exception 'Droit insuffisant'; end if;
  select * into i from public.invoices where id = p_invoice;
  if i.status <> 'emise' or i.kind in ('avoir','proforma') then raise exception 'Seule une facture émise peut faire l''objet d''un avoir'; end if;
  insert into public.invoices (establishment_id, kind, activity, reservation_id, event_id, guest_id, contact_id, company_id, credited_invoice_id, notes)
  values (i.establishment_id, 'avoir', i.activity, i.reservation_id, i.event_id, i.guest_id, i.contact_id, i.company_id,
          i.id, 'Avoir sur facture ' || i.number || ' – ' || coalesce(p_reason, ''))
  returning id into v_av;
  insert into public.invoice_items (invoice_id, label, nature, service_date, quantity, unit_price_ht, discount_pct, vat_rate, line_ttc, sort_order)
  select v_av, label, nature, service_date, -quantity, unit_price_ht, discount_pct, vat_rate, -line_ttc, sort_order
    from public.invoice_items where invoice_id = p_invoice;
  return v_av;
end $$;

-- ---------------------------------------------------------------------
-- E2 – Un encaissement ne peut pas dépasser ce qui reste dû (saisie 5 000 au lieu de 500)
-- Les remboursements (montant négatif) restent possibles.
-- ---------------------------------------------------------------------
create or replace function public.trg_payments_overpayment()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_due numeric; v_paid numeric; v_label text;
begin
  if new.amount <= 0 then return new; end if;
  if tg_op = 'UPDATE' and new.amount = old.amount and new.invoice_id is not distinct from old.invoice_id
     and new.reservation_id is not distinct from old.reservation_id and new.event_id is not distinct from old.event_id then
    return new;
  end if;
  if new.invoice_id is not null then
    select i.total_ttc + coalesce((select sum(a.total_ttc) from public.invoices a where a.credited_invoice_id = i.id and a.status = 'emise'), 0)
      into v_due from public.invoices i where i.id = new.invoice_id;
    select coalesce(sum(amount), 0) into v_paid from public.payments where invoice_id = new.invoice_id and id <> new.id;
    v_label := 'la facture';
  elsif new.reservation_id is not null then
    select total_ttc into v_due from public.v_reservation_balance where reservation_id = new.reservation_id;
    select coalesce(sum(amount), 0) into v_paid from public.payments where reservation_id = new.reservation_id and id <> new.id;
    v_label := 'la réservation';
  elsif new.event_id is not null then
    select signed_ttc into v_due from public.v_event_balance where event_id = new.event_id;
    select coalesce(sum(amount), 0) into v_paid from public.payments where event_id = new.event_id and id <> new.id;
    v_label := 'le dossier';
  end if;
  if v_due is not null and v_due > 0 and new.amount > v_due - v_paid + 0.01 then
    raise exception 'Montant supérieur au reste à payer de % (% €). Vérifiez la saisie ; un trop-perçu se règle par un remboursement.',
      v_label, replace(to_char(greatest(v_due - v_paid, 0), 'FM999999990.00'), '.', ',') using errcode = 'P0001', hint = 'TROP_PERCU';
  end if;
  return new;
end $$;
drop trigger if exists trg_payments_zz_overpayment on public.payments;
create trigger trg_payments_zz_overpayment before insert or update on public.payments
  for each row execute function public.trg_payments_overpayment();

-- ---------------------------------------------------------------------
-- M3 – Deux personnes sur la même réservation : la seconde est prévenue au lieu d'écraser
-- ---------------------------------------------------------------------
drop trigger if exists trg_reservations_aa_version on public.reservations;
drop function if exists public.trg_reservations_version();
create or replace function public.save_reservation(p jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_guest uuid := nullif(p->>'guest_id', '')::uuid;
  v_est uuid := (p->>'establishment_id')::uuid;
  v_rr uuid;
  v_status public.reservation_status := coalesce(nullif(p->>'status', ''), 'demande')::public.reservation_status;
begin
  -- M3 : version attendue (date de dernière modification lue à l'ouverture) ; verrou pour sérialiser
  if v_id is not null and coalesce(p->>'expected_updated_at', '') <> '' then
    if (select updated_at from public.reservations where id = v_id for update) is distinct from (p->>'expected_updated_at')::timestamptz then
      raise exception 'Cette réservation vient d''être modifiée par une autre personne. Fermez-la et rouvrez-la pour voir la dernière version.'
        using errcode = 'P0001', hint = 'VERSION_PERIMEE';
    end if;
  end if;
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

-- ---------------------------------------------------------------------
-- M6 – Limitation du traitement (RGPD art. 18)
-- ---------------------------------------------------------------------
alter table public.guests add column if not exists processing_restricted boolean not null default false;
alter table public.contacts add column if not exists processing_restricted boolean not null default false;

-- ---------------------------------------------------------------------
-- E4 – Conservation : repérage des fiches dont la durée est dépassée, anonymisation en lot
-- Durées par défaut 3 ans (recommandation CNIL pour la prospection) : à valider par le responsable.
-- Les factures restent conservées 10 ans (identité figée à l'émission).
-- ---------------------------------------------------------------------
insert into public.automation_settings (establishment_id, code, label, enabled, params)
select id, 'conservation_donnees', 'Conservation des données personnelles (RGPD)', true, '{"clients_annees": 3, "prospects_annees": 3}'::jsonb
  from public.establishments
on conflict (establishment_id, code) do nothing;

create or replace function public.retention_candidates()
returns table (kind text, id uuid, name text, last_activity date)
language plpgsql stable security definer set search_path = public as $$
declare v_est uuid; v_c int; v_p int;
begin
  if not public.has_perm('gdpr.manage') then raise exception 'Droit insuffisant'; end if;
  v_est := coalesce((select pr.default_establishment_id from public.profiles pr where pr.id = auth.uid()),
                    (select e.id from public.establishments e order by e.created_at limit 1));
  v_c := public.automation_param(v_est, 'conservation_donnees', 'clients_annees', 3)::int;
  v_p := public.automation_param(v_est, 'conservation_donnees', 'prospects_annees', 3)::int;
  return query
  select 'client'::text, g.id, concat_ws(' ', g.first_name, g.last_name),
         greatest(g.updated_at::date, coalesce((select max(r.departure_date) from public.reservations r where r.guest_id = g.id), g.created_at::date))
    from public.guests g
   where g.anonymized_at is null and g.establishment_id = v_est
     and greatest(g.updated_at::date, coalesce((select max(r.departure_date) from public.reservations r where r.guest_id = g.id), g.created_at::date))
         < current_date - make_interval(years => v_c)
     and not exists (select 1 from public.reservations r where r.guest_id = g.id and r.departure_date >= current_date)
  union all
  select 'contact'::text, c.id, concat_ws(' ', c.first_name, c.last_name),
         greatest(c.updated_at::date,
                  coalesce((select max(l.updated_at)::date from public.leads l where l.contact_id = c.id), c.created_at::date),
                  coalesce((select max(e.end_at)::date from public.events e where e.contact_id = c.id), c.created_at::date),
                  coalesce((select max(i.occurred_at)::date from public.interactions i where i.contact_id = c.id), c.created_at::date))
    from public.contacts c
   where c.anonymized_at is null and c.establishment_id = v_est
     and greatest(c.updated_at::date,
                  coalesce((select max(l.updated_at)::date from public.leads l where l.contact_id = c.id), c.created_at::date),
                  coalesce((select max(e.end_at)::date from public.events e where e.contact_id = c.id), c.created_at::date),
                  coalesce((select max(i.occurred_at)::date from public.interactions i where i.contact_id = c.id), c.created_at::date))
         < current_date - make_interval(years => v_p)
     and not exists (select 1 from public.events e where e.contact_id = c.id and e.end_at >= now() and e.status not in ('annule','perdu'));
end $$;
revoke execute on function public.retention_candidates() from public, anon;
grant execute on function public.retention_candidates() to authenticated;

create or replace function public.anonymize_expired()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.has_perm('gdpr.manage') then raise exception 'Droit insuffisant'; end if;
  for r in select * from public.retention_candidates() loop
    if r.kind = 'client' then perform public.anonymize_guest(r.id, 'Durée de conservation dépassée');
    else perform public.anonymize_contact(r.id, 'Durée de conservation dépassée'); end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.anonymize_expired() from public, anon;
grant execute on function public.anonymize_expired() to authenticated;

-- Alerte hebdomadaire à la direction (rien n'est effacé sans une action humaine)
create or replace function public.retention_weekly_check()
returns void language plpgsql security definer set search_path = public as $$
declare e record; v_c int; v_p int; n int;
begin
  for e in select id from public.establishments loop
    if not public.automation_enabled(e.id, 'conservation_donnees') then continue; end if;
    v_c := public.automation_param(e.id, 'conservation_donnees', 'clients_annees', 3)::int;
    v_p := public.automation_param(e.id, 'conservation_donnees', 'prospects_annees', 3)::int;
    select (select count(*) from public.guests g where g.establishment_id = e.id and g.anonymized_at is null
              and greatest(g.updated_at::date, coalesce((select max(r.departure_date) from public.reservations r where r.guest_id = g.id), g.created_at::date)) < current_date - make_interval(years => v_c)
              and not exists (select 1 from public.reservations r where r.guest_id = g.id and r.departure_date >= current_date))
         + (select count(*) from public.contacts c where c.establishment_id = e.id and c.anonymized_at is null
              and greatest(c.updated_at::date, coalesce((select max(l.updated_at)::date from public.leads l where l.contact_id = c.id), c.created_at::date),
                           coalesce((select max(ev.end_at)::date from public.events ev where ev.contact_id = c.id), c.created_at::date)) < current_date - make_interval(years => v_p))
      into n;
    if n > 0 then
      perform public.notify(e.id, 'direction', 'conservation', 'attention', n || ' fiche(s) dépassent la durée de conservation',
        'Paramètres › Automatisations et IA › Conservation des données : vérifiez puis anonymisez.', null, null,
        'conservation:' || to_char(current_date, 'IYYY-IW'));
    end if;
  end loop;
end $$;
revoke execute on function public.retention_weekly_check() from public, anon, authenticated;

do $do$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('gah-conservation') where exists (select 1 from cron.job where jobname = 'gah-conservation');
    perform cron.schedule('gah-conservation', '0 6 * * 1', 'select public.retention_weekly_check()');
  end if;
end $do$;
