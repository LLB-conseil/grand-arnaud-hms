-- Canaux de vente (Booking.com, Airbnb…) tenus à la main, avec deux voyants inspirés de FOLS :
--   réception (flèche gauche) = réservations reçues d'un site et pas encore intégrées dans le PMS
--   envoi     (flèche droite) = nuits occupées dans le PMS et encore ouvertes à la vente sur un site
-- Aucune liaison automatique avec les sites : la base calcule ce qu'il reste à faire et garde la trace de ce qui est fait.

-- Ce que chaque site vend : nombre de suites proposées, ou le château entier (fermé dès qu'une suite est prise)
alter table public.reservation_channels
  add column if not exists units_for_sale int check (units_for_sale > 0),
  add column if not exists whole_property boolean not null default false;
comment on column public.reservation_channels.units_for_sale is 'Nombre de suites proposées sur le site (vide : canal non suivi dans l''écran Canaux de vente)';

-- Réservations reçues d'un site, en attente d'intégration (une ligne par suite)
create table if not exists public.channel_messages (
  id                  uuid primary key default gen_random_uuid(),
  establishment_id    uuid not null references public.establishments(id),
  channel_id          uuid not null references public.reservation_channels(id),
  external_ref        text,
  first_name          text,
  last_name           text not null check (length(trim(last_name)) > 0),
  email               text,
  phone               text,
  arrival_date        date not null,
  departure_date      date not null,
  adults              int not null default 2 check (adults >= 1),
  children            int not null default 0 check (children >= 0),
  total_ttc           numeric(12,2) not null default 0 check (total_ttc >= 0),
  payment_mode        text not null default 'plateforme' check (payment_mode in ('plateforme', 'etablissement')),
  payment_terms       text,
  cancellation_policy text,
  notes               text,
  status              text not null default 'a_integrer' check (status in ('a_integrer', 'integre', 'rejete', 'ignore')),
  error_message       text,
  reservation_id      uuid references public.reservations(id) on delete set null,
  created_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  processed_at        timestamptz,
  check (departure_date > arrival_date)
);
create unique index if not exists channel_messages_ref_uidx on public.channel_messages (channel_id, external_ref)
  where external_ref is not null and status <> 'ignore';
create index if not exists channel_messages_status_idx on public.channel_messages (status, created_at desc);
create index if not exists channel_messages_reservation_idx on public.channel_messages (reservation_id);
create index if not exists channel_messages_establishment_idx on public.channel_messages (establishment_id);

-- Ce que l'équipe a réglé sur le site pour une nuit donnée (absence de ligne : nuit ouverte normalement)
create table if not exists public.channel_night_status (
  channel_id   uuid not null references public.reservation_channels(id) on delete cascade,
  stay_date    date not null,
  units_open   int not null check (units_open >= 0),
  reason       text not null check (reason in ('occupation', 'hors_vente')),
  confirmed_by uuid default auth.uid(),
  confirmed_at timestamptz not null default now(),
  primary key (channel_id, stay_date)
);

-- Contrôle périodique : quelqu'un a comparé le site et le PMS
create table if not exists public.channel_checks (
  id         bigint generated always as identity primary key,
  channel_id uuid not null references public.reservation_channels(id) on delete cascade,
  checked_by uuid default auth.uid(),
  checked_at timestamptz not null default now()
);
create index if not exists channel_checks_channel_idx on public.channel_checks (channel_id, checked_at desc);

alter table public.channel_messages enable row level security;
alter table public.channel_night_status enable row level security;
alter table public.channel_checks enable row level security;

drop policy if exists channel_messages_select on public.channel_messages;
create policy channel_messages_select on public.channel_messages for select to authenticated using ((select public.has_perm('reservations.read')));
drop policy if exists channel_messages_insert on public.channel_messages;
create policy channel_messages_insert on public.channel_messages for insert to authenticated with check ((select public.has_perm('reservations.write')));
drop policy if exists channel_messages_update on public.channel_messages;
create policy channel_messages_update on public.channel_messages for update to authenticated
  using ((select public.has_perm('reservations.write'))) with check ((select public.has_perm('reservations.write')));
drop policy if exists channel_night_status_select on public.channel_night_status;
create policy channel_night_status_select on public.channel_night_status for select to authenticated using ((select public.has_perm('reservations.read')));
drop policy if exists channel_checks_select on public.channel_checks;
create policy channel_checks_select on public.channel_checks for select to authenticated using ((select public.has_perm('reservations.read')));
revoke all on public.channel_messages, public.channel_night_status, public.channel_checks from anon;
revoke insert, update, delete on public.channel_night_status, public.channel_checks from authenticated;
revoke delete on public.channel_messages from authenticated;
grant select, insert, update on public.channel_messages to authenticated;
grant select on public.channel_night_status, public.channel_checks to authenticated;

drop trigger if exists trg_channel_messages_audit on public.channel_messages;
create trigger trg_channel_messages_audit after insert or update or delete on public.channel_messages for each row execute function public.audit_row();

-- Nuit par nuit : ce qui devrait rester en vente sur le site, et ce qui y est réglé
create or replace function public.channel_nights(p_channel uuid, p_from date, p_to date)
returns table (stay_date date, base_units int, desired int, confirmed int, reason text)
language sql stable security definer set search_path = public as $$
  with c as (select * from public.reservation_channels where id = p_channel and units_for_sale is not null),
  tot as (select count(*)::int n from public.rooms r join c on c.establishment_id = r.establishment_id where r.active and r.sellable),
  n as (
    select d::date as stay_date,
           count(a.id)::int as taken,
           count(a.id) filter (where re.channel_id = p_channel)::int as own
      from generate_series(p_from, p_to, interval '1 day') d
      left join public.room_allocations a on a.period @> d::date
           and a.room_id in (select r.id from public.rooms r join c on c.establishment_id = r.establishment_id where r.active and r.sellable)
      left join public.reservation_rooms rr on rr.id = a.reservation_room_id
      left join public.reservations re on re.id = rr.reservation_id
     group by d),
  x as (
    select n.stay_date,
           -- les ventes faites sur le site y réduisent déjà le stock toutes seules
           case when c.whole_property then case when n.own > 0 then 0 else c.units_for_sale end
                else greatest(c.units_for_sale - n.own, 0) end as base_units,
           case when c.whole_property then case when n.taken > 0 then 0 else c.units_for_sale end
                else greatest(least(c.units_for_sale - n.own, tot.n - n.taken), 0) end as desired
      from n cross join c cross join tot)
  select x.stay_date, x.base_units, x.desired, least(coalesce(s.units_open, x.base_units), x.base_units), s.reason
    from x left join public.channel_night_status s on s.channel_id = p_channel and s.stay_date = x.stay_date
$$;
revoke execute on function public.channel_nights(uuid, date, date) from public, anon, authenticated;

-- Tableau des canaux : voyants, dates à fermer ou à rouvrir, derniers contrôles
create or replace function public.channel_board()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_actions jsonb; v_checks jsonb; v_pending int; v_rejected int; v_late int; v_close int; v_open int; v_stale int;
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

  return jsonb_build_object(
    'reception', jsonb_build_object('color', case when v_rejected > 0 or v_late > 0 then 'rouge' when v_pending > 0 or v_stale > 0 then 'orange' else 'vert' end,
                                    'pending', v_pending, 'rejected', v_rejected, 'late', v_late, 'stale', v_stale),
    'envoi', jsonb_build_object('color', case when v_close > 0 then 'rouge' when v_open > 0 then 'orange' else 'vert' end, 'to_close', v_close, 'to_open', v_open),
    'actions', v_actions, 'checks', v_checks);
end $$;
revoke execute on function public.channel_board() from public, anon;
grant execute on function public.channel_board() to authenticated;

-- « C'est fait sur le site » : enregistre l'état voulu pour les nuits indiquées
create or replace function public.confirm_channel_nights(p_channel uuid, p_from date, p_to date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('reservations.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  if p_to < p_from or p_to > p_from + 800 then raise exception 'Période invalide'; end if;
  delete from public.channel_night_status s using public.channel_nights(p_channel, p_from, p_to) n
   where s.channel_id = p_channel and s.stay_date = n.stay_date and s.reason = 'occupation' and n.desired >= n.base_units;
  insert into public.channel_night_status (channel_id, stay_date, units_open, reason)
  select p_channel, n.stay_date, n.desired, 'occupation' from public.channel_nights(p_channel, p_from, p_to) n
   where n.desired < n.base_units and coalesce(n.reason, '') <> 'hors_vente'
  on conflict (channel_id, stay_date) do update set units_open = excluded.units_open, reason = excluded.reason,
     confirmed_by = auth.uid(), confirmed_at = now();
end $$;
revoke execute on function public.confirm_channel_nights(uuid, date, date) from public, anon;
grant execute on function public.confirm_channel_nights(uuid, date, date) to authenticated;

-- Période volontairement fermée (ou rouverte) à la vente sur un site, par exemple hors saison
create or replace function public.set_channel_off_sale(p_channel uuid, p_from date, p_to date, p_off boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('reservations.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  if p_to < p_from or p_to > p_from + 800 then raise exception 'Période invalide : la date de fin doit suivre la date de début'; end if;
  if p_off then
    insert into public.channel_night_status (channel_id, stay_date, units_open, reason)
    select p_channel, d::date, 0, 'hors_vente' from generate_series(p_from, p_to, interval '1 day') d
    on conflict (channel_id, stay_date) do update set units_open = 0, reason = 'hors_vente', confirmed_by = auth.uid(), confirmed_at = now();
  else
    delete from public.channel_night_status where channel_id = p_channel and stay_date between p_from and p_to and reason = 'hors_vente';
  end if;
end $$;
revoke execute on function public.set_channel_off_sale(uuid, date, date, boolean) from public, anon;
grant execute on function public.set_channel_off_sale(uuid, date, date, boolean) to authenticated;

create or replace function public.record_channel_check(p_channel uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('reservations.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  insert into public.channel_checks (channel_id) values (p_channel);
end $$;
revoke execute on function public.record_channel_check(uuid) from public, anon;
grant execute on function public.record_channel_check(uuid) to authenticated;

-- « Intégrer » : crée la réservation ; en cas de refus, le motif reste affiché sur le message
create or replace function public.integrate_channel_message(p_message uuid, p_room uuid)
returns jsonb language plpgsql set search_path = public as $$
declare m public.channel_messages; ro public.rooms; v_res uuid; v_nights int; v_err text;
begin
  if not public.has_perm('reservations.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  select * into m from public.channel_messages where id = p_message for update;
  if not found then raise exception 'Message introuvable'; end if;
  if m.status not in ('a_integrer', 'rejete') then raise exception 'Cette réservation a déjà été traitée'; end if;
  select * into ro from public.rooms where id = p_room and active;
  if not found then raise exception 'Choisissez une suite'; end if;
  v_nights := m.departure_date - m.arrival_date;
  begin
    v_res := public.save_reservation(jsonb_build_object(
      'establishment_id', m.establishment_id, 'channel_id', m.channel_id, 'status', 'confirmee',
      'arrival_date', m.arrival_date, 'departure_date', m.departure_date, 'adults', m.adults, 'children', m.children,
      'room_type_id', ro.room_type_id, 'room_id', ro.id, 'nightly_rate_ttc', round(m.total_ttc / v_nights, 2),
      'stay_purpose', 'loisir', 'external_ref', m.external_ref, 'special_requests', m.notes, 'cancellation_policy', m.cancellation_policy,
      'booking_conditions', concat_ws(' ', case m.payment_mode when 'plateforme' then 'Paiement encaissé par la plateforme.' else 'Paiement à encaisser par l''établissement.' end, m.payment_terms),
      'guest', jsonb_build_object('first_name', m.first_name, 'last_name', m.last_name, 'email', m.email, 'phone', m.phone)));
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is not null then
    update public.channel_messages set status = 'rejete', error_message = v_err, processed_at = now() where id = m.id;
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;
  update public.channel_messages set status = 'integre', error_message = null, reservation_id = v_res, processed_at = now() where id = m.id;
  return jsonb_build_object('ok', true, 'reservation_id', v_res);
end $$;
revoke execute on function public.integrate_channel_message(uuid, uuid) from public, anon;
grant execute on function public.integrate_channel_message(uuid, uuid) to authenticated;

-- Voyants mis à jour en direct sur tous les postes
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.channel_messages, public.channel_night_status, public.channel_checks;
  end if;
exception when duplicate_object then null; end $$;
