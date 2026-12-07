#!/usr/bin/env bash
# Deux réceptionnistes réservent la même chambre au même instant : une seule doit réussir.
# À lancer après tests/run.sh (réutilise la base gah_test).
DB=${DB:-gah_test}; PSQL="psql -h ${PGHOST:-/tmp} -p ${PGPORT:-5433} -U ${PGUSER:-postgres} -d $DB -q -v ON_ERROR_STOP=1"
book() {
$PSQL <<SQL 2>&1 | grep -E "Conflit|COMMIT_OK" || true
begin;
with r as (
  insert into public.reservations (establishment_id, guest_id, channel_id, status, arrival_date, departure_date)
  select e.id, '10000000-0000-0000-0000-000000000001', (select id from public.reservation_channels where code='telephone'), 'confirmee',
         current_date + 60, current_date + 62 from public.establishments e returning id)
insert into public.reservation_rooms (reservation_id, room_type_id, room_id, arrival_date, departure_date, nightly_rate_ttc)
select r.id, ro.room_type_id, ro.id, current_date + 60, current_date + 62, 150 from r, public.rooms ro where ro.number = '2';
select pg_sleep(1);
commit;
\echo COMMIT_OK
SQL
}
book & book & wait
n=$($PSQL -tA -c "select count(*) from public.room_allocations a join public.rooms r on r.id=a.room_id where r.number='2' and a.period && daterange(current_date+60, current_date+62)")
echo "Allocations sur la chambre 2 pour ces dates : $n"
[ "$n" = "1" ] && echo "OK    Réservations simultanées : une seule acceptée" || { echo "ÉCHEC concurrence"; exit 1; }
