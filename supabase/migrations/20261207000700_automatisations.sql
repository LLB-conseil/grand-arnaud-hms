-- =====================================================================
-- Migration 0007 : notifications, automatisations traçables et
-- désactivables, journal des interactions IA, routine quotidienne
-- =====================================================================
set search_path = public, extensions;

create table public.automation_settings (
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  code             text not null,
  label            text not null,
  enabled          boolean not null default true,
  params           jsonb not null default '{}'::jsonb,
  primary key (establishment_id, code)
);
create trigger trg_auto_settings_audit after insert or update or delete on public.automation_settings
  for each row execute function public.audit_row();

create or replace function public.automation_enabled(p_est uuid, p_code text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.automation_settings where establishment_id = p_est and code = p_code), true)
$$;
create or replace function public.automation_param(p_est uuid, p_code text, p_key text, p_default numeric)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select (params->>p_key)::numeric from public.automation_settings where establishment_id = p_est and code = p_code), p_default)
$$;

create table public.automation_logs (
  id               bigint generated always as identity primary key,
  establishment_id uuid references public.establishments(id),
  code             text not null,
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  status           text not null check (status in ('succes','echec','ignoree')),
  items            int not null default 0,
  details          jsonb,
  error_message    text
);

create table public.notifications (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  recipient_id     uuid references public.profiles(id) on delete cascade,
  recipient_role   public.app_role,
  kind             text not null,
  severity         text not null default 'info' check (severity in ('info','attention','urgent')),
  title            text not null,
  body             text,
  link_table       text,
  link_id          uuid,
  dedupe_key       text,
  created_at       timestamptz not null default now(),
  read_at          timestamptz,
  check (recipient_id is not null or recipient_role is not null)
);
create unique index notifications_dedupe_uidx on public.notifications (establishment_id, dedupe_key) where dedupe_key is not null;
create index notifications_unread_idx on public.notifications (recipient_role, recipient_id) where read_at is null;

create or replace function public.notify(p_est uuid, p_role public.app_role, p_kind text, p_sev text, p_title text,
                                         p_body text, p_table text, p_id uuid, p_dedupe text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (establishment_id, recipient_role, kind, severity, title, body, link_table, link_id, dedupe_key)
  values (p_est, p_role, p_kind, p_sev, p_title, p_body, p_table, p_id, p_dedupe)
  on conflict (establishment_id, dedupe_key) where dedupe_key is not null do nothing;
  return found;
end $$;
revoke execute on function public.notify(uuid, public.app_role, text, text, text, text, text, uuid, text) from public, anon, authenticated;

-- Journal des questions posées à l'assistant (conservation limitée)
create table public.ai_interactions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles(id) on delete cascade,
  question         text not null,
  tools_called     jsonb not null default '[]'::jsonb,     -- fonctions de lecture appelées, sans données
  answer_summary   text,
  model            text,
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Routine quotidienne (planifiée par pg_cron) – chaque bloc est
-- désactivable et journalisé. Aucune action irréversible : uniquement
-- des alertes, des tâches, des fiches et des recommandations.
-- ---------------------------------------------------------------------
create or replace function public.run_daily_automations(p_est uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; n int; res jsonb := '{}'::jsonb; d int;
begin
  -- 1. Devis sans réponse
  if public.automation_enabled(p_est, 'devis_sans_reponse') then
    d := public.automation_param(p_est, 'devis_sans_reponse', 'jours', 7); n := 0;
    for r in select q.id, q.number, q.title from public.quotes q
              where q.establishment_id = p_est and q.status = 'envoye' and q.sent_at < now() - make_interval(days => d) loop
      if public.notify(p_est, 'commercial', 'devis_sans_reponse', 'attention', 'Devis ' || r.number || ' sans réponse',
                       coalesce(r.title, '') || ' – envoyé il y a plus de ' || d || ' jours', 'quotes', r.id,
                       'devis_sans_reponse:' || r.id) then n := n + 1; end if;
    end loop;
    res := res || jsonb_build_object('devis_sans_reponse', n);
  end if;

  -- 2. Relances commerciales échues
  if public.automation_enabled(p_est, 'relance_commerciale') then n := 0;
    for r in select id, title, next_action from public.leads
              where establishment_id = p_est and next_action_at <= current_date and stage not in ('confirme','perdu','termine') loop
      if public.notify(p_est, 'commercial', 'relance', 'attention', 'Relance à effectuer : ' || r.title, r.next_action,
                       'leads', r.id, 'relance:' || r.id || ':' || current_date) then n := n + 1; end if;
    end loop;
    res := res || jsonb_build_object('relance_commerciale', n);
  end if;

  -- 3. Options arrivant à expiration (événements et réservations)
  if public.automation_enabled(p_est, 'options_expiration') then n := 0;
    for r in select id, reference, title, option_expires_at from public.events
              where establishment_id = p_est and status = 'option' and option_expires_at <= current_date + 3 loop
      if public.notify(p_est, 'commercial', 'option_expire', 'urgent', 'Option ' || r.reference || ' expire le ' || to_char(r.option_expires_at, 'DD/MM'),
                       r.title, 'events', r.id, 'option_evt:' || r.id || ':' || r.option_expires_at) then n := n + 1; end if;
    end loop;
    for r in select id, number, option_expires_at from public.reservations
              where establishment_id = p_est and status = 'option' and option_expires_at <= now() + interval '2 days' loop
      if public.notify(p_est, 'reception', 'option_expire', 'urgent', 'Option réservation ' || r.number || ' expire',
                       to_char(r.option_expires_at, 'DD/MM HH24:MI'), 'reservations', r.id, 'option_res:' || r.id) then n := n + 1; end if;
    end loop;
    -- groupes : date de libération atteinte (libération = décision humaine)
    for r in select id, name, cutoff_date from public.groups
              where establishment_id = p_est and status = 'tentative' and cutoff_date <= current_date loop
      if public.notify(p_est, 'reception', 'groupe_liberation', 'urgent', 'Groupe ' || r.name || ' : date de libération atteinte',
                       'Libérer ou confirmer les chambres non nominées', 'groups', r.id, 'cutoff:' || r.id) then n := n + 1; end if;
    end loop;
    res := res || jsonb_build_object('options_expiration', n);
  end if;

  -- 4. Acomptes et soldes non reçus
  if public.automation_enabled(p_est, 'rappel_paiements') then n := 0;
    for r in select s.id, s.label, s.due_date, s.amount_ttc, s.event_id, s.reservation_id,
                    coalesce((select sum(amount) from public.payments p where p.schedule_id = s.id), 0) as paid
               from public.payment_schedules s where s.establishment_id = p_est and s.due_date <= current_date + 3 loop
      if r.paid < r.amount_ttc then
        if public.notify(p_est, 'finance', 'paiement_attendu', case when r.due_date < current_date then 'urgent' else 'attention' end,
                         r.label || ' : ' || (r.amount_ttc - r.paid) || ' € attendus au ' || to_char(r.due_date, 'DD/MM'),
                         null, case when r.event_id is not null then 'events' else 'reservations' end, coalesce(r.event_id, r.reservation_id),
                         'paiement:' || r.id || ':' || (r.due_date < current_date)) then n := n + 1; end if;
      end if;
    end loop;
    res := res || jsonb_build_object('rappel_paiements', n);
  end if;

  -- 5. Événements à préparer : fiche de fonction + tâches (automatisation n°10)
  if public.automation_enabled(p_est, 'preparation_evenements') then
    d := public.automation_param(p_est, 'preparation_evenements', 'jours', 14); n := 0;
    for r in select id, reference, title, start_at from public.events
              where establishment_id = p_est and status = 'confirme' and start_at::date between current_date and current_date + d loop
      perform public.generate_event_tasks(r.id);
      perform public.generate_function_sheet(r.id);
      if public.notify(p_est, 'direction', 'evenement_a_preparer', 'info', 'À préparer : ' || r.title,
                       'Le ' || to_char(r.start_at, 'DD/MM/YYYY'), 'events', r.id, 'prep:' || r.id) then n := n + 1; end if;
    end loop;
    res := res || jsonb_build_object('preparation_evenements', n);
  end if;

  -- 6. Ménage : arrivée du jour dans une chambre non prête
  if public.automation_enabled(p_est, 'alerte_menage') then n := 0;
    for r in select ro.id, ro.number, s.hk_status from public.reservation_rooms rr
               join public.reservations re on re.id = rr.reservation_id
               join public.rooms ro on ro.id = rr.room_id
               join public.room_status s on s.room_id = ro.id
              where re.establishment_id = p_est and rr.arrival_date = current_date and re.status in ('option','confirmee')
                and s.hk_status <> 'prete' loop
      if public.notify(p_est, 'housekeeping', 'chambre_non_prete', 'urgent', 'Chambre ' || r.number || ' à préparer : arrivée aujourd''hui',
                       'Statut actuel : ' || r.hk_status, 'rooms', r.id, 'hk:' || r.id || ':' || current_date) then n := n + 1; end if;
    end loop;
    res := res || jsonb_build_object('alerte_menage', n);
  end if;

  -- 7. Maintenance urgente non prise en charge
  if public.automation_enabled(p_est, 'alerte_maintenance') then n := 0;
    for r in select id, title from public.maintenance_tickets
              where establishment_id = p_est and status = 'a_traiter' and priority in ('haute','urgente') and created_at < now() - interval '24 hours' loop
      if public.notify(p_est, 'technique', 'maintenance_en_retard', 'urgent', 'Ticket non traité : ' || r.title, null,
                       'maintenance_tickets', r.id, 'mt:' || r.id || ':' || current_date) then n := n + 1; end if;
    end loop;
    res := res || jsonb_build_object('alerte_maintenance', n);
  end if;

  -- 8. Anomalies financières : dépassements budgétaires, factures fournisseurs échues
  if public.automation_enabled(p_est, 'anomalies_financieres') then n := 0;
    for r in select * from public.v_budget_overruns where establishment_id = p_est and month = date_trunc('month', current_date)::date loop
      if public.notify(p_est, 'finance', 'depassement_budget', 'attention', 'Dépassement : ' || r.name,
                       'Réalisé ' || r.realise || ' € HT – budget ' || coalesce(r.budget::text, 'non défini') || ' – seuil ' || coalesce(r.seuil::text, 'non défini'),
                       null, null, 'budget:' || r.code || ':' || r.month) then n := n + 1; end if;
    end loop;
    for r in select id, invoice_number, due_date, amount_ttc from public.supplier_invoices
              where establishment_id = p_est and status = 'valide' and not paid and due_date <= current_date + 5 loop
      if public.notify(p_est, 'finance', 'facture_fournisseur_echeance', case when r.due_date < current_date then 'urgent' else 'attention' end,
                       'Facture fournisseur ' || r.invoice_number || ' à régler', r.amount_ttc || ' € TTC – échéance ' || to_char(r.due_date, 'DD/MM'),
                       'supplier_invoices', r.id, 'si:' || r.id || ':' || (r.due_date < current_date)) then n := n + 1; end if;
    end loop;
    for r in select id from public.supplier_invoices where establishment_id = p_est and status in ('extrait','a_valider')
              and created_at < now() - interval '3 days' loop
      if public.notify(p_est, 'finance', 'facture_a_valider', 'info', 'Factures fournisseurs en attente de validation', null,
                       'supplier_invoices', r.id, 'siv:' || r.id) then n := n + 1; end if;
    end loop;
    res := res || jsonb_build_object('anomalies_financieres', n);
  end if;

  -- 9. Revenue Management : photo du carnet + recommandations
  if public.automation_enabled(p_est, 'revenue_management') then
    perform public.take_otb_snapshot();
    n := public.generate_pricing_recommendations(current_date, current_date + public.automation_param(p_est, 'revenue_management', 'horizon_jours', 120)::int);
    res := res || jsonb_build_object('recommandations', n);
  end if;

  insert into public.automation_logs (establishment_id, code, finished_at, status, items, details)
  values (p_est, 'routine_quotidienne', now(), 'succes', 0, res);
  return res;
exception when others then
  insert into public.automation_logs (establishment_id, code, finished_at, status, error_message)
  values (p_est, 'routine_quotidienne', now(), 'echec', sqlerrm);
  return jsonb_build_object('erreur', sqlerrm);
end $$;
revoke execute on function public.run_daily_automations(uuid) from public, anon, authenticated;

create or replace function public.run_all_daily_automations()
returns void language plpgsql security definer set search_path = public as $$
declare e record;
begin
  for e in select id from public.establishments loop
    perform public.run_daily_automations(e.id);  -- un échec est journalisé sans bloquer les autres
  end loop;
end $$;
revoke execute on function public.run_all_daily_automations() from public, anon, authenticated;
