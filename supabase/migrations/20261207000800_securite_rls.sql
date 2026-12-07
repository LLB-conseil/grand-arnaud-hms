-- =====================================================================
-- Migration 0008 : permissions par rôle, RLS sur toutes les tables,
-- accès restreint Housekeeping (sans données client), Storage privé
-- =====================================================================
set search_path = public, extensions;

-- ---------------------------------------------------------------------
-- Catalogue des permissions
-- ---------------------------------------------------------------------
insert into public.permissions (code, module, label) values
  ('staff.basic','general','Accès de base (chambres, établissement, notifications)'),
  ('reservations.read','pms','Consulter les réservations et le planning'),
  ('reservations.write','pms','Créer / modifier des réservations, groupes, rooming lists'),
  ('guests.read','pms','Consulter les fiches clients'),
  ('guests.write','pms','Créer / modifier les fiches clients'),
  ('guests.sensitive','pms','Commentaires internes et données sensibles clients'),
  ('billing.read','facturation','Consulter factures et paiements'),
  ('billing.write','facturation','Préparer factures, encaissements, consommations'),
  ('billing.issue','facturation','Émettre une facture / un avoir (numérotation définitive)'),
  ('housekeeping.read','menage','Consulter le planning ménage'),
  ('housekeeping.write','menage','Mettre à jour le ménage'),
  ('maintenance.read','maintenance','Consulter les tickets'),
  ('maintenance.write','maintenance','Déclarer / traiter les tickets'),
  ('channels.read','pms','Consulter les connexions canaux'),
  ('crm.read','commercial','Consulter le CRM'),
  ('crm.write','commercial','Modifier le CRM'),
  ('events.read','evenementiel','Consulter les dossiers événementiels'),
  ('events.write','evenementiel','Modifier les dossiers événementiels'),
  ('function_sheets.read','evenementiel','Consulter les fiches de fonction'),
  ('quotes.read','commercial','Consulter devis et contrats'),
  ('quotes.write','commercial','Créer devis et contrats'),
  ('catalog.read','commercial','Consulter le catalogue'),
  ('catalog.write','commercial','Modifier le catalogue et les prix'),
  ('finance.read','finances','Consulter charges, budgets, compte d''exploitation'),
  ('finance.write','finances','Saisir charges et budgets'),
  ('finance.validate','finances','Valider les factures fournisseurs'),
  ('revenue.read','revenue','Consulter le Revenue Management'),
  ('revenue.write','revenue','Modifier tarifs, règles, décisions RM'),
  ('reports.read','rapports','Tableaux de bord direction et rapports'),
  ('data.export','general','Exporter des données'),
  ('audit.read','securite','Consulter le journal d''audit'),
  ('settings.admin','parametres','Paramétrage établissement, chambres, salles'),
  ('users.admin','securite','Gestion des utilisateurs et des droits');

insert into public.role_permissions (role, permission)
select 'direction'::public.app_role, code from public.permissions where code not in ('users.admin','settings.admin')
union all
select 'reception', unnest(array['staff.basic','reservations.read','reservations.write','guests.read','guests.write','guests.sensitive',
  'billing.read','billing.write','billing.issue','housekeeping.read','maintenance.read','maintenance.write','channels.read',
  'function_sheets.read','catalog.read'])
union all
select 'commercial', unnest(array['staff.basic','crm.read','crm.write','events.read','events.write','function_sheets.read',
  'quotes.read','quotes.write','catalog.read','billing.read','billing.write','guests.read','guests.write',
  'reservations.read','reservations.write'])
union all
select 'housekeeping', unnest(array['staff.basic','housekeeping.read','housekeeping.write','maintenance.write','function_sheets.read'])
union all
select 'technique', unnest(array['staff.basic','maintenance.read','maintenance.write','housekeeping.read','function_sheets.read'])
union all
select 'finance', unnest(array['staff.basic','finance.read','finance.write','finance.validate','billing.read','billing.write',
  'billing.issue','quotes.read','events.read','revenue.read','reports.read','data.export','catalog.read']);

-- ---------------------------------------------------------------------
-- RLS : activée sur TOUTES les tables du schéma public
-- ---------------------------------------------------------------------
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on public.%I from anon', t.tablename);
  end loop;
end $$;

-- Politiques standard : lecture si perm lecture OU écriture ; écriture si perm écriture
create or replace function pg_temp.std_policies(p_table text, p_read text[], p_write text[])
returns void language plpgsql as $$
declare r text; w text;
begin
  r := (select string_agg(format('(select public.has_perm(%L))', x), ' or ') from unnest(p_read || p_write) x);
  w := (select string_agg(format('(select public.has_perm(%L))', x), ' or ') from unnest(p_write) x);
  if r is not null then
    execute format('create policy %I on public.%I for select to authenticated using (%s)', p_table || '_select', p_table, r);
  end if;
  if w is not null then
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)', p_table || '_insert', p_table, w);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', p_table || '_update', p_table, w, w);
    execute format('create policy %I on public.%I for delete to authenticated using (%s)', p_table || '_delete', p_table, w);
  end if;
end $$;

select from pg_temp.std_policies('establishments',        '{staff.basic}', '{settings.admin}');
select from pg_temp.std_policies('settings',              '{staff.basic}', '{settings.admin}');
select from pg_temp.std_policies('room_types',            '{staff.basic,reservations.read,revenue.read}', '{settings.admin}');
select from pg_temp.std_policies('rooms',                 '{staff.basic,reservations.read,revenue.read}', '{settings.admin}');
select from pg_temp.std_policies('reservation_channels',  '{staff.basic,reservations.read,revenue.read}', '{settings.admin}');
select from pg_temp.std_policies('payment_methods',       '{staff.basic,billing.read}', '{settings.admin}');
select from pg_temp.std_policies('rate_plans',            '{reservations.read,revenue.read}', '{revenue.write}');
select from pg_temp.std_policies('room_rates',            '{reservations.read,revenue.read}', '{revenue.write}');
select from pg_temp.std_policies('guests',                '{guests.read}', '{guests.write}');
select from pg_temp.std_policies('guest_preferences',     '{guests.read}', '{guests.write}');
select from pg_temp.std_policies('guest_internal_notes',  '{}', '{guests.sensitive}');
select from pg_temp.std_policies('interactions',          '{guests.read,crm.read}', '{guests.write,crm.write}');
select from pg_temp.std_policies('groups',                '{reservations.read,events.read}', '{reservations.write}');
select from pg_temp.std_policies('reservations',          '{reservations.read}', '{reservations.write}');
select from pg_temp.std_policies('reservation_rooms',     '{reservations.read}', '{reservations.write}');
select from pg_temp.std_policies('reservation_room_nights','{reservations.read,revenue.read}', '{reservations.write}');
select from pg_temp.std_policies('room_allocations',      '{reservations.read,maintenance.read,revenue.read}', '{}');
select from pg_temp.std_policies('housekeeping_tasks',    '{housekeeping.read}', '{housekeeping.write}');
select from pg_temp.std_policies('equipment',             '{maintenance.read}', '{maintenance.write}');
select from pg_temp.std_policies('maintenance_tickets',   '{maintenance.read}', '{maintenance.write}');
select from pg_temp.std_policies('channel_connections',   '{channels.read}', '{settings.admin}');
select from pg_temp.std_policies('channel_sync_logs',     '{channels.read}', '{settings.admin}');
select from pg_temp.std_policies('external_bookings',     '{channels.read}', '{settings.admin}');
select from pg_temp.std_policies('companies',             '{crm.read,guests.read,billing.read}', '{crm.write,guests.write}');
select from pg_temp.std_policies('contacts',              '{crm.read,billing.read}', '{crm.write}');
select from pg_temp.std_policies('event_types',           '{events.read,crm.read}', '{settings.admin}');
select from pg_temp.std_policies('leads',                 '{crm.read}', '{crm.write}');
select from pg_temp.std_policies('event_spaces',          '{staff.basic,events.read}', '{settings.admin}');
select from pg_temp.std_policies('events',                '{events.read}', '{events.write}');
select from pg_temp.std_policies('event_space_bookings',  '{events.read}', '{events.write}');
select from pg_temp.std_policies('catalog_categories',    '{catalog.read}', '{catalog.write}');
select from pg_temp.std_policies('catalog_items',         '{catalog.read}', '{catalog.write}');
select from pg_temp.std_policies('price_lists',           '{catalog.read}', '{catalog.write}');
select from pg_temp.std_policies('catalog_prices',        '{catalog.read}', '{catalog.write}');
select from pg_temp.std_policies('event_services',        '{events.read}', '{events.write}');
select from pg_temp.std_policies('suppliers',             '{events.read,finance.read,maintenance.read}', '{events.write,finance.write}');
select from pg_temp.std_policies('event_suppliers',       '{events.read}', '{events.write}');
select from pg_temp.std_policies('event_tasks',           '{events.read}', '{events.write}');
select from pg_temp.std_policies('event_documents',       '{events.read}', '{events.write}');
select from pg_temp.std_policies('event_function_sheets', '{function_sheets.read,events.read}', '{}');
select from pg_temp.std_policies('reservation_charges',   '{billing.read}', '{billing.write}');
select from pg_temp.std_policies('quotes',                '{quotes.read}', '{quotes.write}');
select from pg_temp.std_policies('quote_items',           '{quotes.read}', '{quotes.write}');
select from pg_temp.std_policies('payment_schedules',     '{quotes.read,billing.read}', '{quotes.write,billing.write}');
select from pg_temp.std_policies('contracts',             '{quotes.read}', '{quotes.write}');
select from pg_temp.std_policies('invoices',              '{billing.read}', '{billing.write}');
select from pg_temp.std_policies('invoice_items',         '{billing.read}', '{billing.write}');
select from pg_temp.std_policies('payments',              '{billing.read}', '{billing.write}');
select from pg_temp.std_policies('expense_categories',    '{finance.read}', '{finance.write}');
select from pg_temp.std_policies('supplier_invoices',     '{finance.read}', '{finance.write}');
select from pg_temp.std_policies('financial_entries',     '{finance.read}', '{finance.write}');
select from pg_temp.std_policies('budgets',               '{finance.read,reports.read}', '{finance.write}');
select from pg_temp.std_policies('budget_months',         '{finance.read,reports.read}', '{finance.write}');
select from pg_temp.std_policies('seasons',               '{revenue.read}', '{revenue.write}');
select from pg_temp.std_policies('local_events',          '{revenue.read}', '{revenue.write}');
select from pg_temp.std_policies('pricing_rules',         '{revenue.read}', '{revenue.write}');
select from pg_temp.std_policies('historical_performance','{revenue.read,reports.read}', '{revenue.write}');
select from pg_temp.std_policies('otb_snapshots',         '{revenue.read}', '{}');
select from pg_temp.std_policies('pricing_recommendations','{revenue.read}', '{}');
select from pg_temp.std_policies('revenue_reviews',       '{revenue.read}', '{revenue.write}');
select from pg_temp.std_policies('automation_settings',   '{settings.admin,reports.read}', '{settings.admin}');
select from pg_temp.std_policies('automation_logs',       '{settings.admin,reports.read}', '{}');
select from pg_temp.std_policies('audit_logs',            '{audit.read}', '{}');
select from pg_temp.std_policies('permissions',           '{staff.basic,users.admin}', '{}');
select from pg_temp.std_policies('role_permissions',      '{users.admin}', '{users.admin}');
select from pg_temp.std_policies('user_permission_overrides','{users.admin}', '{users.admin}');
-- document_counters : aucune politique => aucun accès direct (RLS activée)

-- Statut chambre : visible par tous les rôles, modifiable par ménage / réception
create policy room_status_select on public.room_status for select to authenticated using (public.has_perm('staff.basic') or public.has_perm('reservations.read'));
create policy room_status_update on public.room_status for update to authenticated
  using (public.has_perm('housekeeping.write') or public.has_perm('reservations.write'))
  with check (public.has_perm('housekeeping.write') or public.has_perm('reservations.write'));

-- Profils : chacun voit les noms de l'équipe (affectations), ne modifie que le sien ; admin tout
create policy profiles_select on public.profiles for select to authenticated using (id = auth.uid() or public.has_perm('staff.basic') or public.has_perm('users.admin'));
create policy profiles_update_self on public.profiles for update to authenticated using (id = auth.uid())
  with check (id = auth.uid() and active = (select p.active from public.profiles p where p.id = auth.uid()));
create policy profiles_admin on public.profiles for all to authenticated using (public.has_perm('users.admin')) with check (public.has_perm('users.admin'));

-- Rôles : chacun voit les siens ; seul l'admin attribue (et ne peut pas s'auto-retirer le rôle admin)
create policy user_roles_select on public.user_roles for select to authenticated using (user_id = auth.uid() or public.has_perm('users.admin'));
create policy user_roles_write on public.user_roles for insert to authenticated with check (public.has_perm('users.admin'));
create policy user_roles_delete on public.user_roles for delete to authenticated
  using (public.has_perm('users.admin') and not (user_id = auth.uid() and role = 'admin'));

-- Notifications : destinataire nominatif ou rôle
create policy notifications_select on public.notifications for select to authenticated
  using (recipient_id = auth.uid() or (recipient_role is not null and public.has_role(recipient_role)) or public.has_role('admin') or public.has_role('direction'));
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_id = auth.uid() or (recipient_role is not null and public.has_role(recipient_role)) or public.has_role('admin'))
  with check (recipient_id = auth.uid() or (recipient_role is not null and public.has_role(recipient_role)) or public.has_role('admin'));

-- Interactions IA : chacun les siennes
create policy ai_select on public.ai_interactions for select to authenticated using (user_id = auth.uid() or public.has_perm('audit.read'));
create policy ai_insert on public.ai_interactions for insert to authenticated with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Vue Housekeeping SANS données client (minimisation RGPD)
-- ---------------------------------------------------------------------
create or replace function public.housekeeping_board(p_date date default current_date)
returns table (room_id uuid, room_number text, room_name text, hk_status public.hk_status, occupied boolean,
               assigned_to uuid, departure_today boolean, etd time, arrival_today boolean, eta time,
               stayover boolean, out_of_order boolean, task_id uuid, task_status public.task_status, priority int)
language sql stable security definer set search_path = public as $$
  select ro.id, ro.number, ro.name, s.hk_status, s.occupied, s.assigned_to,
         exists (select 1 from public.reservation_rooms rr join public.reservations r on r.id = rr.reservation_id
                  where rr.room_id = ro.id and rr.departure_date = p_date and r.status in ('confirmee','en_sejour','terminee')),
         (select r.etd from public.reservation_rooms rr join public.reservations r on r.id = rr.reservation_id
           where rr.room_id = ro.id and rr.departure_date = p_date and r.status in ('confirmee','en_sejour','terminee') limit 1),
         exists (select 1 from public.reservation_rooms rr join public.reservations r on r.id = rr.reservation_id
                  where rr.room_id = ro.id and rr.arrival_date = p_date and r.status in ('option','confirmee','en_sejour')),
         (select r.eta from public.reservation_rooms rr join public.reservations r on r.id = rr.reservation_id
           where rr.room_id = ro.id and rr.arrival_date = p_date and r.status in ('option','confirmee','en_sejour') limit 1),
         exists (select 1 from public.reservation_rooms rr join public.reservations r on r.id = rr.reservation_id
                  where rr.room_id = ro.id and rr.arrival_date < p_date and rr.departure_date > p_date and r.status = 'en_sejour'),
         exists (select 1 from public.room_allocations a where a.room_id = ro.id and a.kind = 'hors_service' and a.period @> p_date),
         t.id, t.status, t.priority
    from public.rooms ro
    join public.room_status s on s.room_id = ro.id
    left join lateral (select id, status, priority from public.housekeeping_tasks h
                        where h.room_id = ro.id and h.task_date = p_date and h.status <> 'annule'
                        order by priority limit 1) t on true
   where ro.active and (public.has_perm('housekeeping.read') or public.has_perm('reservations.read'))
   order by t.priority nulls last, ro.sort_order, ro.number
$$;

-- La génération d'une fiche de fonction exige un droit événementiel (sauf routine système)
create or replace function public.generate_function_sheet(p_event uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_new jsonb; v_last record; v_ver int;
begin
  if auth.uid() is not null and not (public.has_perm('events.write') or public.has_perm('events.read')) then
    raise exception 'Droit insuffisant';
  end if;
  v_new := public.build_function_sheet(p_event);
  if v_new is null then raise exception 'Dossier introuvable'; end if;
  select version, content into v_last from public.event_function_sheets where event_id = p_event order by version desc limit 1;
  if found and v_last.content = v_new then return v_last.version; end if;
  v_ver := coalesce(v_last.version, 0) + 1;
  insert into public.event_function_sheets (event_id, version, content, changes_summary, generated_by)
  values (p_event, v_ver, v_new,
          case when v_last.version is null then 'Création' else
            (select string_agg(k, ', ') from jsonb_object_keys(v_new) k where v_new->k is distinct from v_last.content->k) end,
          auth.uid());
  return v_ver;
end $$;

-- Fonctions : aucune pour les anonymes ; les fonctions internes ne sont pas appelables par l'API
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
alter default privileges in schema public revoke execute on functions from public, anon;
revoke execute on function public.sync_reservation_room(uuid) from authenticated;
revoke execute on function public.take_otb_snapshot(int) from authenticated;
revoke execute on function public.audit_row() from authenticated;
revoke execute on function public.build_function_sheet(uuid) from authenticated;
revoke execute on function public.next_document_number(uuid, text, date) from authenticated;
revoke execute on function public.notify(uuid, public.app_role, text, text, text, text, text, uuid, text) from authenticated;
revoke execute on function public.run_daily_automations(uuid) from authenticated;
revoke execute on function public.run_all_daily_automations() from authenticated;
revoke execute on function public.recompute_quote(uuid) from authenticated;
revoke execute on function public.recompute_invoice(uuid) from authenticated;

-- ---------------------------------------------------------------------
-- Supabase Storage : buckets privés + politiques (ignoré hors Supabase)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
      ('supplier-invoices', 'supplier-invoices', false, 15728640, array['application/pdf','image/jpeg','image/png','application/xml','text/xml']),
      ('event-documents', 'event-documents', false, 26214400, null),
      ('generated-documents', 'generated-documents', false, 10485760, array['application/pdf']),
      ('operations-photos', 'operations-photos', false, 10485760, array['image/jpeg','image/png','image/webp']),
      ('branding', 'branding', false, 5242880, array['image/jpeg','image/png','image/svg+xml','image/webp'])
    on conflict (id) do nothing;

    execute $p$create policy "gah_si_rw" on storage.objects for all to authenticated
      using (bucket_id = 'supplier-invoices' and public.has_perm('finance.read'))
      with check (bucket_id = 'supplier-invoices' and public.has_perm('finance.write'))$p$;
    execute $p$create policy "gah_evdoc_rw" on storage.objects for all to authenticated
      using (bucket_id = 'event-documents' and public.has_perm('events.read'))
      with check (bucket_id = 'event-documents' and public.has_perm('events.write'))$p$;
    -- documents générés (factures/devis PDF) : lecture, et dépôt uniquement par les Edge Functions (service role)
    execute $p$create policy "gah_gendoc_r" on storage.objects for select to authenticated
      using (bucket_id = 'generated-documents' and (public.has_perm('billing.read') or public.has_perm('quotes.read')))$p$;
    execute $p$create policy "gah_photos_rw" on storage.objects for all to authenticated
      using (bucket_id = 'operations-photos' and (public.has_perm('housekeeping.read') or public.has_perm('maintenance.read')))
      with check (bucket_id = 'operations-photos' and (public.has_perm('housekeeping.write') or public.has_perm('maintenance.write')))$p$;
    execute $p$create policy "gah_branding_r" on storage.objects for select to authenticated
      using (bucket_id = 'branding' and public.has_perm('staff.basic'))$p$;
    execute $p$create policy "gah_branding_w" on storage.objects for insert to authenticated
      with check (bucket_id = 'branding' and public.has_perm('settings.admin'))$p$;
  end if;
end $$;
