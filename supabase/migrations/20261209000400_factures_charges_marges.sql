-- 1. Statut de paiement des factures clients (calculé, jamais saisi) et historique des envois
-- 2. Factures fournisseurs : paiement partiel, retard, charges engagées / payées / à régler
-- 3. Marges : coûts directs par dossier événementiel, rattachement des charges aux 6 activités

-- 1 -------------------------------------------------------------------
create table if not exists public.invoice_sends (
  id          uuid primary key default gen_random_uuid(),
  invoice_id  uuid not null references public.invoices(id) on delete cascade,
  channel     text not null check (channel in ('email', 'main_propre', 'courrier', 'plateforme')),
  sent_to     text,
  note        text,
  sent_by     uuid references auth.users(id) default auth.uid(),
  sent_at     timestamptz not null default now()
);
create index if not exists invoice_sends_invoice_idx on public.invoice_sends (invoice_id, sent_at desc);
alter table public.invoice_sends enable row level security;
drop policy if exists invoice_sends_select on public.invoice_sends;
create policy invoice_sends_select on public.invoice_sends for select to authenticated using ((select public.has_perm('billing.read')));
grant select on public.invoice_sends to authenticated;

create or replace function public.record_invoice_send(p_invoice uuid, p_channel text, p_to text default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_status public.invoice_status;
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant'; end if;
  select status into v_status from public.invoices where id = p_invoice;
  if v_status is distinct from 'emise' then raise exception 'Seule une facture émise peut être envoyée'; end if;
  if p_channel = 'email' and coalesce(p_to, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Adresse e-mail invalide'; end if;
  insert into public.invoice_sends (invoice_id, channel, sent_to, note) values (p_invoice, p_channel, nullif(trim(p_to), ''), nullif(trim(p_note), ''));
  update public.invoices set sent_at = now() where id = p_invoice;
end $$;
revoke execute on function public.record_invoice_send(uuid, text, text, text) from public, anon;
grant execute on function public.record_invoice_send(uuid, text, text, text) to authenticated;

-- Montant réglé : facture de séjour = paiements du séjour (arrhes comprises) ; facture finale d'événement =
-- paiements du dossier hors ceux affectés aux factures d'acompte ; autres = paiements rattachés à la facture.
create or replace view public.v_invoice_status with (security_invoker = true) as
select i.id as invoice_id, i.establishment_id, i.kind, i.status, i.number, i.issue_date, i.due_date, i.sent_at,
       i.total_ttc, i.reservation_id, i.event_id, i.guest_id, i.contact_id, i.company_id,
       x.paid, greatest(i.total_ttc - x.paid, 0) as remaining,
       case when i.status = 'brouillon' then 'brouillon'
            when i.kind in ('avoir', 'proforma') then 'sans_objet'
            when not public.invoice_alive(i.id) then 'annulee'
            when i.total_ttc <= 0 or x.paid >= i.total_ttc - 0.01 then 'payee'
            when i.due_date is not null and i.due_date < current_date then 'en_retard'
            when x.paid > 0.01 then 'partielle'
            when i.sent_at is not null then 'envoyee'
            else 'emise' end as payment_status
  from public.invoices i
  cross join lateral (select least(i.total_ttc, case
      when i.kind in ('facture', 'finale') and i.reservation_id is not null and i.event_id is null then
        coalesce((select sum(p.amount) from public.payments p where p.reservation_id = i.reservation_id), 0)
      when i.kind = 'finale' and i.event_id is not null then
        greatest(coalesce((select sum(p.amount) from public.payments p where p.event_id = i.event_id), 0)
               - coalesce((select sum(p.amount) from public.payments p join public.invoices a on a.id = p.invoice_id
                            where p.event_id = i.event_id and a.kind in ('acompte', 'intermediaire')), 0), 0)
      else coalesce((select sum(p.amount) from public.payments p where p.invoice_id = i.id), 0) end) as paid) x;
grant select on public.v_invoice_status to authenticated;

-- 2 -------------------------------------------------------------------
alter table public.supplier_invoices add column if not exists amount_paid numeric(12,2) not null default 0;
update public.supplier_invoices set amount_paid = amount_ttc where paid and amount_paid = 0 and amount_ttc is not null;

create or replace function public.trg_supplier_invoice_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'valide' then raise exception 'Facture fournisseur validée : suppression interdite' using hint='DOCUMENT_FIGE'; end if;
    return old;
  end if;
  -- Cohérence paiement : cocher / décocher « payée » règle le montant ; un montant réglé = TTC vaut « payée »
  if new.paid is distinct from old.paid and new.amount_paid = old.amount_paid then
    new.amount_paid := case when new.paid then coalesce(new.amount_ttc, new.amount_paid) else 0 end;
  end if;
  if new.amount_ttc is not null then
    if new.amount_paid > 0 and new.amount_paid >= new.amount_ttc - 0.01 then
      new.paid := true; new.paid_on := coalesce(new.paid_on, current_date);
    else
      new.paid := false;
    end if;
  end if;
  if new.amount_paid < 0 or (new.amount_ttc is not null and new.amount_paid > new.amount_ttc + 0.01) then
    raise exception 'Montant réglé incohérent (entre 0 et le TTC de la facture)';
  end if;
  if old.status = 'valide' and current_setting('app.si_unlock', true) is distinct from 'on' then
    if (to_jsonb(new) - array['paid','paid_on','payment_method','amount_paid','updated_at'])
       is distinct from (to_jsonb(old) - array['paid','paid_on','payment_method','amount_paid','updated_at']) then
      raise exception 'Facture fournisseur validée : seule la situation de paiement est modifiable' using hint='DOCUMENT_FIGE';
    end if;
  end if;
  if new.status = 'valide' and old.status <> 'valide' and current_setting('app.si_validate', true) is distinct from 'on' then
    raise exception 'Utilisez validate_supplier_invoice() pour valider';
  end if;
  return new;
end $$;
revoke execute on function public.trg_supplier_invoice_guard() from public, anon, authenticated;

create or replace view public.v_supplier_invoice_status with (security_invoker = true) as
select s.id, s.establishment_id, s.status, s.supplier_id, s.invoice_number, s.invoice_date, s.due_date, s.accounting_month,
       s.amount_ht, s.amount_ttc, s.amount_paid, greatest(coalesce(s.amount_ttc, 0) - s.amount_paid, 0) as remaining,
       case when s.status <> 'valide' then 'non_validee'
            when s.paid or (s.amount_ttc is not null and s.amount_paid >= s.amount_ttc - 0.01) then 'payee'
            when s.due_date is not null and s.due_date < current_date then 'en_retard'
            when s.amount_paid > 0 then 'partielle'
            else 'a_payer' end as payment_status
  from public.supplier_invoices s;
grant select on public.v_supplier_invoice_status to authenticated;

-- 3 -------------------------------------------------------------------
alter table public.expense_categories add column if not exists axis text
  check (axis in ('hebergement', 'petit_dejeuner', 'restauration', 'seminaires', 'mariages', 'annexes'));
update public.expense_categories set axis = case activity::text when 'hebergement' then 'hebergement' when 'seminaire' then 'seminaires'
  when 'mariage' then 'mariages' when 'evenement_prive' then 'mariages' else null end where axis is null;

create table if not exists public.event_costs (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  kind        text not null check (kind in ('restauration', 'personnel', 'materiel', 'prestataire', 'autre')),
  label       text not null,
  amount_ht   numeric(12,2) not null check (amount_ht >= 0),
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists event_costs_event_idx on public.event_costs (event_id);
alter table public.event_costs enable row level security;
drop policy if exists event_costs_select on public.event_costs;
drop policy if exists event_costs_write on public.event_costs;
create policy event_costs_select on public.event_costs for select to authenticated
  using ((select public.has_perm('events.read')) or (select public.has_perm('finance.read')));
create policy event_costs_write on public.event_costs for all to authenticated
  using ((select public.has_perm('events.write')) or (select public.has_perm('finance.write')))
  with check ((select public.has_perm('events.write')) or (select public.has_perm('finance.write')));
grant select, insert, update, delete on public.event_costs to authenticated;
drop trigger if exists trg_event_costs_audit on public.event_costs;
create trigger trg_event_costs_audit after insert or update or delete on public.event_costs for each row execute function public.audit_row();

-- Marge d'un dossier événementiel
--   CA HT       = factures émises du dossier (hors acomptes, nettes des avoirs) ; à défaut, prestations prévues
--   coûts directs = coût matière du catalogue × quantités + factures fournisseurs validées rattachées au dossier + coûts saisis
--   marge sur coûts directs = CA HT − coûts directs ; taux = marge / CA HT ; coefficient = CA HT / coûts directs
create or replace function public.event_margin(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_inv numeric; v_srv numeric; v_cat numeric; v_sup numeric; v_man jsonb; v_man_t numeric; v_ca numeric; v_cost numeric;
begin
  if not (public.has_perm('events.read') or public.has_perm('finance.read')) then raise exception 'Droit insuffisant'; end if;
  select sum(ii.line_ht) into v_inv from public.invoices i join public.invoice_items ii on ii.invoice_id = i.id
   where i.event_id = p_event and i.status = 'emise' and i.kind in ('facture', 'finale', 'intermediaire', 'avoir')
     and ii.source_invoice_id is null and coalesce(ii.nature::text, '') <> 'taxe_sejour';
  select coalesce(sum(s.quantity * s.unit_price_ht), 0), coalesce(sum(s.quantity * ci.internal_cost_ht), 0)
    into v_srv, v_cat
    from public.event_services s left join public.catalog_items ci on ci.id = s.item_id where s.event_id = p_event;
  select coalesce(sum(amount_ht), 0) into v_sup from public.supplier_invoices where event_id = p_event and status = 'valide';
  select coalesce(jsonb_object_agg(kind, t), '{}'), coalesce(sum(t), 0) into v_man, v_man_t
    from (select kind, sum(amount_ht) t from public.event_costs where event_id = p_event group by kind) z;
  v_ca := coalesce(v_inv, v_srv); v_cost := v_cat + v_sup + v_man_t;
  return jsonb_build_object(
    'ca_ht', round(v_ca, 2), 'ca_source', case when v_inv is not null then 'facture' else 'prevu' end, 'ca_prevu_ht', round(v_srv, 2),
    'cout_matiere_catalogue', round(v_cat, 2), 'factures_fournisseurs', round(v_sup, 2), 'couts_saisis', v_man,
    'couts_directs', round(v_cost, 2), 'marge', round(v_ca - v_cost, 2),
    'taux_marge', case when v_ca > 0 then round((v_ca - v_cost) / v_ca, 4) end,
    'coefficient', case when v_cost > 0 then round(v_ca / v_cost, 2) end);
end $$;
revoke execute on function public.event_margin(uuid) from public, anon;
grant execute on function public.event_margin(uuid) to authenticated;

-- Marges par activité et par mois (CA réalisé − coûts directs affectés à l'activité ; le reste = frais généraux)
create or replace function public.activity_margins(p_year int, p_est uuid default null)
returns table (month date, axis text, ca_ht numeric, couts_directs numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_est uuid := coalesce(p_est, (select pr.default_establishment_id from public.profiles pr where pr.id = auth.uid()),
                               (select e.id from public.establishments e order by e.created_at limit 1));
        d1 date := make_date(p_year, 1, 1); d2 date := make_date(p_year + 1, 1, 1);
begin
  if not (public.has_perm('finance.read') or public.has_perm('reports.read')) then raise exception 'Droit insuffisant'; end if;
  return query
  with costs as (
    select s.accounting_month m, coalesce(public.rev_axis(et.activity, 'prestation'), c.axis) ax, s.amount_ht a
      from public.supplier_invoices s left join public.expense_categories c on c.id = s.category_id
      left join public.events e on e.id = s.event_id left join public.event_types et on et.id = e.event_type_id
     where s.establishment_id = v_est and s.status = 'valide' and s.accounting_month >= d1 and s.accounting_month < d2
    union all
    select f.month, c.axis, f.amount_ht from public.financial_entries f left join public.expense_categories c on c.id = f.category_id
     where f.establishment_id = v_est and f.direction = 'charge' and f.month >= d1 and f.month < d2
    union all
    select date_trunc('month', e.start_at)::date, public.rev_axis(et.activity, 'prestation'), ec.amount_ht
      from public.event_costs ec join public.events e on e.id = ec.event_id left join public.event_types et on et.id = e.event_type_id
     where e.establishment_id = v_est and e.start_at >= d1 and e.start_at < d2
    union all
    select date_trunc('month', coalesce(s.service_date, e.start_at::date))::date, public.rev_axis(et.activity, coalesce(cc.revenue_nature, 'prestation')),
           s.quantity * ci.internal_cost_ht
      from public.event_services s join public.events e on e.id = s.event_id join public.catalog_items ci on ci.id = s.item_id
      left join public.catalog_categories cc on cc.id = ci.category_id left join public.event_types et on et.id = e.event_type_id
     where e.establishment_id = v_est and e.status in ('confirme', 'en_cours', 'termine') and ci.internal_cost_ht is not null
       and coalesce(s.service_date, e.start_at::date) >= d1 and coalesce(s.service_date, e.start_at::date) < d2),
  rev as (select l.month m, l.axis ax, l.amount_ht a from public.portfolio_lines(p_year, v_est) l where l.stage = 'realise')
  select m, coalesce(ax, 'frais_generaux'), round(sum(ca), 2), round(sum(co), 2) from (
    select m, ax, a ca, 0::numeric co from rev union all select m, ax, 0, a from costs) z
  group by 1, 2;
end $$;
revoke execute on function public.activity_margins(int, uuid) from public, anon;
grant execute on function public.activity_margins(int, uuid) to authenticated;
