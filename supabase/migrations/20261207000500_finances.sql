-- =====================================================================
-- Migration 0005 : factures fournisseurs (OCR + validation humaine),
-- catégories de charges, budgets, compte d'exploitation
-- Outil de contrôle de gestion – pas un logiciel de comptabilité certifié.
-- =====================================================================
set search_path = public, extensions;

create table public.expense_categories (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  code             text not null,
  name             text not null,
  behavior         text not null check (behavior in ('fixe','variable')),
  controllable     boolean not null default true,     -- charge maîtrisable
  activity         public.revenue_activity,           -- rattachement analytique éventuel
  alert_monthly_threshold numeric(12,2),             -- seuil d'alerte paramétrable
  active           boolean not null default true,
  sort_order       int not null default 0,
  unique (establishment_id, code)
);
alter table public.suppliers add constraint suppliers_cat_fk foreign key (default_category_id) references public.expense_categories(id);

create type public.supplier_invoice_status as enum ('depose','extrait','a_valider','valide','rejete');

create table public.supplier_invoices (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  status           public.supplier_invoice_status not null default 'depose',
  file_path        text not null,                 -- bucket privé « supplier-invoices »
  file_sha256      text not null,                 -- détection des doublons de fichier
  file_mime        text not null check (file_mime in ('application/pdf','image/jpeg','image/png','application/xml','text/xml')),
  -- valeurs proposées par l'OCR/IA (jamais comptabilisées telles quelles)
  extracted        jsonb,
  extraction_confidence numeric(4,3),
  extraction_engine text,
  -- valeurs validées par un utilisateur
  supplier_id      uuid references public.suppliers(id),
  invoice_number   text,
  invoice_date     date,
  due_date         date,
  amount_ht        numeric(12,2),
  amount_vat       numeric(12,2),
  amount_ttc       numeric(12,2),
  category_id      uuid references public.expense_categories(id),
  accounting_month date,                         -- mois d'imputation (1er du mois)
  description      text,
  payment_method   text,
  paid             boolean not null default false,
  paid_on          date,
  event_id         uuid references public.events(id),          -- charge affectée à un dossier
  maintenance_ticket_id uuid references public.maintenance_tickets(id),
  validated_by     uuid references public.profiles(id),
  validated_at     timestamptz,
  rejection_reason text,
  uploaded_by      uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (amount_ttc is null or amount_ht is null or amount_vat is null or abs(amount_ht + amount_vat - amount_ttc) <= 0.02)
);
create unique index supplier_invoices_file_uidx on public.supplier_invoices (establishment_id, file_sha256) where status <> 'rejete';
create unique index supplier_invoices_number_uidx on public.supplier_invoices (supplier_id, invoice_number) where status = 'valide';
create index supplier_invoices_month_idx on public.supplier_invoices (establishment_id, accounting_month) where status = 'valide';
create trigger trg_si_touch before update on public.supplier_invoices for each row execute function public.touch_updated_at();
create trigger trg_si_audit after insert or update or delete on public.supplier_invoices for each row execute function public.audit_row();

-- Une facture validée est figée sauf le suivi de paiement
create or replace function public.trg_supplier_invoice_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'valide' then raise exception 'Facture fournisseur validée : suppression interdite' using hint='DOCUMENT_FIGE'; end if;
    return old;
  end if;
  if old.status = 'valide' and current_setting('app.si_unlock', true) is distinct from 'on' then
    if (to_jsonb(new) - array['paid','paid_on','payment_method','updated_at'])
       is distinct from (to_jsonb(old) - array['paid','paid_on','payment_method','updated_at']) then
      raise exception 'Facture fournisseur validée : seule la situation de paiement est modifiable' using hint='DOCUMENT_FIGE';
    end if;
  end if;
  if new.status = 'valide' and old.status <> 'valide' and current_setting('app.si_validate', true) is distinct from 'on' then
    raise exception 'Utilisez validate_supplier_invoice() pour valider';
  end if;
  return new;
end $$;
create trigger trg_supplier_invoice_guard before update or delete on public.supplier_invoices
  for each row execute function public.trg_supplier_invoice_guard();

-- Doublons potentiels (même fournisseur + n°, ou même fournisseur + montant + date)
create or replace function public.supplier_invoice_duplicates(p_id uuid)
returns table (id uuid, invoice_number text, invoice_date date, amount_ttc numeric, reason text)
language sql stable security definer set search_path = public as $$
  select s2.id, s2.invoice_number, s2.invoice_date, s2.amount_ttc,
         case when s2.file_sha256 = s1.file_sha256 then 'fichier identique'
              when s2.invoice_number = s1.invoice_number then 'même numéro'
              else 'même montant et même date' end
    from public.supplier_invoices s1
    join public.supplier_invoices s2 on s2.id <> s1.id and s2.establishment_id = s1.establishment_id and s2.status <> 'rejete'
   where s1.id = p_id
     and (s2.file_sha256 = s1.file_sha256
          or (s2.supplier_id = s1.supplier_id and s2.invoice_number = s1.invoice_number)
          or (s2.supplier_id = s1.supplier_id and s2.amount_ttc = s1.amount_ttc and s2.invoice_date = s1.invoice_date))
$$;

-- Automatisation n°7 : validation humaine => intégration au suivi des charges
create or replace function public.validate_supplier_invoice(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if not public.has_perm('finance.validate') then raise exception 'Droit insuffisant pour valider une facture fournisseur'; end if;
  select * into s from public.supplier_invoices where id = p_id for update;
  if s.status = 'valide' then raise exception 'Déjà validée'; end if;
  if s.supplier_id is null or s.invoice_number is null or s.invoice_date is null
     or s.amount_ht is null or s.amount_vat is null or s.amount_ttc is null or s.category_id is null then
    raise exception 'Champs obligatoires manquants : fournisseur, numéro, date, montants HT/TVA/TTC, catégorie';
  end if;
  if exists (select 1 from public.supplier_invoice_duplicates(p_id) d where d.reason <> 'même montant et même date') then
    raise exception 'Doublon détecté : cette facture semble déjà enregistrée' using hint = 'DOUBLON';
  end if;
  perform set_config('app.si_validate', 'on', true);
  update public.supplier_invoices
     set status = 'valide', validated_by = auth.uid(), validated_at = now(),
         accounting_month = coalesce(accounting_month, date_trunc('month', invoice_date)::date)
   where id = p_id;
  perform set_config('app.si_validate', 'off', true);
end $$;

-- ---------------------------------------------------------------------
-- Autres écritures de pilotage (charges sans facture : salaires, loyer,
-- amortissements… et revenus hors facturation du logiciel)
-- ---------------------------------------------------------------------
create table public.financial_entries (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  month            date not null check (extract(day from month) = 1),
  direction        text not null check (direction in ('charge','revenu')),
  category_id      uuid references public.expense_categories(id),
  revenue_nature   public.revenue_nature,
  activity         public.revenue_activity,
  amount_ht        numeric(12,2) not null,
  label            text not null,
  recurring        boolean not null default false,
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  check ((direction = 'charge') = (category_id is not null))
);
create trigger trg_fe_audit after insert or update or delete on public.financial_entries for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- Budgets et objectifs (modifiables sans intervention technique)
-- ---------------------------------------------------------------------
create table public.budgets (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  year             int not null,
  version          text not null default 'budget',      -- budget / objectif / reprevision
  line_kind        text not null check (line_kind in ('revenu','charge')),
  line_code        text not null,                       -- nature de CA, activité ou code catégorie de charge
  label            text not null,
  annual_amount_ht numeric(12,2) not null,
  reference_previous_year numeric(12,2),                -- base N-1 communiquée (non « réalisé » dans le logiciel)
  notes            text,
  validated        boolean not null default false,
  unique (establishment_id, year, version, line_kind, line_code)
);
create table public.budget_months (
  budget_id        uuid not null references public.budgets(id) on delete cascade,
  month            int not null check (month between 1 and 12),
  amount_ht        numeric(12,2) not null,
  primary key (budget_id, month)
);
create trigger trg_budgets_audit after insert or update or delete on public.budgets for each row execute function public.audit_row();

-- Répartition d'un budget annuel selon une saisonnalité (12 poids) ou uniformément
create or replace function public.spread_budget(p_budget uuid, p_weights numeric[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare b record; w numeric[]; tot numeric; m int; acc numeric := 0; v numeric;
begin
  if not public.has_perm('finance.write') then raise exception 'Droit insuffisant'; end if;
  select * into b from public.budgets where id = p_budget;
  w := coalesce(p_weights, array_fill(1::numeric, array[12]));
  if array_length(w, 1) <> 12 then raise exception '12 coefficients attendus'; end if;
  select sum(x) into tot from unnest(w) x;
  delete from public.budget_months where budget_id = p_budget;
  for m in 1..12 loop
    v := case when m = 12 then b.annual_amount_ht - acc else round(b.annual_amount_ht * w[m] / tot, 2) end;
    acc := acc + v;
    insert into public.budget_months values (p_budget, m, v);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Vues de pilotage : facturé ≠ encaissé ≠ prévisionnel
-- ---------------------------------------------------------------------
-- CA FACTURÉ (factures et avoirs émis), par mois, activité et nature
create or replace view public.v_revenue_invoiced with (security_invoker = true) as
select i.establishment_id, date_trunc('month', i.issue_date)::date as month, i.activity, ii.nature,
       sum(ii.line_ht) as amount_ht
  from public.invoices i join public.invoice_items ii on ii.invoice_id = i.id
 where i.status = 'emise' and i.kind in ('facture','finale','intermediaire','avoir')
 group by 1, 2, 3, 4;
-- NB : les factures d'acompte ne sont pas comptées en CA ; leur déduction sur la facture finale
-- n'est donc pas réintégrée (lignes source_invoice_id exclues ci-dessous).
create or replace view public.v_revenue_invoiced_net with (security_invoker = true) as
select i.establishment_id, date_trunc('month', i.issue_date)::date as month, i.activity, ii.nature,
       sum(ii.line_ht) as amount_ht
  from public.invoices i join public.invoice_items ii on ii.invoice_id = i.id
 where i.status = 'emise' and i.kind in ('facture','finale','intermediaire','avoir')
   and ii.source_invoice_id is null
 group by 1, 2, 3, 4;

-- CA ENCAISSÉ (trésorerie)
create or replace view public.v_cash_in with (security_invoker = true) as
select p.establishment_id, date_trunc('month', p.received_on)::date as month,
       case when p.reservation_id is not null and p.event_id is null then 'hebergement'
            else coalesce((select et.activity from public.events e join public.event_types et on et.id = e.event_type_id where e.id = p.event_id), 'autre') end as activity,
       sum(p.amount) as amount_ttc
  from public.payments p group by 1, 2, 3;

-- CA HÉBERGEMENT RÉALISÉ/PRÉVISIONNEL au jour de séjour (« on the books »)
create or replace view public.v_room_revenue_daily with (security_invoker = true) as
select r.establishment_id, n.stay_date, count(*) as rooms_sold, sum(n.rate_ht) as revenue_ht, sum(n.rate_ttc) as revenue_ttc,
       bool_and(r.status in ('terminee','en_sejour')) as realized
  from public.reservation_room_nights n
  join public.reservation_rooms rr on rr.id = n.reservation_room_id
  join public.reservations r on r.id = rr.reservation_id
 where r.status in ('option','confirmee','en_sejour','terminee')
 group by 1, 2;

-- CHARGES (factures fournisseurs validées + écritures manuelles)
create or replace view public.v_expenses_monthly with (security_invoker = true) as
select s.establishment_id, s.accounting_month as month, c.id as category_id, c.code, c.name, c.behavior, c.controllable,
       sum(s.amount_ht) as amount_ht, 'facture'::text as source
  from public.supplier_invoices s join public.expense_categories c on c.id = s.category_id
 where s.status = 'valide' group by 1, 2, 3, 4, 5, 6, 7
union all
select f.establishment_id, f.month, c.id, c.code, c.name, c.behavior, c.controllable, sum(f.amount_ht), 'ecriture'
  from public.financial_entries f join public.expense_categories c on c.id = f.category_id
 where f.direction = 'charge' group by 1, 2, 3, 4, 5, 6, 7;

-- COMPTE D'EXPLOITATION SIMPLIFIÉ (réalisé facturé)
create or replace view public.v_operating_account with (security_invoker = true) as
with months as (
  select e.id as establishment_id, generate_series(date_trunc('year', current_date) - interval '2 years',
                                                    date_trunc('year', current_date) + interval '23 months', interval '1 month')::date as month
    from public.establishments e
), rev as (
  select establishment_id, month,
         sum(amount_ht) filter (where activity = 'hebergement' and nature in ('hebergement')) as ca_hebergement,
         sum(amount_ht) filter (where nature = 'petit_dejeuner') as ca_petit_dejeuner,
         sum(amount_ht) filter (where activity = 'mariage' and nature not in ('restauration','boissons','petit_dejeuner')) as ca_mariages,
         sum(amount_ht) filter (where activity = 'seminaire' and nature not in ('restauration','boissons','petit_dejeuner')) as ca_seminaires,
         sum(amount_ht) filter (where nature = 'restauration') as ca_restauration,
         sum(amount_ht) filter (where nature = 'boissons') as ca_boissons,
         sum(amount_ht) filter (where nature <> 'taxe_sejour') as ca_total
    from public.v_revenue_invoiced_net group by 1, 2
), oth as (
  select establishment_id, month, sum(amount_ht) as autres from public.financial_entries where direction = 'revenu' group by 1, 2
), exp as (
  select establishment_id, month,
         sum(amount_ht) filter (where behavior = 'variable') as charges_variables,
         sum(amount_ht) filter (where behavior = 'fixe') as charges_fixes,
         sum(amount_ht) filter (where controllable) as charges_maitrisables
    from public.v_expenses_monthly group by 1, 2
)
select m.establishment_id, m.month,
       coalesce(r.ca_hebergement, 0) as ca_hebergement,
       coalesce(r.ca_petit_dejeuner, 0) as ca_petit_dejeuner,
       coalesce(r.ca_mariages, 0) as ca_mariages,
       coalesce(r.ca_seminaires, 0) as ca_seminaires,
       coalesce(r.ca_restauration, 0) as ca_restauration,
       coalesce(r.ca_boissons, 0) as ca_boissons,
       coalesce(r.ca_total, 0) - coalesce(r.ca_hebergement, 0) - coalesce(r.ca_petit_dejeuner, 0) - coalesce(r.ca_mariages, 0)
         - coalesce(r.ca_seminaires, 0) - coalesce(r.ca_restauration, 0) - coalesce(r.ca_boissons, 0) + coalesce(o.autres, 0) as autres_revenus,
       coalesce(r.ca_total, 0) + coalesce(o.autres, 0) as total_ca_ht,
       coalesce(x.charges_variables, 0) as charges_variables,
       coalesce(x.charges_fixes, 0) as charges_fixes,
       coalesce(x.charges_variables, 0) + coalesce(x.charges_fixes, 0) as total_charges,
       coalesce(x.charges_maitrisables, 0) as charges_maitrisables,
       coalesce(r.ca_total, 0) + coalesce(o.autres, 0) - coalesce(x.charges_variables, 0) as marge_sur_couts_variables,
       coalesce(r.ca_total, 0) + coalesce(o.autres, 0) - coalesce(x.charges_variables, 0) - coalesce(x.charges_fixes, 0) as resultat_operationnel
  from months m
  left join rev r on r.establishment_id = m.establishment_id and r.month = m.month
  left join oth o on o.establishment_id = m.establishment_id and o.month = m.month
  left join exp x on x.establishment_id = m.establishment_id and x.month = m.month;

-- Budget mensuel à plat pour comparaison réalisé / budget / écart
create or replace view public.v_budget_monthly with (security_invoker = true) as
select b.establishment_id, b.year, b.version, b.line_kind, b.line_code, b.label,
       make_date(b.year, bm.month, 1) as month, bm.amount_ht
  from public.budgets b join public.budget_months bm on bm.budget_id = b.id;

-- Dépassements budgétaires et seuils d'alerte par catégorie
create or replace view public.v_budget_overruns with (security_invoker = true) as
select e.establishment_id, e.month, e.code, e.name, sum(e.amount_ht) as realise,
       max(bm.amount_ht) as budget, sum(e.amount_ht) - max(bm.amount_ht) as ecart,
       max(c.alert_monthly_threshold) as seuil
  from public.v_expenses_monthly e
  join public.expense_categories c on c.id = e.category_id
  left join public.v_budget_monthly bm on bm.establishment_id = e.establishment_id and bm.line_kind = 'charge'
        and bm.line_code = e.code and bm.month = e.month and bm.version = 'budget'
 group by 1, 2, 3, 4
having sum(e.amount_ht) > coalesce(max(bm.amount_ht), 'Infinity'::numeric)
    or sum(e.amount_ht) > coalesce(max(c.alert_monthly_threshold), 'Infinity'::numeric);
