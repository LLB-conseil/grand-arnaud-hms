-- 2300 – Benchmark concurrentiel (Revenue management)
-- Pas de collecte automatique sur Booking ou Airbnb (interdite par leurs conditions) : les prix des
-- concurrents sont relevés par l'équipe. Chaque nuit, l'application compare vos prix à la médiane des
-- relevés récents, conserve une photo du positionnement et en tient compte dans les recommandations.

create table if not exists public.competitors (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  name             text not null,
  town             text,
  segment          text not null default 'les_deux' check (segment in ('hebergement', 'evenementiel', 'les_deux', 'reference')),
  rooms            int,
  capacity_seated  int,
  website_url      text,
  booking_url      text,
  notes            text,
  active           boolean not null default true,
  sort_order       int not null default 0,
  created_at       timestamptz not null default now()
);
create table if not exists public.competitor_rates (
  id             uuid primary key default gen_random_uuid(),
  competitor_id  uuid not null references public.competitors(id) on delete cascade,
  kind           text not null default 'nuit' check (kind in ('nuit', 'journee_etude', 'seminaire_residentiel', 'mariage')),
  stay_date      date,
  price_ttc      numeric(10,2) not null check (price_ttc > 0),
  details        text,
  source         text,
  observed_on    date not null default current_date,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  check (kind <> 'nuit' or stay_date is not null)
);
create index if not exists competitor_rates_date_idx on public.competitor_rates (stay_date, competitor_id, observed_on desc);
create table if not exists public.revenue_benchmark_daily (
  snapshot_date    date not null default current_date,
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  stay_date        date not null,
  my_price_ttc     numeric(10,2),
  median_ttc       numeric(10,2),
  min_ttc          numeric(10,2),
  max_ttc          numeric(10,2),
  n                int not null default 0,
  occupancy        numeric(5,3),
  gap_pct          numeric(6,1),
  primary key (establishment_id, snapshot_date, stay_date)
);

alter table public.competitors enable row level security;
alter table public.competitor_rates enable row level security;
alter table public.revenue_benchmark_daily enable row level security;
do $do$ declare t text; begin
  foreach t in array array['competitors', 'competitor_rates'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.has_perm(''revenue.read'')))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select public.has_perm(''revenue.write'')))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select public.has_perm(''revenue.write''))) with check ((select public.has_perm(''revenue.write'')))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select public.has_perm(''revenue.write'')))', t || '_delete', t);
  end loop;
end $do$;
drop policy if exists revenue_benchmark_daily_select on public.revenue_benchmark_daily;
create policy revenue_benchmark_daily_select on public.revenue_benchmark_daily for select to authenticated using ((select public.has_perm('revenue.read')));
grant select, insert, update, delete on public.competitors, public.competitor_rates to authenticated;
grant select on public.revenue_benchmark_daily to authenticated;
drop trigger if exists trg_competitors_audit on public.competitors;
create trigger trg_competitors_audit after insert or update or delete on public.competitors for each row execute function public.audit_row();

insert into public.automation_settings (establishment_id, code, label, enabled, params)
select id, 'benchmark', 'Benchmark concurrentiel', true, '{"ecart_tolere_pct": 10, "ajustement_max_pct": 8, "fraicheur_jours": 45}'::jsonb
  from public.establishments
on conflict (establishment_id, code) do nothing;

-- Médiane des derniers prix « nuit » relevés pour une date (un relevé par concurrent, le plus récent, assez frais)
create or replace function public.competitor_benchmark(p_est uuid, p_date date)
returns table (median_ttc numeric, min_ttc numeric, max_ttc numeric, n int)
language sql stable security definer set search_path = public as $$
  with last as (
    select distinct on (r.competitor_id) r.price_ttc
      from public.competitor_rates r join public.competitors c on c.id = r.competitor_id
     where c.establishment_id = p_est and c.active and c.segment in ('hebergement', 'les_deux')
       and r.kind = 'nuit' and r.stay_date = p_date
       and r.observed_on >= current_date - public.automation_param(p_est, 'benchmark', 'fraicheur_jours', 45)::int
     order by r.competitor_id, r.observed_on desc, r.created_at desc)
  select round((percentile_cont(0.5) within group (order by price_ttc))::numeric, 2), min(price_ttc), max(price_ttc), count(*)::int from last
$$;
revoke execute on function public.competitor_benchmark(uuid, date) from public, anon;
grant execute on function public.competitor_benchmark(uuid, date) to authenticated;

-- Votre prix affiché pour une date : moyenne des grilles de référence (ou prix de base)
create or replace function public.my_reference_price(p_est uuid, p_date date)
returns numeric language sql stable security definer set search_path = public as $$
  select round(avg(coalesce((select rr.price_ttc from public.room_rates rr
                              where rr.rate_plan_id = p.reference_rate_plan_id and rr.room_type_id = p.room_type_id and rr.stay_date = p_date),
                            p.base_price_ttc)), 2)
    from public.pricing_rules p where p.establishment_id = p_est and p.active
$$;
revoke execute on function public.my_reference_price(uuid, date) from public, anon;
grant execute on function public.my_reference_price(uuid, date) to authenticated;

-- Photo nocturne du positionnement sur 120 jours
create or replace function public.refresh_benchmark()
returns int language plpgsql security definer set search_path = public as $$
declare e record; d date; c record; v_my numeric; v_occ numeric; n int := 0;
begin
  if auth.uid() is not null and not public.has_perm('revenue.write') then raise exception 'Droit insuffisant'; end if;
  for e in select id from public.establishments loop
    if not public.automation_enabled(e.id, 'benchmark') then continue; end if;
    delete from public.revenue_benchmark_daily where establishment_id = e.id and snapshot_date = current_date;
    for d in select generate_series(current_date, current_date + 120, interval '1 day')::date loop
      select * into c from public.competitor_benchmark(e.id, d);
      v_my := public.my_reference_price(e.id, d);
      select k.occupancy into v_occ from public.v_kpi_daily k where k.establishment_id = e.id and k.stay_date = d;
      insert into public.revenue_benchmark_daily (establishment_id, stay_date, my_price_ttc, median_ttc, min_ttc, max_ttc, n, occupancy, gap_pct)
      values (e.id, d, v_my, c.median_ttc, c.min_ttc, c.max_ttc, coalesce(c.n, 0), v_occ,
              case when c.median_ttc > 0 and v_my is not null then round(v_my / c.median_ttc * 100 - 100, 1) end);
      n := n + 1;
    end loop;
    -- historique : 400 jours de photos
    delete from public.revenue_benchmark_daily where establishment_id = e.id and snapshot_date < current_date - 400;
  end loop;
  return n;
end $$;
revoke execute on function public.refresh_benchmark() from public, anon;
grant execute on function public.refresh_benchmark() to authenticated;

create or replace function public.generate_pricing_recommendations(p_from date default current_date, p_to date default current_date + 120)
returns int language plpgsql security definer set search_path = public as $$
declare
  pr record; d date; cap int; sold int; occ numeric; snap7 int; pickup int; lead int;
  ev_level public.impact_level; ev_names text; season record; cur numeric; rec numeric; pct numeric;
  f jsonb; why text[]; conf numeric; hist record; lvl text; n int := 0; v_impact numeric;
  comp record; v_comp_n int; v_tol numeric; v_adj_max numeric; v_gap numeric; v_adj numeric;
begin
  if auth.uid() is not null and not public.has_perm('revenue.write') then raise exception 'Droit insuffisant'; end if;
  for pr in select * from public.pricing_rules where active loop
    v_tol := public.automation_param(pr.establishment_id, 'benchmark', 'ecart_tolere_pct', 10);
    v_adj_max := public.automation_param(pr.establishment_id, 'benchmark', 'ajustement_max_pct', 8);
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

        -- Concurrents (prix relevés) : on se rapproche de leur médiane si l'écart dépasse la tolérance
        v_comp_n := 0;
        if public.automation_enabled(pr.establishment_id, 'benchmark') then
          select * into comp from public.competitor_benchmark(pr.establishment_id, d);
          v_comp_n := coalesce(comp.n, 0);
          if v_comp_n >= 2 and comp.median_ttc > 0 then
            v_gap := (rec * (1 + pct / 100)) / comp.median_ttc * 100 - 100;
            if abs(v_gap) > v_tol then
              v_adj := least(v_adj_max, round((abs(v_gap) - v_tol) / 2, 1)) * sign(-v_gap);
              pct := pct + v_adj;
              why := why || format('Concurrents : médiane %s € (%s relevé(s)), écart %s%s %% → %s%s %%',
                                   round(comp.median_ttc), comp.n, case when v_gap > 0 then '+' else '' end, round(v_gap),
                                   case when v_adj > 0 then '+' else '' end, v_adj);
              f := f || jsonb_build_object('concurrents_pct', v_adj, 'concurrents_mediane', comp.median_ttc);
            end if;
          end if;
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
                     + case when ev_level is not null then 0.05 else 0 end
                     + case when v_comp_n >= 2 then 0.05 else 0 end;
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

-- Concurrents retenus (recherche du 08/12/2026, sources publiques citées dans les notes ; à ajuster par l'équipe)
insert into public.competitors (establishment_id, name, town, segment, rooms, capacity_seated, website_url, notes, sort_order)
select e.id, v.name, v.town, v.segment, v.rooms, v.cap, v.url, v.notes, v.ord
  from public.establishments e,
  (values
    ('Château de Seguin', 'Lignan-de-Bordeaux', 'les_deux', 13, 250, 'https://www.1001salles.com/seminaire/chateau-de-seguin.aspx',
     'Voisin direct (Entre-deux-Mers). 13 chambres (gîte 5 épis, chambres d''hôtes, Maison du Lac). Mariages affichés 7 775 – 13 000 € (Bridebook). Séminaire résidentiel base 10 à 13 participants.', 1),
    ('Château Sénailhac', 'Tresses', 'les_deux', 7, 80, 'https://www.1001salles.com/seminaire/43522-chateau-senailhac.aspx',
     'Château de pierre blonde privatisable, 15 min de Bordeaux. 7 chambres dont 2 suites. Journée d''étude dès 45 € HT/pers., séminaire résidentiel dès 1 000 € HT. Chambres vendues sur Booking.', 2),
    ('Château Camiac', 'Camiac-et-Saint-Denis (Créon)', 'les_deux', 14, 130, 'https://www.1001salles.com/seminaire/63161-chateau-camiac.aspx',
     '10 chambres 4 étoiles + chambres d''hôtes, piscine, restaurant. Mariages dès 7 000 €. Salle de séminaire 50 pers. Chambres vendues sur Booking : bon repère pour le prix à la nuit.', 3),
    ('Château Erigoye', 'Portes de Bordeaux', 'evenementiel', null, null, 'https://www.funbooker.com/fr/annonce/chateau-erigoye-pres-de-bordeaux-33/voir',
     'Domaine XIXe, séminaires résidentiels jusqu''à 50 couchages. Capacités à préciser.', 4),
    ('Château de La Loubière', 'Bonnetan', 'evenementiel', 0, 100, 'https://bridebook.com/fr/wedding-venues/ch-teau-de-la-loubi-re-bonnetan-gironde-frqgnjvZgN',
     'Château XVIe privatisable à 16 km de Bordeaux, mariages 100 assis. Pas d''hébergement sur place : votre avantage. Activité à vérifier (une annonce le dit indisponible).', 5),
    ('Château Hôtel Grand Barrail', 'Saint-Émilion', 'reference', 46, null, 'https://www.1001salles.com/pro/blog/article/2612/seminaire-residentiel-a-bordeaux-lieux-privatisables-pour-2-jours-avec-votre-equipe',
     'Repère haut de gamme seulement (5 étoiles, spa, 46 chambres). Donne le plafond du marché des séminaires résidentiels ; hors médiane.', 6)
  ) as v(name, town, segment, rooms, cap, url, notes, ord)
 where not exists (select 1 from public.competitors c where c.establishment_id = e.id);

-- Chaque nuit à 4 h 15 (heure UTC), avant la routine quotidienne qui calcule les recommandations
do $do$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('gah-benchmark') where exists (select 1 from cron.job where jobname = 'gah-benchmark');
    perform cron.schedule('gah-benchmark', '15 4 * * *', 'select public.refresh_benchmark()');
  end if;
end $do$;
