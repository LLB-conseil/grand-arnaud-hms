-- Migration 0013 : enregistrement atomique d'une réservation + duplication + temps réel
-- SECURITY INVOKER : la RLS de l'utilisateur s'applique à chaque écriture.
set search_path = public, extensions;

create or replace function public.save_reservation(p jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_guest uuid := nullif(p->>'guest_id', '')::uuid;
  v_est uuid := (p->>'establishment_id')::uuid;
  v_rr uuid;
  v_status public.reservation_status := coalesce(nullif(p->>'status', ''), 'demande')::public.reservation_status;
begin
  if v_guest is null then
    if coalesce(p->'guest'->>'last_name', '') = '' then raise exception 'Le nom du client est obligatoire'; end if;
    insert into public.guests (establishment_id, first_name, last_name, email, phone, address_line, postal_code, city, country)
    values (v_est, nullif(p->'guest'->>'first_name', ''), p->'guest'->>'last_name', nullif(p->'guest'->>'email', ''),
            nullif(p->'guest'->>'phone', ''), nullif(p->'guest'->>'address_line', ''), nullif(p->'guest'->>'postal_code', ''),
            nullif(p->'guest'->>'city', ''), nullif(p->'guest'->>'country', ''))
    returning id into v_guest;
  end if;

  if v_id is null then
    insert into public.reservations (establishment_id, guest_id, channel_id, status, arrival_date, departure_date, adults, children,
           rate_plan_id, stay_purpose, special_requests, booking_conditions, cancellation_policy, deposit_required, option_expires_at,
           external_ref, eta, etd)
    values (v_est, v_guest, (p->>'channel_id')::uuid, 'demande', (p->>'arrival_date')::date, (p->>'departure_date')::date,
            coalesce((p->>'adults')::int, 1), coalesce((p->>'children')::int, 0), nullif(p->>'rate_plan_id', '')::uuid,
            nullif(p->>'stay_purpose', ''), nullif(p->>'special_requests', ''), nullif(p->>'booking_conditions', ''),
            nullif(p->>'cancellation_policy', ''), coalesce((p->>'deposit_required')::numeric, 0),
            nullif(p->>'option_expires_at', '')::timestamptz, nullif(p->>'external_ref', ''),
            nullif(p->>'eta', '')::time, nullif(p->>'etd', '')::time)
    returning id into v_id;
    insert into public.reservation_rooms (reservation_id, room_type_id, room_id, arrival_date, departure_date, adults, children,
           nightly_rate_ttc, occupant_name)
    values (v_id, (p->>'room_type_id')::uuid, nullif(p->>'room_id', '')::uuid, (p->>'arrival_date')::date, (p->>'departure_date')::date,
            coalesce((p->>'adults')::int, 1), coalesce((p->>'children')::int, 0), coalesce((p->>'nightly_rate_ttc')::numeric, 0),
            nullif(p->>'occupant_name', ''));
  else
    select id into v_rr from public.reservation_rooms where reservation_id = v_id order by created_at limit 1;
    if v_rr is null then
      insert into public.reservation_rooms (reservation_id, room_type_id, room_id, arrival_date, departure_date, nightly_rate_ttc)
      values (v_id, (p->>'room_type_id')::uuid, nullif(p->>'room_id', '')::uuid, (p->>'arrival_date')::date,
              (p->>'departure_date')::date, coalesce((p->>'nightly_rate_ttc')::numeric, 0));
    else
      update public.reservation_rooms set
        room_type_id = (p->>'room_type_id')::uuid, room_id = nullif(p->>'room_id', '')::uuid,
        arrival_date = (p->>'arrival_date')::date, departure_date = (p->>'departure_date')::date,
        adults = coalesce((p->>'adults')::int, 1), children = coalesce((p->>'children')::int, 0),
        nightly_rate_ttc = coalesce((p->>'nightly_rate_ttc')::numeric, 0)
      where id = v_rr;
    end if;
    update public.reservations set
      guest_id = v_guest, channel_id = (p->>'channel_id')::uuid,
      arrival_date = (p->>'arrival_date')::date, departure_date = (p->>'departure_date')::date,
      adults = coalesce((p->>'adults')::int, 1), children = coalesce((p->>'children')::int, 0),
      rate_plan_id = nullif(p->>'rate_plan_id', '')::uuid, stay_purpose = nullif(p->>'stay_purpose', ''),
      special_requests = nullif(p->>'special_requests', ''), booking_conditions = nullif(p->>'booking_conditions', ''),
      cancellation_policy = nullif(p->>'cancellation_policy', ''),
      deposit_required = coalesce((p->>'deposit_required')::numeric, 0),
      option_expires_at = nullif(p->>'option_expires_at', '')::timestamptz, external_ref = nullif(p->>'external_ref', ''),
      eta = nullif(p->>'eta', '')::time, etd = nullif(p->>'etd', '')::time
    where id = v_id;
  end if;

  -- le statut en dernier : la chambre n'est bloquée qu'une fois les dates et la chambre définitives
  update public.reservations set status = v_status where id = v_id and status is distinct from v_status;
  return v_id;
end $$;

-- Duplication : nouvelle « demande » pour le même client (ne bloque aucune chambre tant qu'elle n'est pas confirmée)
create or replace function public.duplicate_reservation(p_id uuid, p_arrival date default null, p_departure date default null)
returns uuid language plpgsql security invoker set search_path = public as $$
declare r record; rr record; v_new uuid; v_arr date; v_dep date;
begin
  select * into r from public.reservations where id = p_id;
  if not found then raise exception 'Réservation introuvable'; end if;
  v_arr := coalesce(p_arrival, r.arrival_date); v_dep := coalesce(p_departure, v_arr + r.nights);
  insert into public.reservations (establishment_id, guest_id, channel_id, status, arrival_date, departure_date, adults, children,
         rate_plan_id, stay_purpose, special_requests, cancellation_policy, deposit_required, duplicated_from)
  values (r.establishment_id, r.guest_id, r.channel_id, 'demande', v_arr, v_dep, r.adults, r.children,
          r.rate_plan_id, r.stay_purpose, r.special_requests, r.cancellation_policy, r.deposit_required, r.id)
  returning id into v_new;
  for rr in select * from public.reservation_rooms where reservation_id = p_id loop
    insert into public.reservation_rooms (reservation_id, room_type_id, room_id, arrival_date, departure_date, adults, children, nightly_rate_ttc)
    values (v_new, rr.room_type_id, rr.room_id, v_arr, v_dep, rr.adults, rr.children, rr.nightly_rate_ttc);
  end loop;
  return v_new;
end $$;

revoke execute on function public.save_reservation(jsonb) from public, anon;
revoke execute on function public.duplicate_reservation(uuid, date, date) from public, anon;
grant execute on function public.save_reservation(jsonb) to authenticated;
grant execute on function public.duplicate_reservation(uuid, date, date) to authenticated;

-- Temps réel (Supabase Realtime respecte la RLS de chaque abonné)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.room_status, public.housekeeping_tasks, public.room_allocations,
      public.reservations, public.maintenance_tickets, public.notifications;
  end if;
end $$;
