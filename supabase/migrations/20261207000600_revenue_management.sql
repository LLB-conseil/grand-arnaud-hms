-- =====================================================================
-- Migration 0006 : Revenue Management – saisons, événements de demande,
-- règles tarifaires, photographies « on the books » (pickup),
-- moteur de recommandation transparent, passages de CAL, indicateurs.
-- Les recommandations modifient UNIQUEMENT la grille interne, après
-- validation humaine. Aucune publication vers une plateforme ici.
-- =====================================================================
set search_path = public, extensions;

create table public.seasons (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  name             text not null,
  level            text not null check (level in ('basse','moyenne','haute','tres_haute')),
  start_date       date not null,
  end_date         date not null,                -- inclus
  price_factor     numeric(5,3) not null default 1.000 check (price_factor > 0),
  check (end_date >= start_date),
  constraint seasons_no_overlap exclude using gist (establishment_id with =, daterange(start_date, end_date, '[]') with &&)
);

create type public.impact_level as enum ('faible','moyen','fort','tres_fort');
create table public.local_events (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  name             text not null,
  category         text not null check (category in ('bordeaux','congres','salon','festival','sport','vacances_scolaires','jour_ferie','pont','local','chateau','autre')),
  start_date       date not null,
  end_date         date not null,                -- inclus
  impact           public.impact_level not null default 'moyen',
  estimated_demand text,                         -- estimation saisie (texte libre ou chiffre)
  source           text not null default 'saisie manuelle',   -- jamais généré automatiquement
  source_url       text,
  event_id         uuid references public.events(id) on delete cascade,
  notes            text,
  created_by       uuid references public.profiles(id) default auth.uid(),
  check (end_date >= start_date)
);
create index local_events_dates_idx on public.local_events using gist (daterange(start_date, end_date, '[]'));

-- Paramètres du moteur, par type de chambre (aucune valeur inventée : saisie par la direction)
create table public.pricing_rules (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  room_type_id     uuid not null references public.room_types(id) on delete cascade,
  reference_rate_plan_id uuid not null references public.rate_plans(id),
  base_price_ttc   numeric(10,2) not null check (base_price_ttc > 0),
  min_price_ttc    numeric(10,2) not null check (min_price_ttc > 0),
  max_price_ttc    numeric(10,2) not null,
  weekend_days     int[] not null default '{5,6}',      -- ISO : 5 = vendredi, 6 = samedi (nuits)
  weekend_uplift_pct numeric(5,2) not null default 0,
  event_uplift_pct jsonb not null default '{"faible":0,"moyen":5,"fort":12,"tres_fort":20}',
  high_occ_threshold numeric(4,3) not null default 0.700,
  high_occ_uplift_pct numeric(5,2) not null default 10,
  very_high_occ_threshold numeric(4,3) not null default 0.850,
  very_high_occ_uplift_pct numeric(5,2) not null default 18,
  pickup_uplift_pct numeric(5,2) not null default 5,     -- si pickup 7 j ≥ pickup_trigger_rooms
  pickup_trigger_rooms int not null default 2,
  low_demand_lead_days int not null default 14,
  low_demand_occ   numeric(4,3) not null default 0.300,
  low_demand_discount_pct numeric(5,2) not null default 8,
  rounding_step    numeric(6,2) not null default 5,
  min_change_eur   numeric(6,2) not null default 5,
  active           boolean not null default true,
  unique (room_type_id, reference_rate_plan_id),
  check (min_price_ttc <= base_price_ttc and base_price_ttc <= max_price_ttc)
);
create trigger trg_pricing_rules_audit after insert or update or delete on public.pricing_rules for each row execute function public.audit_row();

-- Historique importé (N-1 etc.) quand les séjours passés ne sont pas dans le logiciel
create table public.historical_performance (
  establishment_id uuid not null references public.establishments(id),
  stay_date        date not null,
  rooms_available  int not null,
  rooms_sold       int not null,
  room_revenue_ht  numeric(12,2) not null,
  source           text not null default 'import',
  primary key (establishment_id, stay_date)
);

-- Photographie quotidienne du carnet (base du pickup)
create table public.otb_snapshots (
  establishment_id uuid not null references public.establishments(id),
  snapshot_date    date not null,
  stay_date        date not null,
  room_type_id     uuid not null references public.room_types(id) on delete cascade,
  rooms_sold       int not null,
  revenue_ttc      numeric(12,2) not null,
  primary key (establishment_id, snapshot_date, stay_date, room_type_id)
);

create or replace function public.take_otb_snapshot(p_days int default 365)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.otb_snapshots (establishment_id, snapshot_date, stay_date, room_type_id, rooms_sold, revenue_ttc)
  select r.establishment_id, current_date, nn.stay_date, rr.room_type_id, count(*), sum(nn.rate_ttc)
    from public.reservation_room_nights nn
    join public.reservation_rooms rr on rr.id = nn.reservation_room_id
    join public.reservations r on r.id = rr.reservation_id
   where r.status in ('option','confirmee','en_sejour','terminee')
     and nn.stay_date between current_date and current_date + p_days
   group by 1, 2, 3, 4
  on conflict (establishment_id, snapshot_date, stay_date, room_type_id)
  do update set rooms_sold = excluded.rooms_sold, revenue_ttc = excluded.revenue_ttc;
  get diagnostics n = row_count;
  return n;
end $$;

-- Capacité vendable par type et par date (chambres actives – hors service)
create or replace function public.room_capacity(p_room_type uuid, p_date date)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.rooms ro
   where ro.room_type_id = p_room_type and ro.active and ro.sellable
     and not exists (select 1 from public.room_allocations a where a.room_id = ro.id and a.kind = 'hors_service' and a.period @> p_date)
$$;

create or replace function public.rooms_sold(p_room_type uuid, p_date date)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.reservation_room_nights n
    join public.reservation_rooms rr on rr.id = n.reservation_room_id
    join public.reservations r on r.id = rr.reservation_id
   where rr.room_type_id = p_room_type and n.stay_date = p_date
     and r.status in ('option','confirmee','en_sejour','terminee')
$$;

create type public.reco_status as enum ('en_attente','acceptee','refusee','expiree');
create table public.pricing_recommendations (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  stay_date        date not null,
  room_type_id     uuid not null references public.room_types(id) on delete cascade,
  rate_plan_id     uuid not null references public.rate_plans(id),
  computed_at      timestamptz not null default now(),
  current_price_ttc numeric(10,2) not null,
  recommended_price_ttc numeric(10,2) not null,
  delta_eur        numeric(10,2) generated always as (recommended_price_ttc - current_price_ttc) stored,
  demand_level     text not null check (demand_level in ('faible','normale','forte','tres_forte')),
  occupancy        numeric(5,3),
  rooms_sold       int,
  capacity         int,
  pickup_7d        int,
  lead_days        int,
  factors          jsonb not null,               -- détail chiffré de chaque facteur
  justification    text not null,
  confidence       numeric(3,2) not null check (confidence between 0 and 1),
  est_revenue_impact_ttc numeric(10,2),
  status           public.reco_status not null default 'en_attente',
  decided_by       uuid references public.profiles(id),
  decided_at       timestamptz,
  decision_comment text
);
create index reco_pending_idx on public.pricing_recommendations (establishment_id, stay_date) where status = 'en_attente';

-- ---------------------------------------------------------------------
-- MOTEUR DE RECOMMANDATION (règles explicites, chaque facteur est tracé)
-- ---------------------------------------------------------------------
create or replace function public.generate_pricing_recommendations(p_from date default current_date, p_to date default current_date + 120)
returns int language plpgsql security definer set search_path = public as $$
declare
  pr record; d date; cap int; sold int; occ numeric; snap7 int; pickup int; lead int;
  ev_level public.impact_level; ev_names text; season record; cur numeric; rec numeric; pct numeric;
  f jsonb; why text[]; conf numeric; hist record; lvl text; n int := 0; v_impact numeric;
begin
  if auth.uid() is not null and not public.has_perm('revenue.write') then raise exception 'Droit insuffisant'; end if;
  for pr in select * from public.pricing_rules where active loop
    d := greatest(p_from, current_date);
    while d <= p_to loop
      cap := public.room_capacity(pr.room_type_id, d);
      if cap > 0 then
        sold := public.rooms_sold(pr.room_type_id, d);
        occ := sold::numeric / cap;
        lead := d - current_date;
        select rooms_sold into snap7 from public.otb_snapshots
         where establishment_id = pr.establishment_id and room_type_id = pr.room_type_id and stay_date = d
           and snapshot_date <= current_date - 7 order by snapshot_date desc limit 1;
        pickup := case when snap7 is null then null else sold - snap7 end;
        select max(le.impact), string_agg(le.name, ', ') into ev_level, ev_names from public.local_events le
         where le.establishment_id = pr.establishment_id and d between start_date and end_date;
        select * into season from public.seasons where establishment_id = pr.establishment_id and d between start_date and end_date;
        select h.rooms_sold::numeric / nullif(h.rooms_available, 0) as occ into hist
          from public.historical_performance h where h.establishment_id = pr.establishment_id and h.stay_date = d - 364;
        select price_ttc into cur from public.room_rates
         where rate_plan_id = pr.reference_rate_plan_id and room_type_id = pr.room_type_id and stay_date = d;
        cur := coalesce(cur, pr.base_price_ttc);

        pct := 0; why := '{}'; f := jsonb_build_object('prix_base', pr.base_price_ttc);
        rec := pr.base_price_ttc * coalesce(season.price_factor, 1);
        if season.id is not null and season.price_factor <> 1 then
          why := why || format('Saison %s (x%s)', season.name, season.price_factor);
          f := f || jsonb_build_object('saison', season.price_factor);
        end if;
        if extract(isodow from d)::int = any(pr.weekend_days) and pr.weekend_uplift_pct <> 0 then
          pct := pct + pr.weekend_uplift_pct; why := why || format('Nuit de week-end +%s %%', pr.weekend_uplift_pct);
          f := f || jsonb_build_object('weekend_pct', pr.weekend_uplift_pct);
        end if;
        if ev_level is not null and coalesce((pr.event_uplift_pct->>ev_level::text)::numeric, 0) <> 0 then
          pct := pct + (pr.event_uplift_pct->>ev_level::text)::numeric;
          why := why || format('Événement(s) : %s (impact %s) +%s %%', ev_names, ev_level, pr.event_uplift_pct->>ev_level::text);
          f := f || jsonb_build_object('evenement_pct', (pr.event_uplift_pct->>ev_level::text)::numeric);
        end if;
        if occ >= pr.very_high_occ_threshold then
          pct := pct + pr.very_high_occ_uplift_pct; why := why || format('Occupation %s %% (très forte) +%s %%', round(occ*100), pr.very_high_occ_uplift_pct);
          f := f || jsonb_build_object('occupation_pct', pr.very_high_occ_uplift_pct);
        elsif occ >= pr.high_occ_threshold then
          pct := pct + pr.high_occ_uplift_pct; why := why || format('Occupation %s %% (forte) +%s %%', round(occ*100), pr.high_occ_uplift_pct);
          f := f || jsonb_build_object('occupation_pct', pr.high_occ_uplift_pct);
        elsif lead <= pr.low_demand_lead_days and occ < pr.low_demand_occ and ev_level is null then
          pct := pct - pr.low_demand_discount_pct;
          why := why || format('J-%s et occupation %s %% : demande faible -%s %%', lead, round(occ*100), pr.low_demand_discount_pct);
          f := f || jsonb_build_object('demande_faible_pct', -pr.low_demand_discount_pct);
        end if;
        if pickup is not null and pickup >= pr.pickup_trigger_rooms then
          pct := pct + pr.pickup_uplift_pct; why := why || format('Pickup 7 jours : +%s chambre(s) +%s %%', pickup, pr.pickup_uplift_pct);
          f := f || jsonb_build_object('pickup_pct', pr.pickup_uplift_pct);
        end if;

        rec := rec * (1 + pct / 100);
        rec := round(rec / pr.rounding_step) * pr.rounding_step;
        if rec < pr.min_price_ttc then rec := pr.min_price_ttc; why := why || format('Plancher %s €', pr.min_price_ttc); end if;
        if rec > pr.max_price_ttc then rec := pr.max_price_ttc; why := why || format('Plafond %s €', pr.max_price_ttc); end if;

        lvl := case when occ >= pr.very_high_occ_threshold or ev_level = 'tres_fort' then 'tres_forte'
                    when occ >= pr.high_occ_threshold or ev_level = 'fort' then 'forte'
                    when lead <= pr.low_demand_lead_days and occ < pr.low_demand_occ then 'faible'
                    else 'normale' end;
        -- confiance : faible par construction sur 9 chambres, augmente avec les données disponibles
        conf := 0.40 + case when hist.occ is not null then 0.20 else 0 end
                     + case when pickup is not null then 0.15 else 0 end
                     + case when lead <= 30 then 0.10 else 0 end
                     + case when ev_level is not null then 0.05 else 0 end;
        -- impact estimé : écart × chambres restantes × taux de remplissage attendu (prudent)
        v_impact := round((rec - cur) * (cap - sold) * least(1, greatest(coalesce(hist.occ, occ), 0.3)), 2);

        update public.pricing_recommendations set status = 'expiree'
         where room_type_id = pr.room_type_id and rate_plan_id = pr.reference_rate_plan_id and stay_date = d and status = 'en_attente';
        if abs(rec - cur) >= pr.min_change_eur and sold < cap then
          insert into public.pricing_recommendations (establishment_id, stay_date, room_type_id, rate_plan_id, current_price_ttc,
                 recommended_price_ttc, demand_level, occupancy, rooms_sold, capacity, pickup_7d, lead_days, factors,
                 justification, confidence, est_revenue_impact_ttc)
          values (pr.establishment_id, d, pr.room_type_id, pr.reference_rate_plan_id, cur, rec, lvl, round(occ, 3), sold, cap,
                  pickup, lead, f || jsonb_build_object('variation_totale_pct', pct, 'occupation_n1', hist.occ),
                  coalesce(nullif(array_to_string(why, ' ; '), ''), 'Retour au tarif de base'), least(conf, 0.95), v_impact);
          n := n + 1;
        end if;
      end if;
      d := d + 1;
    end loop;
  end loop;
  return n;
end $$;

-- Décision humaine (acceptation => grille interne mise à jour, jamais les plateformes)
create or replace function public.decide_recommendation(p_id uuid, p_accept boolean, p_comment text default null, p_override_price numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare r record; v_price numeric;
begin
  if not public.has_perm('revenue.write') then raise exception 'Droit insuffisant'; end if;
  select * into r from public.pricing_recommendations where id = p_id for update;
  if r.status <> 'en_attente' then raise exception 'Recommandation déjà traitée'; end if;
  update public.pricing_recommendations
     set status = case when p_accept then 'acceptee'::public.reco_status else 'refusee' end,
         decided_by = auth.uid(), decided_at = now(), decision_comment = p_comment
   where id = p_id;
  if p_accept then
    v_price := coalesce(p_override_price, r.recommended_price_ttc);
    insert into public.room_rates (rate_plan_id, room_type_id, stay_date, price_ttc, source, updated_by)
    values (r.rate_plan_id, r.room_type_id, r.stay_date, v_price, 'recommandation', auth.uid())
    on conflict (rate_plan_id, room_type_id, stay_date)
    do update set price_ttc = excluded.price_ttc, source = excluded.source, updated_at = now(), updated_by = excluded.updated_by;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Passages de CAL (comité / revue tarifaire – définition et fréquence paramétrables)
-- ---------------------------------------------------------------------
create table public.revenue_reviews (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  review_date      date not null default current_date,
  horizon_from     date,
  horizon_to       date,
  situation_analysis text,
  occupancy_snapshot jsonb,           -- TO / pickup figés au moment de la revue
  upcoming_events  text,
  current_rates    jsonb,
  recommendations  jsonb,
  decisions        text,
  owner_id         uuid references public.profiles(id),
  actions          jsonb not null default '[]'::jsonb,   -- [{action, responsable, echeance, fait}]
  outcome_review   text,                                 -- mesure a posteriori
  created_at       timestamptz not null default now()
);
create trigger trg_rr_audit after insert or update or delete on public.revenue_reviews for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- INDICATEURS
-- ---------------------------------------------------------------------
create or replace view public.v_kpi_daily with (security_invoker = true) as
with days as (
  select e.id as establishment_id, generate_series(current_date - 400, current_date + 400, interval '1 day')::date as d
    from public.establishments e
), cap as (
  select dd.establishment_id, dd.d,
         (select count(*) from public.rooms ro where ro.establishment_id = dd.establishment_id and ro.active and ro.sellable
             and not exists (select 1 from public.room_allocations a where a.room_id = ro.id and a.kind = 'hors_service' and a.period @> dd.d)) as available
    from days dd
)
select c.establishment_id, c.d as stay_date, extract(isodow from c.d)::int as dow,
       c.available as rooms_available,
       coalesce(v.rooms_sold, 0) as rooms_sold,
       case when c.available > 0 then round(coalesce(v.rooms_sold, 0)::numeric / c.available, 4) end as occupancy,
       coalesce(v.revenue_ht, 0) as room_revenue_ht,
       case when coalesce(v.rooms_sold, 0) > 0 then round(v.revenue_ht / v.rooms_sold, 2) end as adr_ht,
       case when c.available > 0 then round(coalesce(v.revenue_ht, 0) / c.available, 2) end as revpar_ht,
       h.rooms_sold as n1_rooms_sold, h.rooms_available as n1_rooms_available, h.room_revenue_ht as n1_revenue_ht,
       case when h.rooms_available > 0 then round(h.rooms_sold::numeric / h.rooms_available, 4) end as n1_occupancy
  from cap c
  left join public.v_room_revenue_daily v on v.establishment_id = c.establishment_id and v.stay_date = c.d
  left join public.historical_performance h on h.establishment_id = c.establishment_id and h.stay_date = c.d - 364;

-- Indicateurs agrégés sur une période (TO, ADR, RevPAR, annulations, délai, canaux)
create or replace function public.kpi_period(p_establishment uuid, p_from date, p_to date)
returns jsonb language sql stable security invoker set search_path = public as $$
  with k as (select * from public.v_kpi_daily where establishment_id = p_establishment and stay_date between p_from and p_to),
  res as (select r.*, ch.code as channel_code, ch.is_ota, ch.commission_pct, ch.fixed_fee from public.reservations r
            join public.reservation_channels ch on ch.id = r.channel_id
           where r.establishment_id = p_establishment and r.arrival_date between p_from and p_to),
  ch as (select ch.code, ch.name, ch.is_ota, count(distinct r.id) as reservations,
                sum(n.rate_ht) as revenue_ht,
                sum(n.rate_ht) * (1 - max(ch.commission_pct)/100) - max(ch.fixed_fee) * count(distinct r.id) as net_revenue_ht
           from public.reservations r
           join public.reservation_channels ch on ch.id = r.channel_id
           join public.reservation_rooms rr on rr.reservation_id = r.id
           join public.reservation_room_nights n on n.reservation_room_id = rr.id
          where r.establishment_id = p_establishment and r.status in ('option','confirmee','en_sejour','terminee')
            and n.stay_date between p_from and p_to
          group by ch.code, ch.name, ch.is_ota)
  select jsonb_build_object(
    'chambres_disponibles', (select sum(rooms_available) from k),
    'chambres_vendues', (select sum(rooms_sold) from k),
    'taux_occupation', (select round(sum(rooms_sold)::numeric / nullif(sum(rooms_available), 0), 4) from k),
    'ca_hebergement_ht', (select sum(room_revenue_ht) from k),
    'adr_ht', (select round(sum(room_revenue_ht) / nullif(sum(rooms_sold), 0), 2) from k),
    'revpar_ht', (select round(sum(room_revenue_ht) / nullif(sum(rooms_available), 0), 2) from k),
    'n1_taux_occupation', (select round(sum(n1_rooms_sold)::numeric / nullif(sum(n1_rooms_available), 0), 4) from k),
    'n1_ca_hebergement_ht', (select sum(n1_revenue_ht) from k),
    'taux_annulation', (select round(count(*) filter (where status = 'annulee')::numeric / nullif(count(*), 0), 4) from res),
    'delai_moyen_reservation_j', (select round(avg(arrival_date - created_at::date), 1) from res where status <> 'annulee'),
    'part_directe', (select round(sum(revenue_ht) filter (where not is_ota) / nullif(sum(revenue_ht), 0), 4) from ch),
    'part_ota', (select round(sum(revenue_ht) filter (where is_ota) / nullif(sum(revenue_ht), 0), 4) from ch),
    'par_canal', (select coalesce(jsonb_agg(to_jsonb(ch)), '[]'::jsonb) from ch)
  )
$$;

-- Calendrier Revenue Management (une ligne par jour)
create or replace view public.v_revenue_calendar with (security_invoker = true) as
select k.establishment_id, k.stay_date, k.dow,
       (select s.name from public.seasons s where s.establishment_id = k.establishment_id and k.stay_date between s.start_date and s.end_date) as season,
       k.rooms_available, k.rooms_sold, k.occupancy, k.adr_ht, k.room_revenue_ht,
       (select round(avg(recommended_price_ttc), 2) from public.pricing_recommendations p
         where p.establishment_id = k.establishment_id and p.stay_date = k.stay_date and p.status = 'en_attente') as recommended_avg_ttc,
       (select p.demand_level from public.pricing_recommendations p
         where p.establishment_id = k.establishment_id and p.stay_date = k.stay_date and p.status in ('en_attente','acceptee')
         order by array_position(array['faible','normale','forte','tres_forte'], p.demand_level) desc limit 1) as demand_level_reco,
       (select string_agg(le.name || ' (' || le.impact || ')', ', ') from public.local_events le
         where le.establishment_id = k.establishment_id and k.stay_date between le.start_date and le.end_date) as events,
       (select max(le.impact) from public.local_events le
         where le.establishment_id = k.establishment_id and k.stay_date between le.start_date and le.end_date) as max_event_impact,
       (select count(*) from public.pricing_recommendations p
         where p.establishment_id = k.establishment_id and p.stay_date = k.stay_date and p.status = 'en_attente') as pending_recos
  from public.v_kpi_daily k
 where k.stay_date >= current_date - 30;
