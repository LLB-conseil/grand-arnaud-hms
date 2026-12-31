-- Tarifs et disponibilités : écran unique (prix, ouvertures, restrictions) et suivi des prix à reporter sur chaque site.
-- Rien n'est envoyé automatiquement : le PMS retient le dernier état confirmé « fait sur le site » et montre les différences.

alter table public.reservation_channels add column if not exists rate_plan_id uuid references public.rate_plans(id) on delete set null;
comment on column public.reservation_channels.rate_plan_id is 'Tarif du PMS vendu sur ce canal (vide = prix non suivis)';

-- Dernier état confirmé sur le site, par nuit
create table if not exists public.channel_rate_status (
  channel_id   uuid not null references public.reservation_channels(id) on delete cascade,
  room_type_id uuid not null references public.room_types(id) on delete cascade,
  stay_date    date not null,
  price_ttc    numeric(10,2) not null,
  min_stay     int not null default 1,
  closed       boolean not null default false,
  closed_to_arrival   boolean not null default false,
  closed_to_departure boolean not null default false,
  confirmed_by uuid default auth.uid(),
  confirmed_at timestamptz not null default now(),
  primary key (channel_id, room_type_id, stay_date)
);
alter table public.channel_rate_status enable row level security;
drop policy if exists channel_rate_status_select on public.channel_rate_status;
create policy channel_rate_status_select on public.channel_rate_status for select to authenticated using ((select public.has_perm('revenue.read')));
revoke all on public.channel_rate_status from anon;
revoke insert, update, delete on public.channel_rate_status from authenticated;

-- Interne : prix voulu et prix confirmé, nuit par nuit, pour un canal
create or replace function public.channel_rate_nights(p_channel uuid, p_from date, p_to date)
returns table (room_type_id uuid, stay_date date, price numeric, min_stay int, closed boolean, cta boolean, ctd boolean, site_price numeric, todo boolean)
language sql stable security definer set search_path = public as $$
  select r.room_type_id, r.stay_date, r.price_ttc, coalesce(r.min_stay, 1), r.closed, r.closed_to_arrival, r.closed_to_departure, s.price_ttc,
         r.stay_date >= current_date and coalesce(n.reason, '') <> 'hors_vente' and coalesce(n.desired, 1) > 0
           and case when s.stay_date is null then true
                    when r.closed and s.closed then false   -- fermé des deux côtés : le prix n'a pas d'importance
                    else (r.price_ttc, coalesce(r.min_stay, 1), r.closed, r.closed_to_arrival, r.closed_to_departure)
                         is distinct from (s.price_ttc, s.min_stay, s.closed, s.closed_to_arrival, s.closed_to_departure) end
    from public.reservation_channels c
    join public.room_rates r on r.rate_plan_id = c.rate_plan_id and r.stay_date between p_from and p_to
    left join public.channel_rate_status s on s.channel_id = c.id and s.room_type_id = r.room_type_id and s.stay_date = r.stay_date
    left join public.channel_nights(c.id, p_from, p_to) n on n.stay_date = r.stay_date
   where c.id = p_channel
$$;
revoke execute on function public.channel_rate_nights(uuid, date, date) from public, anon, authenticated;

-- Écran « Tarifs et disponibilités » : suites libres et état de chaque site
create or replace function public.rate_board(p_room_type uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_nights jsonb; v_channels jsonb;
begin
  if not public.has_perm('revenue.read') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  if p_to < p_from or p_to > p_from + 92 then raise exception 'Période invalide (92 jours au plus)'; end if;
  select jsonb_agg(jsonb_build_object('stay_date', d::date, 'total', t.n,
           'free', t.n - (select count(distinct a.room_id) from public.room_allocations a join public.rooms ro on ro.id = a.room_id
                           where a.period @> d::date and ro.room_type_id = p_room_type and ro.active and ro.sellable)) order by d)
    into v_nights
    from generate_series(p_from, p_to, interval '1 day') d,
         (select count(*)::int n from public.rooms where room_type_id = p_room_type and active and sellable) t;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'rate_plan_id', c.rate_plan_id,
           'nights', (select coalesce(jsonb_agg(jsonb_build_object('stay_date', n.stay_date, 'units', n.desired, 'on_site', n.confirmed,
                        'off_sale', coalesce(n.reason, '') = 'hors_vente') order by n.stay_date), '[]') from public.channel_nights(c.id, p_from, p_to) n),
           -- à reporter : tout l'horizon de vente, pas seulement la période affichée
           'todo', (select coalesce(jsonb_agg(jsonb_build_object('stay_date', x.stay_date, 'price', x.price, 'min_stay', x.min_stay, 'closed', x.closed,
                        'cta', x.cta, 'ctd', x.ctd, 'site_price', x.site_price) order by x.stay_date), '[]')
                      from public.channel_rate_nights(c.id, current_date, current_date + 548) x where x.todo and x.room_type_id = p_room_type)
         ) order by c.name), '[]')
    into v_channels from public.reservation_channels c where c.active and c.units_for_sale is not null;
  return jsonb_build_object('nights', v_nights, 'channels', v_channels);
end $$;
revoke execute on function public.rate_board(uuid, date, date) from public, anon;
grant execute on function public.rate_board(uuid, date, date) to authenticated;

-- « C'est fait sur le site » pour les prix d'une période
create or replace function public.confirm_channel_rates(p_channel uuid, p_room_type uuid, p_from date, p_to date)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.has_perm('revenue.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  if p_to < p_from or p_to > p_from + 800 then raise exception 'Période invalide'; end if;
  insert into public.channel_rate_status (channel_id, room_type_id, stay_date, price_ttc, min_stay, closed, closed_to_arrival, closed_to_departure)
  select p_channel, x.room_type_id, x.stay_date, x.price, x.min_stay, x.closed, x.cta, x.ctd
    from public.channel_rate_nights(p_channel, p_from, p_to) x where x.todo and x.room_type_id = p_room_type
  on conflict (channel_id, room_type_id, stay_date) do update set price_ttc = excluded.price_ttc, min_stay = excluded.min_stay, closed = excluded.closed,
     closed_to_arrival = excluded.closed_to_arrival, closed_to_departure = excluded.closed_to_departure, confirmed_by = auth.uid(), confirmed_at = now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.confirm_channel_rates(uuid, uuid, date, date) from public, anon;
grant execute on function public.confirm_channel_rates(uuid, uuid, date, date) to authenticated;

-- Choix du tarif vendu sur un canal
create or replace function public.set_channel_rate_plan(p_channel uuid, p_plan uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('revenue.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  update public.reservation_channels c set rate_plan_id = p_plan
   where c.id = p_channel and (p_plan is null or exists (select 1 from public.rate_plans p where p.id = p_plan and p.establishment_id = c.establishment_id));
  if not found then raise exception 'Canal ou tarif introuvable'; end if;
end $$;
revoke execute on function public.set_channel_rate_plan(uuid, uuid) from public, anon;
grant execute on function public.set_channel_rate_plan(uuid, uuid) to authenticated;

-- La flèche d'envoi tient aussi compte des prix à reporter
create or replace function public.channel_board()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_actions jsonb; v_checks jsonb; v_pending int; v_rejected int; v_late int; v_close int; v_open int; v_stale int; v_price int;
begin
  if not public.has_perm('reservations.read') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;

  with nights as (
    select c.id as channel_id, c.name as channel_name, n.stay_date, n.desired, n.confirmed,
           case when n.desired < n.confirmed then 'fermer'
                when n.desired > n.confirmed and n.reason = 'occupation' then 'rouvrir' end as action
      from public.reservation_channels c
      cross join lateral public.channel_nights(c.id, current_date, current_date + 548) n
     where c.active and c.units_for_sale is not null),
  runs as (
    select *, stay_date - (row_number() over (partition by channel_id, action, desired order by stay_date))::int as grp
      from nights where action is not null),
  ranges as (
    select channel_id, channel_name, action, desired, min(stay_date) as from_date, max(stay_date) as to_date, count(*)::int as nights
      from runs group by channel_id, channel_name, action, desired, grp)
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('why', (
           select string_agg(distinct coalesce(g.name, nullif(trim(concat_ws(' ', gu.first_name, gu.last_name)), ''), a.reason, 'Hors service'), ', ')
             from public.room_allocations a
             left join public.reservation_rooms rr on rr.id = a.reservation_room_id
             left join public.reservations re on re.id = rr.reservation_id
             left join public.groups g on g.id = re.group_id
             left join public.guests gu on gu.id = re.guest_id
            where a.period && daterange(r.from_date, r.to_date, '[]'))) order by r.action, r.from_date, r.channel_name), '[]'),
         count(*) filter (where r.action = 'fermer'), count(*) filter (where r.action = 'rouvrir')
    into v_actions, v_close, v_open from ranges r;

  select count(*) filter (where status = 'a_integrer'), count(*) filter (where status = 'rejete'),
         count(*) filter (where status = 'a_integrer' and (created_at < now() - interval '24 hours' or arrival_date <= current_date + 2))
    into v_pending, v_rejected, v_late from public.channel_messages;

  select coalesce(jsonb_agg(jsonb_build_object('channel_id', c.id, 'channel_name', c.name, 'units_for_sale', c.units_for_sale,
           'whole_property', c.whole_property, 'last_check', k.at, 'stale', k.at is null or k.at < now() - interval '7 days') order by c.name), '[]'),
         count(*) filter (where k.at is null or k.at < now() - interval '7 days')
    into v_checks, v_stale
    from public.reservation_channels c
    left join lateral (select max(checked_at) as at from public.channel_checks where channel_id = c.id) k on true
   where c.active and c.units_for_sale is not null;

  select count(*) into v_price
    from public.reservation_channels c cross join lateral public.channel_rate_nights(c.id, current_date, current_date + 548) x
   where c.active and c.units_for_sale is not null and c.rate_plan_id is not null and x.todo;

  return jsonb_build_object(
    'reception', jsonb_build_object('color', case when v_rejected > 0 or v_late > 0 then 'rouge' when v_pending > 0 or v_stale > 0 then 'orange' else 'vert' end,
                                    'pending', v_pending, 'rejected', v_rejected, 'late', v_late, 'stale', v_stale),
    'envoi', jsonb_build_object('color', case when v_close > 0 then 'rouge' when v_open > 0 or v_price > 0 then 'orange' else 'vert' end, 'to_close', v_close, 'to_open', v_open, 'to_price', v_price),
    'actions', v_actions, 'checks', v_checks);
end $$;
