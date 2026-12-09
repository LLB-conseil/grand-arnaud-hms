-- 2800 – Clôture journalière (« night audit »)
-- La réception clôt la journée : contrôles, rapport du jour figé, comptage de caisse, puis les
-- encaissements du jour ne peuvent plus être modifiés (une correction se fait le jour suivant).
-- Si personne ne l'a fait, la journée est clôturée automatiquement la nuit, avec les anomalies relevées.

create table if not exists public.day_closures (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  business_date    date not null,
  status           text not null default 'cloturee' check (status in ('cloturee', 'rouverte')),
  automatic        boolean not null default false,
  report           jsonb not null,
  checks           jsonb not null default '[]',
  cash_float       numeric(12,2),
  cash_expected    numeric(12,2) not null default 0,
  cash_counted     numeric(12,2),
  cash_gap         numeric(12,2),
  card_expected    numeric(12,2) not null default 0,
  card_terminal    numeric(12,2),
  card_gap         numeric(12,2),
  notes            text,
  closed_by        uuid references auth.users(id),
  closed_at        timestamptz not null default now(),
  reopened_by      uuid references auth.users(id),
  reopened_at      timestamptz,
  reopen_reason    text
);
create unique index if not exists day_closures_one_per_day on public.day_closures (establishment_id, business_date) where status = 'cloturee';
create index if not exists day_closures_date_idx on public.day_closures (establishment_id, business_date desc);
alter table public.day_closures enable row level security;
drop policy if exists day_closures_select on public.day_closures;
create policy day_closures_select on public.day_closures for select to authenticated
  using ((select public.has_perm('billing.read')) or (select public.has_perm('reports.read')));
grant select on public.day_closures to authenticated;   -- écriture uniquement par les fonctions ci-dessous
drop trigger if exists trg_day_closures_audit on public.day_closures;
create trigger trg_day_closures_audit after insert or update or delete on public.day_closures for each row execute function public.audit_row();

insert into public.automation_settings (establishment_id, code, label, enabled, params)
select id, 'cloture_auto', 'Clôture automatique de la veille si elle n''a pas été faite', true, '{}'::jsonb from public.establishments
on conflict (establishment_id, code) do nothing;

create or replace function public.day_is_closed(p_est uuid, p_date date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.day_closures where establishment_id = p_est and business_date = p_date and status = 'cloturee')
$$;
grant execute on function public.day_is_closed(uuid, date) to authenticated;

-- Contrôles avant clôture
create or replace function public.day_close_checks(p_date date, p_est uuid default null)
returns table (code text, severity text, label text, reservation_id uuid, detail text)
language plpgsql stable security definer set search_path = public as $$
declare v_est uuid := coalesce(p_est, (select pr.default_establishment_id from public.profiles pr where pr.id = auth.uid()),
                               (select e.id from public.establishments e order by e.created_at limit 1));
begin
  if auth.uid() is not null and not (public.has_perm('billing.read') or public.has_perm('reservations.read')) then raise exception 'Droit insuffisant'; end if;
  return query
  select 'arrivee'::text, 'bloquant'::text, 'Arrivée non enregistrée : check-in ou « non présenté » à faire', r.id,
         concat_ws(' · ', r.number, concat_ws(' ', g.first_name, g.last_name), 'arrivée le ' || to_char(r.arrival_date, 'DD/MM'))
    from public.reservations r left join public.guests g on g.id = r.guest_id
   where r.establishment_id = v_est and r.status in ('option', 'confirmee') and r.arrival_date <= p_date
  union all
  select 'depart', 'bloquant', 'Départ non enregistré : check-out à faire', r.id,
         concat_ws(' · ', r.number, concat_ws(' ', g.first_name, g.last_name), 'départ prévu le ' || to_char(r.departure_date, 'DD/MM'))
    from public.reservations r left join public.guests g on g.id = r.guest_id
   where r.establishment_id = v_est and r.status = 'en_sejour' and r.departure_date <= p_date
  union all
  select 'solde', 'attention', 'Client parti avec un solde à payer', r.id,
         concat_ws(' · ', r.number, concat_ws(' ', g.first_name, g.last_name), 'reste ' || replace(to_char(b.balance, 'FM999999990.00'), '.', ',') || ' €')
    from public.reservations r join public.v_reservation_balance b on b.reservation_id = r.id left join public.guests g on g.id = r.guest_id
   where r.establishment_id = v_est and r.status = 'terminee' and r.departure_date between p_date - 30 and p_date and b.balance > 0.01
  union all
  select 'facture', 'attention', 'Séjour terminé sans facture', r.id,
         concat_ws(' · ', r.number, concat_ws(' ', g.first_name, g.last_name), 'parti le ' || to_char(r.departure_date, 'DD/MM'))
    from public.reservations r left join public.guests g on g.id = r.guest_id
   where r.establishment_id = v_est and r.status = 'terminee' and r.departure_date between p_date - 30 and p_date
     and not exists (select 1 from public.invoices i where i.reservation_id = r.id and i.kind = 'facture')
  union all
  select 'brouillon', 'attention', 'Facture de séjour restée en brouillon', i.reservation_id,
         concat_ws(' · ', r.number, 'total ' || replace(to_char(i.total_ttc, 'FM999999990.00'), '.', ',') || ' €')
    from public.invoices i join public.reservations r on r.id = i.reservation_id
   where i.establishment_id = v_est and i.status = 'brouillon' and i.kind = 'facture' and r.departure_date <= p_date
  union all
  select 'option', 'attention', 'Option expirée à confirmer ou à annuler', r.id,
         concat_ws(' · ', r.number, concat_ws(' ', g.first_name, g.last_name), 'option jusqu''au ' || to_char(r.option_expires_at, 'DD/MM'))
    from public.reservations r left join public.guests g on g.id = r.guest_id
   where r.establishment_id = v_est and r.status = 'option' and r.option_expires_at < (p_date + 1)::timestamptz and r.arrival_date > p_date;
end $$;
revoke execute on function public.day_close_checks(date, uuid) from public, anon;
grant execute on function public.day_close_checks(date, uuid) to authenticated;

-- Rapport du jour
create or replace function public.day_close_report(p_date date, p_est uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_est uuid := coalesce(p_est, (select pr.default_establishment_id from public.profiles pr where pr.id = auth.uid()),
                               (select e.id from public.establishments e order by e.created_at limit 1));
        v_avail int; res jsonb;
begin
  if auth.uid() is not null and not (public.has_perm('billing.read') or public.has_perm('reports.read')) then raise exception 'Droit insuffisant'; end if;
  select coalesce(sum(rooms_available), 0) into v_avail from public.v_kpi_daily where establishment_id = v_est and stay_date = p_date;
  with n as (
    select n.rate_ht, n.rate_ttc, r.id as res_id, r.adults, r.children, r.number, rr.room_id,
           concat_ws(' ', g.first_name, g.last_name) as guest, coalesce(ro.name, ro.number) as room, r.departure_date
      from public.reservation_room_nights n
      join public.reservation_rooms rr on rr.id = n.reservation_room_id
      join public.reservations r on r.id = rr.reservation_id
      left join public.guests g on g.id = r.guest_id
      left join public.rooms ro on ro.id = rr.room_id
     where r.establishment_id = v_est and n.stay_date = p_date and r.status in ('confirmee', 'en_sejour', 'terminee', 'option'))
  select jsonb_build_object(
    'date', p_date,
    'rooms_available', v_avail,
    'rooms_occupied', (select count(*) from n),
    'guests', (select coalesce(sum(adults + children), 0) from (select distinct res_id, adults, children from n) z),
    'occupancy', case when v_avail > 0 then round((select count(*) from n)::numeric / v_avail, 4) end,
    'adr_ttc', (select round(avg(rate_ttc), 2) from n),
    'revpar_ttc', case when v_avail > 0 then round((select coalesce(sum(rate_ttc), 0) from n) / v_avail, 2) end,
    'revenue', jsonb_build_object(
       'hebergement_ht', (select coalesce(sum(rate_ht), 0) from n),
       'hebergement_ttc', (select coalesce(sum(rate_ttc), 0) from n),
       'extras', (select coalesce(jsonb_agg(jsonb_build_object('nature', nature, 'ttc', ttc)), '[]') from (
                   select c.nature, round(sum(c.quantity * c.unit_price_ttc), 2) ttc from public.reservation_charges c join public.reservations r on r.id = c.reservation_id
                    where r.establishment_id = v_est and c.charge_date = p_date group by 1) x)),
    'invoices', (select jsonb_build_object('count', count(*), 'total_ttc', coalesce(sum(total_ttc), 0),
                   'list', coalesce(jsonb_agg(jsonb_build_object('number', number, 'kind', kind, 'total_ttc', total_ttc) order by number), '[]'))
                   from public.invoices where establishment_id = v_est and status = 'emise' and issue_date = p_date),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('method', m.name, 'code', m.code, 'count', x.cnt, 'amount', x.amount) order by m.name), '[]')
                   from (select method_id, count(*) cnt, sum(amount) amount from public.payments where establishment_id = v_est and received_on = p_date group by 1) x
                   join public.payment_methods m on m.id = x.method_id),
    'payments_total', (select coalesce(sum(amount), 0) from public.payments where establishment_id = v_est and received_on = p_date),
    'arrivals', (select coalesce(jsonb_agg(jsonb_build_object('number', r.number, 'guest', concat_ws(' ', g.first_name, g.last_name), 'status', r.status,
                   'nights', r.departure_date - r.arrival_date, 'room', (select string_agg(coalesce(ro.name, ro.number), ', ') from public.reservation_rooms rr join public.rooms ro on ro.id = rr.room_id where rr.reservation_id = r.id))
                   order by r.number), '[]')
                   from public.reservations r left join public.guests g on g.id = r.guest_id
                  where r.establishment_id = v_est and r.arrival_date = p_date and r.status in ('option', 'confirmee', 'en_sejour', 'terminee')),
    'departures', (select coalesce(jsonb_agg(jsonb_build_object('number', r.number, 'guest', concat_ws(' ', g.first_name, g.last_name), 'status', r.status,
                   'balance', (select b.balance from public.v_reservation_balance b where b.reservation_id = r.id)) order by r.number), '[]')
                   from public.reservations r left join public.guests g on g.id = r.guest_id
                  where r.establishment_id = v_est and r.departure_date = p_date and r.status in ('confirmee', 'en_sejour', 'terminee')),
    'in_house', (select coalesce(jsonb_agg(jsonb_build_object('room', room, 'guest', guest, 'persons', adults + children, 'until', departure_date) order by room), '[]')
                   from (select distinct on (res_id, room_id) room, guest, adults, children, departure_date, res_id, room_id from n) z),
    'cancellations', (select coalesce(jsonb_agg(jsonb_build_object('number', r.number, 'guest', concat_ws(' ', g.first_name, g.last_name), 'arrival', r.arrival_date, 'reason', r.cancel_reason)), '[]')
                   from public.reservations r left join public.guests g on g.id = r.guest_id
                  where r.establishment_id = v_est and r.status = 'annulee' and r.cancelled_at::date = p_date),
    'no_shows', (select coalesce(jsonb_agg(jsonb_build_object('number', r.number, 'guest', concat_ws(' ', g.first_name, g.last_name))), '[]')
                   from public.reservations r left join public.guests g on g.id = r.guest_id
                  where r.establishment_id = v_est and r.status = 'no_show' and r.arrival_date = p_date)
  ) into res;
  return res;
end $$;
revoke execute on function public.day_close_report(date, uuid) from public, anon;
grant execute on function public.day_close_report(date, uuid) to authenticated;

-- Clôturer
create or replace function public.close_day(p_date date, p_cash_counted numeric default null, p_cash_float numeric default null,
                                            p_card_terminal numeric default null, p_notes text default null, p_force boolean default false,
                                            p_est uuid default null, p_automatic boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_est uuid := coalesce(p_est, (select pr.default_establishment_id from public.profiles pr where pr.id = auth.uid()),
                               (select e.id from public.establishments e order by e.created_at limit 1));
        v_checks jsonb; v_block int; v_cash numeric; v_card numeric; v_id uuid;
begin
  if not p_automatic and not public.has_perm('billing.write') then raise exception 'Droit insuffisant'; end if;
  if p_date > current_date then raise exception 'On ne peut pas clôturer une journée à venir'; end if;
  if public.day_is_closed(v_est, p_date) then raise exception 'La journée du % est déjà clôturée', to_char(p_date, 'DD/MM/YYYY') using hint = 'DEJA_CLOTUREE'; end if;
  select coalesce(jsonb_agg(to_jsonb(c)), '[]'), count(*) filter (where c.severity = 'bloquant') into v_checks, v_block from public.day_close_checks(p_date, v_est) c;
  if v_block > 0 and not p_force and not p_automatic then
    raise exception '% point(s) bloquant(s) à régler avant de clôturer (arrivées ou départs non enregistrés)', v_block using hint = 'CLOTURE_BLOQUEE';
  end if;
  if v_block > 0 and p_force and not (public.has_role('admin') or public.has_role('direction')) then
    raise exception 'Seule la direction peut clôturer malgré des points bloquants' using hint = 'CLOTURE_BLOQUEE';
  end if;
  select coalesce(sum(p.amount) filter (where m.code = 'especes'), 0), coalesce(sum(p.amount) filter (where m.code = 'carte'), 0)
    into v_cash, v_card
    from public.payments p join public.payment_methods m on m.id = p.method_id
   where p.establishment_id = v_est and p.received_on = p_date;
  insert into public.day_closures (establishment_id, business_date, automatic, report, checks, cash_float, cash_expected, cash_counted, cash_gap,
                                   card_expected, card_terminal, card_gap, notes, closed_by)
  values (v_est, p_date, p_automatic, public.day_close_report(p_date, v_est), v_checks, p_cash_float, v_cash, p_cash_counted,
          case when p_cash_counted is not null then p_cash_counted - coalesce(p_cash_float, 0) - v_cash end,
          v_card, p_card_terminal, case when p_card_terminal is not null then p_card_terminal - v_card end,
          nullif(trim(coalesce(p_notes, '')), ''), auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.close_day(date, numeric, numeric, numeric, text, boolean, uuid, boolean) from public, anon;
grant execute on function public.close_day(date, numeric, numeric, numeric, text, boolean, uuid, boolean) to authenticated;

-- Rouvrir (direction, avec motif tracé)
create or replace function public.reopen_day(p_date date, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_est uuid := coalesce((select pr.default_establishment_id from public.profiles pr where pr.id = auth.uid()),
                               (select e.id from public.establishments e order by e.created_at limit 1));
begin
  if not (public.has_role('admin') or public.has_role('direction')) then raise exception 'Seule la direction peut rouvrir une journée'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Indiquez le motif de réouverture'; end if;
  update public.day_closures set status = 'rouverte', reopened_by = auth.uid(), reopened_at = now(), reopen_reason = trim(p_reason)
   where establishment_id = v_est and business_date = p_date and status = 'cloturee';
  if not found then raise exception 'Cette journée n''est pas clôturée'; end if;
end $$;
revoke execute on function public.reopen_day(date, text) from public, anon;
grant execute on function public.reopen_day(date, text) to authenticated;

-- Encaissements figés une fois la journée clôturée (le rapprochement bancaire reste possible)
create or replace function public.trg_payments_day_closed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and public.day_is_closed(old.establishment_id, old.received_on) then
    if tg_op = 'UPDATE' and (to_jsonb(new) - array['reconciled', 'reconciled_at', 'invoice_id']) = (to_jsonb(old) - array['reconciled', 'reconciled_at', 'invoice_id']) then
      return new;
    end if;
    raise exception 'La journée du % est clôturée : cet encaissement ne peut plus être modifié. Enregistrez une correction à la date du jour.', to_char(old.received_on, 'DD/MM/YYYY')
      using errcode = 'P0001', hint = 'JOUR_CLOTURE';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and public.day_is_closed(new.establishment_id, new.received_on) then
    raise exception 'La journée du % est clôturée : enregistrez cet encaissement à la date du jour.', to_char(new.received_on, 'DD/MM/YYYY')
      using errcode = 'P0001', hint = 'JOUR_CLOTURE';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists trg_payments_aa_day_closed on public.payments;
create trigger trg_payments_aa_day_closed before insert or update or delete on public.payments
  for each row execute function public.trg_payments_day_closed();

-- Clôture automatique de la veille, la nuit, si personne ne l'a faite
create or replace function public.auto_close_previous_day()
returns int language plpgsql security definer set search_path = public as $$
declare e record; v_date date := current_date - 1; v_id uuid; v_n int; n int := 0;
begin
  for e in select id from public.establishments loop
    if not public.automation_enabled(e.id, 'cloture_auto') or public.day_is_closed(e.id, v_date) then continue; end if;
    v_id := public.close_day(v_date, null, null, null, 'Clôture automatique : aucune clôture faite par l''équipe', false, e.id, true);
    select jsonb_array_length(checks) into v_n from public.day_closures where id = v_id;
    perform public.notify(e.id, 'direction', 'cloture', case when v_n > 0 then 'attention' else 'info' end,
      format('Journée du %s clôturée automatiquement', to_char(v_date, 'DD/MM')),
      case when v_n > 0 then format('%s point(s) à vérifier (arrivées, départs, soldes ou factures). Réservations individuelles › Clôture du jour.', v_n)
           else 'Aucune anomalie. Pensez à clôturer chaque soir pour compter la caisse.' end,
      'day_closures', v_id, 'cloture:' || v_date);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.auto_close_previous_day() from public, anon, authenticated;

do $do$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('gah-cloture') where exists (select 1 from cron.job where jobname = 'gah-cloture');
    perform cron.schedule('gah-cloture', '0 2 * * *', 'select public.auto_close_previous_day()');
  end if;
end $do$;
