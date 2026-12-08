-- 2400 – Grille tarifaire saisonnière, calendrier tarifaire et tableau de bord Revenue management
-- Étude du 08/12/2026 (hébergement individuel uniquement). Tous les prix sont des prix publics TTC par nuit
-- et par chambre, petit-déjeuner NON compris. Rien n'est appliqué automatiquement : la grille est écrite
-- dans le calendrier seulement quand un utilisateur clique « Appliquer la grille ».

-- 1. Bornes par saison
alter table public.seasons add column if not exists min_price_ttc numeric(10,2);
alter table public.seasons add column if not exists max_price_ttc numeric(10,2);
alter table public.seasons add column if not exists notes text;
alter table public.seasons drop constraint if exists seasons_minmax_chk;
alter table public.seasons add constraint seasons_minmax_chk check (min_price_ttc is null or max_price_ttc is null or min_price_ttc <= max_price_ttc);

-- 2. Catégorie et coefficient de prix par chambre (1 = suite de référence)
alter table public.rooms add column if not exists price_category text;
alter table public.rooms add column if not exists price_coefficient numeric(4,3) not null default 1.000;
alter table public.rooms drop constraint if exists rooms_price_coef_chk;
alter table public.rooms add constraint rooms_price_coef_chk check (price_coefficient between 0.3 and 3);

-- 3. Objectifs mensuels et historique déclaratif
create table if not exists public.revenue_targets (
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  year             int not null,
  month            int not null check (month between 1 and 12),
  target_ttc       numeric(12,2) not null check (target_ttc >= 0),
  notes            text,
  primary key (establishment_id, year, month)
);
create table if not exists public.revenue_history_annual (
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  year             int not null,
  segment          text not null,
  revenue_ttc      numeric(12,2) not null,
  room_nights      int not null,
  source           text not null,
  primary key (establishment_id, year, segment)
);
alter table public.revenue_targets enable row level security;
alter table public.revenue_history_annual enable row level security;
do $do$ declare t text; begin
  foreach t in array array['revenue_targets', 'revenue_history_annual'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.has_perm(''revenue.read'')))', t || '_select', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.has_perm(''revenue.write''))) with check ((select public.has_perm(''revenue.write'')))', t || '_write', t);
  end loop;
end $do$;
grant select, insert, update, delete on public.revenue_targets, public.revenue_history_annual to authenticated;
drop trigger if exists trg_revenue_targets_audit on public.revenue_targets;
create trigger trg_revenue_targets_audit after insert or update or delete on public.revenue_targets for each row execute function public.audit_row();
drop trigger if exists trg_seasons_audit on public.seasons;
create trigger trg_seasons_audit after insert or update or delete on public.seasons for each row execute function public.audit_row();

-- 4. Prix de grille d'une date (avant ajustements dynamiques)
create or replace function public.grid_price(p_rule uuid, p_date date)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare pr record; s record; v_ev public.impact_level; v numeric;
begin
  select * into pr from public.pricing_rules where id = p_rule;
  if not found then return null; end if;
  select * into s from public.seasons where establishment_id = pr.establishment_id and p_date between start_date and end_date;
  select max(le.impact) into v_ev from public.local_events le where le.establishment_id = pr.establishment_id and p_date between le.start_date and le.end_date;
  v := pr.base_price_ttc * coalesce(s.price_factor, 1);
  if extract(isodow from p_date)::int = any(pr.weekend_days) then v := v * (1 + pr.weekend_uplift_pct / 100); end if;
  if v_ev is not null then v := v * (1 + coalesce((pr.event_uplift_pct->>v_ev::text)::numeric, 0) / 100); end if;
  v := round(v / pr.rounding_step) * pr.rounding_step;
  v := greatest(v, coalesce(s.min_price_ttc, pr.min_price_ttc), pr.min_price_ttc);
  v := least(v, coalesce(s.max_price_ttc, pr.max_price_ttc), pr.max_price_ttc);
  return v;
end $$;
revoke execute on function public.grid_price(uuid, date) from public, anon;
grant execute on function public.grid_price(uuid, date) to authenticated;

-- 5. Écrire la grille dans le calendrier (action humaine ; les prix saisis à la main sont conservés)
create or replace function public.apply_season_grid(p_from date, p_to date, p_overwrite_manual boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare pr record; d date; v numeric; v_min int; v_lvl text; v_ev public.impact_level; n int := 0;
begin
  if not public.has_perm('revenue.write') then raise exception 'Droit insuffisant'; end if;
  if p_to < p_from or p_to > p_from + 800 then raise exception 'Période invalide (800 jours au plus)'; end if;
  for pr in select * from public.pricing_rules where active loop
    d := greatest(p_from, current_date);
    while d <= p_to loop
      v := public.grid_price(pr.id, d);
      select level into v_lvl from public.seasons where establishment_id = pr.establishment_id and d between start_date and end_date;
      select max(impact) into v_ev from public.local_events where establishment_id = pr.establishment_id and d between start_date and end_date;
      -- séjour minimum 2 nuits le samedi en haute saison et pendant les événements forts
      v_min := case when v_ev in ('fort', 'tres_fort') then 2
                    when extract(isodow from d) = 6 and v_lvl in ('haute', 'tres_haute') then 2 else null end;
      insert into public.room_rates (rate_plan_id, room_type_id, stay_date, price_ttc, min_stay, source, updated_by)
      values (pr.reference_rate_plan_id, pr.room_type_id, d, v, v_min, 'grille', auth.uid())
      on conflict (rate_plan_id, room_type_id, stay_date) do update
        set price_ttc = excluded.price_ttc, min_stay = excluded.min_stay, source = 'grille', updated_at = now(), updated_by = auth.uid()
        where p_overwrite_manual or public.room_rates.source <> 'manuel';
      if found then n := n + 1; end if;
      d := d + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function public.apply_season_grid(date, date, boolean) from public, anon;
grant execute on function public.apply_season_grid(date, date, boolean) to authenticated;

-- 6. Calendrier tarifaire : grille, prix appliqué, prix recommandé, remplissage et lecture rapide
create or replace function public.rate_calendar(p_from date, p_to date)
returns table (stay_date date, season text, season_level text, weekend boolean, events text, event_impact text,
               grid_price numeric, applied_price numeric, applied_source text, recommended_price numeric, reco_id uuid,
               reco_reason text, rooms_sold int, capacity int, occupancy numeric, lead_days int, comp_median numeric,
               status text, status_reason text)
language plpgsql stable security definer set search_path = public as $$
declare pr record; d date; r record;
begin
  if not public.has_perm('revenue.read') then raise exception 'Droit insuffisant'; end if;
  select * into pr from public.pricing_rules where active order by base_price_ttc desc limit 1;
  if not found then return; end if;
  d := p_from;
  while d <= least(p_to, p_from + 400) loop
    stay_date := d; lead_days := d - current_date;
    weekend := extract(isodow from d)::int = any(pr.weekend_days);
    select s.name, s.level into season, season_level from public.seasons s where s.establishment_id = pr.establishment_id and d between s.start_date and s.end_date;
    select string_agg(le.name, ', '), max(le.impact)::text into events, event_impact from public.local_events le
     where le.establishment_id = pr.establishment_id and d between le.start_date and le.end_date;
    grid_price := public.grid_price(pr.id, d);
    select rr.price_ttc, rr.source into applied_price, applied_source from public.room_rates rr
     where rr.rate_plan_id = pr.reference_rate_plan_id and rr.room_type_id = pr.room_type_id and rr.stay_date = d;
    select p.recommended_price_ttc, p.id, p.justification into recommended_price, reco_id, reco_reason from public.pricing_recommendations p
     where p.room_type_id = pr.room_type_id and p.rate_plan_id = pr.reference_rate_plan_id and p.stay_date = d and p.status = 'en_attente'
     order by p.computed_at desc limit 1;
    capacity := public.room_capacity(pr.room_type_id, d);
    rooms_sold := public.rooms_sold(pr.room_type_id, d);
    occupancy := case when capacity > 0 then round(rooms_sold::numeric / capacity, 3) end;
    select c.median_ttc into comp_median from public.competitor_benchmark(pr.establishment_id, d) c where c.n >= 2;
    -- lecture rapide, par ordre de priorité
    status := 'ok'; status_reason := 'Prix cohérent avec la demande';
    if d < current_date then status := 'passe'; status_reason := 'Date passée';
    elsif lead_days <= 21 and coalesce(occupancy, 0) <= 0.23 and event_impact is null then
      status := 'stimuler'; status_reason := format('J-%s, %s chambre(s) vendue(s) sur %s : stimuler les réservations', lead_days, rooms_sold, capacity);
    elsif comp_median is not null and coalesce(applied_price, grid_price) > comp_median * 1.15 and coalesce(occupancy, 0) < 0.34 then
      status := 'trop_cher'; status_reason := format('%s € contre %s € chez les concurrents, remplissage faible', round(coalesce(applied_price, grid_price)), round(comp_median));
    elsif recommended_price is not null and recommended_price < coalesce(applied_price, grid_price) - 5 then
      status := 'trop_cher'; status_reason := 'Le moteur recommande de baisser : ' || reco_reason;
    elsif coalesce(occupancy, 0) >= 0.88 or (comp_median is not null and coalesce(applied_price, grid_price) < comp_median * 0.85) then
      status := 'trop_bas'; status_reason := case when coalesce(occupancy, 0) >= 0.88 then 'Presque complet : les dernières chambres peuvent être vendues plus cher'
                                                else format('%s € contre %s € chez les concurrents', round(coalesce(applied_price, grid_price)), round(comp_median)) end;
    elsif recommended_price is not null and recommended_price > coalesce(applied_price, grid_price) + 5 then
      status := 'augmenter'; status_reason := 'Le moteur recommande d''augmenter : ' || reco_reason;
    elsif coalesce(occupancy, 0) >= 0.66 and lead_days > 7 then
      status := 'augmenter'; status_reason := format('%s chambres vendues sur %s à J-%s', rooms_sold, capacity, lead_days);
    end if;
    return next;
    d := d + 1;
  end loop;
end $$;
revoke execute on function public.rate_calendar(date, date) from public, anon;
grant execute on function public.rate_calendar(date, date) to authenticated;

-- 7. Tableau de bord Revenue management (montants TTC payés par les clients, nuitées hébergement)
create or replace function public.rm_dashboard(p_year int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_est uuid; v_from date := make_date(p_year, 1, 1); v_to date := make_date(p_year, 12, 31); res jsonb;
begin
  if not public.has_perm('revenue.read') then raise exception 'Droit insuffisant'; end if;
  v_est := coalesce((select pr.default_establishment_id from public.profiles pr where pr.id = auth.uid()),
                    (select e.id from public.establishments e order by e.created_at limit 1));
  with nights as (
    select n.stay_date, n.rate_ttc, r.id as res_id, r.channel_id, r.created_at, r.arrival_date,
           case when r.group_id is not null then 'groupe' else 'individuel' end as segment,
           r.status in ('en_sejour', 'terminee') or n.stay_date < current_date as realized
      from public.reservation_room_nights n
      join public.reservation_rooms rr on rr.id = n.reservation_room_id
      join public.reservations r on r.id = rr.reservation_id
     where r.establishment_id = v_est and r.status in ('option', 'confirmee', 'en_sejour', 'terminee')
       and n.stay_date between v_from and v_to),
  cap as (select extract(month from k.stay_date)::int as m, sum(k.rooms_available) as available
            from public.v_kpi_daily k where k.establishment_id = v_est and k.stay_date between v_from and v_to group by 1),
  months as (
    select m.m,
           coalesce(c.available, 0) as available,
           (select count(*) from nights x where extract(month from x.stay_date) = m.m) as sold,
           (select coalesce(sum(rate_ttc), 0) from nights x where extract(month from x.stay_date) = m.m) as revenue,
           (select coalesce(sum(rate_ttc), 0) from nights x where extract(month from x.stay_date) = m.m and x.realized) as realized,
           (select coalesce(sum(rate_ttc), 0) from nights x where extract(month from x.stay_date) = m.m and x.segment = 'individuel') as revenue_indiv,
           (select count(*) from nights x where extract(month from x.stay_date) = m.m and x.segment = 'individuel') as sold_indiv,
           (select target_ttc from public.revenue_targets t where t.establishment_id = v_est and t.year = p_year and t.month = m.m) as target,
           (select sum(h.room_revenue_ht) from public.historical_performance h where h.establishment_id = v_est
              and h.stay_date between make_date(p_year - 1, m.m, 1) and (make_date(p_year - 1, m.m, 1) + interval '1 month' - interval '1 day')::date) as n1_revenue_ht,
           (select sum(h.rooms_sold) from public.historical_performance h where h.establishment_id = v_est
              and h.stay_date between make_date(p_year - 1, m.m, 1) and (make_date(p_year - 1, m.m, 1) + interval '1 month' - interval '1 day')::date) as n1_sold
      from generate_series(1, 12) m(m) left join cap c on c.m = m.m)
  select jsonb_build_object(
    'year', p_year,
    'months', (select jsonb_agg(jsonb_build_object('month', m, 'available', available, 'sold', sold, 'revenue', revenue, 'realized', realized,
                 'revenue_indiv', revenue_indiv, 'sold_indiv', sold_indiv, 'target', target,
                 'occupancy', case when available > 0 then round(sold::numeric / available, 4) end,
                 'adr', case when sold > 0 then round(revenue / sold, 2) end,
                 'revpar', case when available > 0 then round(revenue / available, 2) end,
                 'gap', case when target is not null then revenue - target end,
                 'n1_revenue_ht', n1_revenue_ht, 'n1_sold', n1_sold) order by m) from months),
    'totals', (select jsonb_build_object('available', sum(available), 'sold', sum(sold), 'revenue', sum(revenue), 'realized', sum(realized),
                 'forecast', sum(revenue) - sum(realized), 'target', sum(target),
                 'occupancy', case when sum(available) > 0 then round(sum(sold)::numeric / sum(available), 4) end,
                 'adr', case when sum(sold) > 0 then round(sum(revenue) / sum(sold), 2) end,
                 'revpar', case when sum(available) > 0 then round(sum(revenue) / sum(available), 2) end) from months),
    'channels', (select coalesce(jsonb_agg(jsonb_build_object('channel', ch.name, 'commission_pct', ch.commission_pct, 'sold', x.sold, 'revenue', x.revenue,
                   'net', round(x.revenue * (1 - coalesce(ch.commission_pct, 0) / 100), 2), 'adr', round(x.revenue / nullif(x.sold, 0), 2)) order by x.revenue desc), '[]')
                   from (select channel_id, count(*) sold, sum(rate_ttc) revenue from nights group by 1) x join public.reservation_channels ch on ch.id = x.channel_id),
    'segments', (select coalesce(jsonb_agg(jsonb_build_object('segment', segment, 'sold', sold, 'revenue', revenue)), '[]')
                   from (select segment, count(*) sold, sum(rate_ttc) revenue from nights group by 1) s),
    'seasons', (select coalesce(jsonb_agg(jsonb_build_object('season', s.name, 'level', s.level, 'from', s.start_date, 'to', s.end_date,
                   'sold', (select count(*) from nights x where x.stay_date between s.start_date and s.end_date),
                   'revenue', (select coalesce(sum(rate_ttc), 0) from nights x where x.stay_date between s.start_date and s.end_date),
                   'available', (select sum(k.rooms_available) from public.v_kpi_daily k where k.establishment_id = v_est and k.stay_date between greatest(s.start_date, v_from) and least(s.end_date, v_to)))
                   order by s.start_date), '[]')
                   from public.seasons s where s.establishment_id = v_est and s.end_date >= v_from and s.start_date <= v_to),
    'lead_days_avg', (select round(avg(arrival_date - created_at::date), 1) from (select distinct res_id, arrival_date, created_at from nights) z),
    'pickup_7d', (select count(*) from nights x join public.reservations r on r.id = x.res_id where r.created_at >= now() - interval '7 days'),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('segment', segment, 'revenue', revenue_ttc, 'room_nights', room_nights, 'source', source)), '[]')
                  from public.revenue_history_annual h where h.establishment_id = v_est and h.year = p_year - 1)
  ) into res;
  return res;
end $$;
revoke execute on function public.rm_dashboard(int) from public, anon;
grant execute on function public.rm_dashboard(int) to authenticated;

-- 8. Alerte hebdomadaire : mois à venir en retard sur l'objectif
insert into public.automation_settings (establishment_id, code, label, enabled, params)
select id, 'objectifs_revenue', 'Alerte retard sur les objectifs hébergement', true, '{"seuil_30j": 70, "seuil_60j": 45, "seuil_90j": 25}'::jsonb
  from public.establishments
on conflict (establishment_id, code) do nothing;

create or replace function public.rm_target_alerts()
returns int language plpgsql security definer set search_path = public as $$
declare e record; t record; v_start date; v_lead int; v_otb numeric; v_need numeric; v_pct numeric; n int := 0;
begin
  for e in select id from public.establishments loop
    if not public.automation_enabled(e.id, 'objectifs_revenue') then continue; end if;
    for t in select * from public.revenue_targets where establishment_id = e.id and target_ttc > 0
               and make_date(year, month, 1) between date_trunc('month', current_date)::date and current_date + 90 loop
      v_start := make_date(t.year, t.month, 1);
      v_lead := greatest(v_start - current_date, 0);
      v_pct := case when v_lead <= 30 then public.automation_param(e.id, 'objectifs_revenue', 'seuil_30j', 70)
                    when v_lead <= 60 then public.automation_param(e.id, 'objectifs_revenue', 'seuil_60j', 45)
                    else public.automation_param(e.id, 'objectifs_revenue', 'seuil_90j', 25) end;
      select coalesce(sum(n2.rate_ttc), 0) into v_otb
        from public.reservation_room_nights n2 join public.reservation_rooms rr on rr.id = n2.reservation_room_id
        join public.reservations r on r.id = rr.reservation_id
       where r.establishment_id = e.id and r.status in ('option', 'confirmee', 'en_sejour', 'terminee')
         and n2.stay_date between v_start and (v_start + interval '1 month' - interval '1 day')::date;
      v_need := round(t.target_ttc * v_pct / 100);
      if v_otb < v_need then
        if public.notify(e.id, 'direction', 'revenue_objectif', 'attention',
             format('%s %s : %s € réservés pour un objectif de %s €', to_char(v_start, 'TMMonth'), t.year, round(v_otb), round(t.target_ttc)),
             format('À cette date, il faudrait au moins %s %% de l''objectif (%s €). Revenue management › Calendrier tarifaire : repérez les dates « à stimuler ».', v_pct, v_need),
             null, null, format('rm_obj:%s-%s:%s', t.year, t.month, to_char(current_date, 'IYYY-IW'))) then n := n + 1; end if;
      end if;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function public.rm_target_alerts() from public, anon, authenticated;

do $do$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('gah-objectifs') where exists (select 1 from cron.job where jobname = 'gah-objectifs');
    perform cron.schedule('gah-objectifs', '45 5 * * 1', 'select public.rm_target_alerts()');
  end if;
end $do$;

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
        -- bornes propres à la saison (grille tarifaire)
        if season.min_price_ttc is not null and rec < season.min_price_ttc then rec := season.min_price_ttc; why := why || format('Minimum de la saison %s €', season.min_price_ttc); end if;
        if season.max_price_ttc is not null and rec > season.max_price_ttc then rec := season.max_price_ttc; why := why || format('Maximum de la saison %s €', season.max_price_ttc); end if;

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


-- 9. Données de l'étude (proposition modifiable dans Revenue management › Paramètres)
do $do$
declare e record; v_type uuid; v_plan uuid;
begin
  for e in select id from public.establishments loop
    -- catégories et coefficients (seulement si aucun coefficient n'a encore été saisi)
    if not exists (select 1 from public.rooms where establishment_id = e.id and (price_coefficient <> 1 or price_category is not null)) then
      update public.rooms set price_category = 'Charme (salle de bains partagée)', price_coefficient = 0.55 where establishment_id = e.id and name in ('Bayonne', 'Saint-James', 'Île aux Oiseaux');
      update public.rooms set price_category = 'Supérieure', price_coefficient = 0.85 where establishment_id = e.id and name in ('Curiosités', 'Panache');
      update public.rooms set price_category = 'Suite', price_coefficient = 1.00 where establishment_id = e.id and name in ('Aliénor', 'Rosa Bonheur', 'Montesquieu');
      update public.rooms set price_category = 'Prestige', price_coefficient = 1.40 where establishment_id = e.id and name = 'Honey Moon';
    end if;

    -- règle de prix de référence (suite de référence, tarif flexible)
    select id into v_type from public.room_types where establishment_id = e.id and code = 'SUITE';
    select id into v_plan from public.rate_plans where establishment_id = e.id and code = 'FLEX';
    if v_type is not null and v_plan is not null and not exists (select 1 from public.pricing_rules where establishment_id = e.id) then
      insert into public.pricing_rules (establishment_id, room_type_id, reference_rate_plan_id, base_price_ttc, min_price_ttc, max_price_ttc,
             weekend_days, weekend_uplift_pct, event_uplift_pct, high_occ_threshold, high_occ_uplift_pct, very_high_occ_threshold,
             very_high_occ_uplift_pct, pickup_uplift_pct, pickup_trigger_rooms, low_demand_lead_days, low_demand_occ, low_demand_discount_pct,
             rounding_step, min_change_eur)
      values (e.id, v_type, v_plan, 180, 145, 300, '{5,6}', 12, '{"faible":0,"moyen":5,"fort":12,"tres_fort":20}', 0.660, 10, 0.880, 18,
              5, 2, 14, 0.230, 8, 5, 10);
    end if;

    -- saisons commerciales (seulement si aucune saison n'existe)
    if not exists (select 1 from public.seasons where establishment_id = e.id) then
      insert into public.seasons (establishment_id, name, level, start_date, end_date, price_factor, min_price_ttc, max_price_ttc, notes) values
        (e.id, 'Basse saison (décembre)', 'basse', '2026-12-08', '2026-12-18', 0.92, 145, 210, 'Avant les fêtes'),
        (e.id, 'Fêtes de fin d''année 2026', 'moyenne', '2026-12-19', '2027-01-03', 1.00, 160, 250, 'Vacances de Noël zone A ; réveillon traité en date spéciale'),
        (e.id, 'Basse saison d''hiver', 'basse', '2027-01-04', '2027-02-12', 0.92, 145, 210, 'Période la plus creuse ; Jumping début février'),
        (e.id, 'Vacances d''hiver et début de printemps', 'moyenne', '2027-02-13', '2027-04-09', 1.00, 160, 235, 'Vacances d''hiver zone A (13/02 – 01/03), salons de mars, Pâques'),
        (e.id, 'Printemps et début d''été', 'haute', '2027-04-10', '2027-07-02', 1.14, 180, 280, 'Vacances de printemps zone A, Semaine des Primeurs, ponts de mai, saison des mariages'),
        (e.id, 'Été', 'tres_haute', '2027-07-03', '2027-08-29', 1.25, 195, 300, 'Grandes vacances, Bordeaux Fête le Vin et Tall Ships (7–11 juillet)'),
        (e.id, 'Arrière-saison et vendanges', 'haute', '2027-08-30', '2027-10-16', 1.14, 180, 280, 'Septembre très demandé à Bordeaux (loisirs et affaires), vendanges'),
        (e.id, 'Vacances de la Toussaint', 'moyenne', '2027-10-17', '2027-11-01', 1.00, 160, 235, 'Dates 2027 indicatives (calendrier scolaire 2027-2028 à confirmer)'),
        (e.id, 'Basse saison d''automne', 'basse', '2027-11-02', '2027-12-17', 0.92, 145, 210, 'Pont du 11 novembre traité en date spéciale'),
        (e.id, 'Fêtes de fin d''année 2027', 'moyenne', '2027-12-18', '2028-01-02', 1.00, 160, 250, 'Vacances de Noël');
    end if;

    -- dates spéciales 2027 (jours fériés, ponts, événements) ; nuits concernées, dates incluses
    if not exists (select 1 from public.local_events where establishment_id = e.id and source = 'étude tarifaire 08/12/2026') then
      insert into public.local_events (establishment_id, name, category, start_date, end_date, impact, source, source_url, notes) values
        (e.id, 'Réveillon du Nouvel An', 'jour_ferie', '2026-12-31', '2026-12-31', 'tres_fort', 'étude tarifaire 08/12/2026', null, null),
        (e.id, 'Jumping International de Bordeaux', 'sport', '2027-02-04', '2027-02-06', 'moyen', 'étude tarifaire 08/12/2026', 'https://info-bordeaux.fr/evenements-annuels/', 'Parc des Expositions, 4 au 7 février 2027'),
        (e.id, 'Salon des Vignerons Indépendants', 'salon', '2027-03-12', '2027-03-13', 'faible', 'étude tarifaire 08/12/2026', 'https://www.abcsalles.com/agenda/salon-vignerons-independants-bordeaux', '12 au 14 mars 2027, 30 000 visiteurs'),
        (e.id, 'Week-end de Pâques', 'jour_ferie', '2027-03-26', '2027-03-28', 'moyen', 'étude tarifaire 08/12/2026', null, 'Lundi de Pâques 29 mars 2027'),
        (e.id, 'Semaine des Primeurs', 'salon', '2027-04-18', '2027-04-21', 'fort', 'étude tarifaire 08/12/2026', 'https://ugcb.net/evenements/semaine-des-primeurs/', 'Union des Grands Crus, 19 au 22 avril 2027 : forte demande professionnelle'),
        (e.id, 'Pont de l''Ascension', 'pont', '2027-05-05', '2027-05-08', 'fort', 'étude tarifaire 08/12/2026', null, 'Ascension jeudi 6 mai, 8 mai samedi ; écoles fermées du 5 au 10 mai (zone A)'),
        (e.id, 'Week-end de Pentecôte', 'jour_ferie', '2027-05-14', '2027-05-16', 'moyen', 'étude tarifaire 08/12/2026', null, 'Lundi de Pentecôte 17 mai 2027'),
        (e.id, 'Bordeaux Fête le Vin et Tall Ships Races', 'festival', '2027-07-06', '2027-07-10', 'tres_fort', 'étude tarifaire 08/12/2026', 'https://www.bordeaux-fete-le-vin.com/', '7 au 11 juillet 2027, édition exceptionnelle (pas d''édition en 2026)'),
        (e.id, 'Fête nationale', 'jour_ferie', '2027-07-13', '2027-07-13', 'moyen', 'étude tarifaire 08/12/2026', null, '14 juillet un mercredi'),
        (e.id, 'Week-end du 15 août', 'jour_ferie', '2027-08-13', '2027-08-14', 'moyen', 'étude tarifaire 08/12/2026', null, null),
        (e.id, 'Week-end de la Toussaint', 'jour_ferie', '2027-10-29', '2027-10-31', 'moyen', 'étude tarifaire 08/12/2026', null, '1er novembre un lundi'),
        (e.id, 'Pont du 11 novembre', 'pont', '2027-11-10', '2027-11-13', 'moyen', 'étude tarifaire 08/12/2026', null, '11 novembre un jeudi'),
        (e.id, 'Noël', 'jour_ferie', '2027-12-24', '2027-12-25', 'moyen', 'étude tarifaire 08/12/2026', null, null),
        (e.id, 'Réveillon du Nouvel An', 'jour_ferie', '2027-12-31', '2027-12-31', 'tres_fort', 'étude tarifaire 08/12/2026', null, null);
    end if;

    -- objectifs 2027 : 110 000 € répartis selon la saisonnalité (proposition)
    if not exists (select 1 from public.revenue_targets where establishment_id = e.id and year = 2027) then
      insert into public.revenue_targets (establishment_id, year, month, target_ttc, notes)
      select e.id, 2027, m, round(110000 * w / 100), 'Proposition de l''étude du 08/12/2026, à ajuster'
        from (values (1, 4), (2, 5), (3, 7), (4, 10), (5, 11), (6, 11), (7, 12), (8, 11), (9, 11), (10, 8), (11, 5), (12, 5)) as x(m, w);
    end if;

    -- historique 2026 déclaré par la direction (non présent dans le PMS)
    insert into public.revenue_history_annual (establishment_id, year, segment, revenue_ttc, room_nights, source) values
      (e.id, 2026, 'Airbnb (montant payé par les voyageurs)', 70000, 389, 'déclaratif direction 08/12/2026'),
      (e.id, 2026, 'Réservations directes', 4500, 25, 'déclaratif direction 08/12/2026'),
      (e.id, 2026, 'Mariages', 10000, 54, 'déclaratif direction 08/12/2026'),
      (e.id, 2026, 'Séminaires', 10800, 60, 'déclaratif direction 08/12/2026')
    on conflict do nothing;
  end loop;
end $do$;
