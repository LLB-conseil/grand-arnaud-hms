-- 2600 – Budget annuel détaillé ; le Revenue management passe en HT, comme le budget
-- (les montants du budget ne sont pas dans ce fichier : ils sont saisis dans la base, pas dans le code public)

alter table public.revenue_targets rename column target_ttc to target_ht;
alter table public.revenue_targets add column if not exists target_room_nights int;
alter table public.revenue_history_annual rename column revenue_ttc to revenue_ht;

-- Lignes du classeur budgétaire telles quelles (mois, ou année quand month est vide)
create table if not exists public.budget_details (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  year             int not null,
  version          text not null check (version in ('budget', 'portefeuille', 'realise', 'complement')),
  section          text not null,
  line             text not null,
  unit             text not null check (unit in ('eur_ht', 'chambres_nuit', 'ratio', 'eur')),
  month            int check (month between 1 and 12),
  value            numeric(14,4) not null,
  sort_order       int not null default 0,
  source           text not null,
  imported_at      timestamptz not null default now()
);
create unique index if not exists budget_details_uq on public.budget_details (establishment_id, year, version, line, coalesce(month, 0));
alter table public.budget_details enable row level security;
drop policy if exists budget_details_select on public.budget_details;
drop policy if exists budget_details_write on public.budget_details;
create policy budget_details_select on public.budget_details for select to authenticated
  using ((select public.has_perm('finance.read')) or (select public.has_perm('revenue.read')));
create policy budget_details_write on public.budget_details for all to authenticated
  using ((select public.has_perm('finance.write'))) with check ((select public.has_perm('finance.write')));
grant select, insert, update, delete on public.budget_details to authenticated;
drop trigger if exists trg_budget_details_audit on public.budget_details;
create trigger trg_budget_details_audit after insert or update or delete on public.budget_details for each row execute function public.audit_row();

create or replace function public.rm_dashboard(p_year int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_est uuid; v_from date := make_date(p_year, 1, 1); v_to date := make_date(p_year, 12, 31); res jsonb;
begin
  if not public.has_perm('revenue.read') then raise exception 'Droit insuffisant'; end if;
  v_est := coalesce((select pr.default_establishment_id from public.profiles pr where pr.id = auth.uid()),
                    (select e.id from public.establishments e order by e.created_at limit 1));
  with nights as (
    select n.stay_date, n.rate_ht as rate_ttc, r.id as res_id, r.channel_id, r.created_at, r.arrival_date,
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
           (select target_ht from public.revenue_targets t where t.establishment_id = v_est and t.year = p_year and t.month = m.m) as target,
           (select target_room_nights from public.revenue_targets t where t.establishment_id = v_est and t.year = p_year and t.month = m.m) as target_rn,
           (select sum(h.room_revenue_ht) from public.historical_performance h where h.establishment_id = v_est
              and h.stay_date between make_date(p_year - 1, m.m, 1) and (make_date(p_year - 1, m.m, 1) + interval '1 month' - interval '1 day')::date) as n1_revenue_ht,
           (select sum(h.rooms_sold) from public.historical_performance h where h.establishment_id = v_est
              and h.stay_date between make_date(p_year - 1, m.m, 1) and (make_date(p_year - 1, m.m, 1) + interval '1 month' - interval '1 day')::date) as n1_sold
      from generate_series(1, 12) m(m) left join cap c on c.m = m.m)
  select jsonb_build_object(
    'year', p_year,
    'months', (select jsonb_agg(jsonb_build_object('month', m, 'available', available, 'sold', sold, 'revenue', revenue, 'realized', realized,
                 'revenue_indiv', revenue_indiv, 'sold_indiv', sold_indiv, 'target', target, 'target_rn', target_rn,
                 'occupancy', case when available > 0 then round(sold::numeric / available, 4) end,
                 'adr', case when sold > 0 then round(revenue / sold, 2) end,
                 'revpar', case when available > 0 then round(revenue / available, 2) end,
                 'gap', case when target is not null then revenue - target end,
                 'n1_revenue_ht', n1_revenue_ht, 'n1_sold', n1_sold) order by m) from months),
    'totals', (select jsonb_build_object('available', sum(available), 'sold', sum(sold), 'revenue', sum(revenue), 'realized', sum(realized),
                 'forecast', sum(revenue) - sum(realized), 'target', sum(target), 'target_rn', sum(target_rn),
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
    'history', (select coalesce(jsonb_agg(jsonb_build_object('segment', segment, 'revenue', revenue_ht, 'room_nights', room_nights, 'source', source)), '[]')
                  from public.revenue_history_annual h where h.establishment_id = v_est and h.year = p_year - 1),
    'budget_channels', (select coalesce(jsonb_agg(jsonb_build_object('channel', replace(c.line, 'Chambres-nuits vendues • ', ''), 'sold', c.value,
                   'revenue', (select r.value from public.budget_details r where r.establishment_id = v_est and r.year = p_year and r.version = 'budget'
                                 and r.month is null and r.line = replace(c.line, 'Chambres-nuits vendues', 'CA chambres'))) order by c.sort_order), '[]')
                   from public.budget_details c where c.establishment_id = v_est and c.year = p_year and c.version = 'budget'
                    and c.month is null and c.line like 'Chambres-nuits vendues • %')
  ) into res;
  return res;
end $$;
revoke execute on function public.rm_dashboard(int) from public, anon;
grant execute on function public.rm_dashboard(int) to authenticated;

create or replace function public.rm_target_alerts()
returns int language plpgsql security definer set search_path = public as $$
declare e record; t record; v_start date; v_lead int; v_otb numeric; v_need numeric; v_pct numeric; n int := 0;
begin
  for e in select id from public.establishments loop
    if not public.automation_enabled(e.id, 'objectifs_revenue') then continue; end if;
    for t in select * from public.revenue_targets where establishment_id = e.id and target_ht > 0
               and make_date(year, month, 1) between date_trunc('month', current_date)::date and current_date + 90 loop
      v_start := make_date(t.year, t.month, 1);
      v_lead := greatest(v_start - current_date, 0);
      v_pct := case when v_lead <= 30 then public.automation_param(e.id, 'objectifs_revenue', 'seuil_30j', 70)
                    when v_lead <= 60 then public.automation_param(e.id, 'objectifs_revenue', 'seuil_60j', 45)
                    else public.automation_param(e.id, 'objectifs_revenue', 'seuil_90j', 25) end;
      select coalesce(sum(n2.rate_ht), 0) into v_otb
        from public.reservation_room_nights n2 join public.reservation_rooms rr on rr.id = n2.reservation_room_id
        join public.reservations r on r.id = rr.reservation_id
       where r.establishment_id = e.id and r.status in ('option', 'confirmee', 'en_sejour', 'terminee')
         and n2.stay_date between v_start and (v_start + interval '1 month' - interval '1 day')::date;
      v_need := round(t.target_ht * v_pct / 100);
      if v_otb < v_need then
        if public.notify(e.id, 'direction', 'revenue_objectif', 'attention',
             format('%s %s : %s € HT réservés pour un budget hébergement de %s € HT', to_char(v_start, 'TMMonth'), t.year, round(v_otb), round(t.target_ht)),
             format('À cette date, il faudrait au moins %s %% de l''objectif (%s €). Revenue management › Calendrier tarifaire : repérez les dates « à stimuler ».', v_pct, v_need),
             null, null, format('rm_obj:%s-%s:%s', t.year, t.month, to_char(current_date, 'IYYY-IW'))) then n := n + 1; end if;
      end if;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function public.rm_target_alerts() from public, anon, authenticated;

