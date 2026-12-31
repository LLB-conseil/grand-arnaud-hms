-- =====================================================================
-- Scénarios de tests métier – exécuter sur une base de TEST uniquement
-- psql -v ON_ERROR_STOP=1 -f tests/01_scenarios_metier.sql
-- =====================================================================
\set QUIET on
\o /dev/null
set client_min_messages = notice;

create or replace function pg_temp.ok(p_cond boolean, p_label text) returns void language plpgsql as $$
begin
  if p_cond then raise notice 'OK    %', p_label; else raise exception 'ÉCHEC %', p_label; end if;
end $$;

-- Exécute p_sql et vérifie qu'il échoue avec un message contenant p_pattern
create or replace function pg_temp.fails(p_sql text, p_pattern text, p_label text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm ilike '%' || p_pattern || '%' then raise notice 'OK    % (refusé : %)', p_label, sqlerrm; return; end if;
    raise exception 'ÉCHEC % : erreur inattendue « % »', p_label, sqlerrm;
  end;
  raise exception 'ÉCHEC % : l''opération aurait dû être refusée', p_label;
end $$;

update public.establishments set legal_name = 'GRAND ARNAUD', siret = '94914472900025', vat_number = 'FR72949144729';
create or replace function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false);
  execute case when p_uid is null then 'set role anon' else 'set role authenticated' end;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- ---------------------------------------------------------------------
-- Données de test (n'existent que dans cette base de test)
-- ---------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', 'reception@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', 'menage@test.local'),
  ('00000000-0000-0000-0000-0000000000a4', 'finance@test.local'),
  ('00000000-0000-0000-0000-0000000000a5', 'commercial@test.local'),
  ('00000000-0000-0000-0000-0000000000a6', 'direction@test.local');
select public.bootstrap_admin('admin@test.local');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a2', 'reception'),
  ('00000000-0000-0000-0000-0000000000a3', 'housekeeping'),
  ('00000000-0000-0000-0000-0000000000a4', 'finance'),
  ('00000000-0000-0000-0000-0000000000a5', 'commercial'),
  ('00000000-0000-0000-0000-0000000000a6', 'direction');

create temp table ctx as select (select id from public.establishments limit 1) as est;
grant select on ctx to authenticated, anon;

-- L'administrateur paramètre un type et 3 chambres de test
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.room_types (establishment_id, code, name) select est, 'TEST', 'Type test' from ctx;
insert into public.rooms (establishment_id, room_type_id, number, sort_order)
select ctx.est, rt.id, n::text, n from ctx, public.room_types rt, generate_series(1, 3) n where rt.code = 'TEST';
select pg_temp.ok((select count(*) from public.room_status) = 3, 'Statut ménage initialisé pour chaque chambre');

-- ---------------------------------------------------------------------
-- PMS : réservations et anti double-réservation
-- ---------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');  -- réception
insert into public.guests (id, establishment_id, first_name, last_name, email)
select '10000000-0000-0000-0000-000000000001', est, 'Jeanne', 'Testeur', 'jeanne@test.local' from ctx;

insert into public.reservations (id, establishment_id, guest_id, channel_id, status, arrival_date, departure_date, adults, deposit_required)
select '20000000-0000-0000-0000-000000000001', ctx.est, '10000000-0000-0000-0000-000000000001', ch.id, 'confirmee',
       current_date + 3, current_date + 5, 2, 50
  from ctx, public.reservation_channels ch where ch.code = 'direct';
insert into public.reservation_rooms (reservation_id, room_type_id, room_id, arrival_date, departure_date, nightly_rate_ttc)
select '20000000-0000-0000-0000-000000000001', r.room_type_id, r.id, current_date + 3, current_date + 5, 150
  from public.rooms r where r.number = '1';
select pg_temp.ok((select number like 'RES-%' from public.reservations where id = '20000000-0000-0000-0000-000000000001'), 'Numéro de réservation automatique');
select pg_temp.ok((select nights = 2 from public.reservations where id = '20000000-0000-0000-0000-000000000001'), 'Nombre de nuits calculé');
select pg_temp.ok((select count(*) = 2 from public.reservation_room_nights), 'Ventilation par nuit (2 nuits)');

-- 2e réservation qui chevauche la chambre 1
insert into public.reservations (id, establishment_id, guest_id, channel_id, status, arrival_date, departure_date)
select '20000000-0000-0000-0000-000000000002', ctx.est, '10000000-0000-0000-0000-000000000001', ch.id, 'demande',
       current_date + 4, current_date + 6 from ctx, public.reservation_channels ch where ch.code = 'airbnb';
insert into public.reservation_rooms (id, reservation_id, room_type_id, room_id, arrival_date, departure_date, nightly_rate_ttc)
select '21000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', r.room_type_id, r.id, current_date + 4, current_date + 6, 140
  from public.rooms r where r.number = '1';
select pg_temp.ok(true, 'Une simple « demande » ne bloque pas la chambre');
select pg_temp.fails($$update public.reservations set status = 'confirmee' where id = '20000000-0000-0000-0000-000000000002'$$,
                     'Conflit', 'Double réservation refusée à la confirmation');
-- départ le jour de l'arrivée suivante : autorisé
update public.reservation_rooms set arrival_date = current_date + 5, departure_date = current_date + 7
 where id = '21000000-0000-0000-0000-000000000002';
update public.reservations set status = 'confirmee', arrival_date = current_date + 5, departure_date = current_date + 7
 where id = '20000000-0000-0000-0000-000000000002';
select pg_temp.ok(true, 'Enchaînement départ/arrivée le même jour accepté');
select pg_temp.fails($$update public.reservation_rooms set arrival_date = current_date + 4 where id = '21000000-0000-0000-0000-000000000002'$$,
                     'Conflit', 'Allongement de séjour en chevauchement refusé');

-- Déplacement vers la chambre 2 puis annulation : la chambre est libérée
update public.reservation_rooms set room_id = (select id from public.rooms where number = '2') where id = '21000000-0000-0000-0000-000000000002';
update public.reservations set status = 'annulee' where id = '20000000-0000-0000-0000-000000000002';
select pg_temp.ok((select count(*) = 0 from public.room_allocations a join public.reservation_rooms rr on rr.id = a.reservation_room_id
                    where rr.reservation_id = '20000000-0000-0000-0000-000000000002'), 'Annulation : chambre libérée');
select pg_temp.ok((select cancelled_at is not null from public.reservations where id = '20000000-0000-0000-0000-000000000002'), 'Date d''annulation horodatée');

-- ---------------------------------------------------------------------
-- Maintenance => chambre indisponible
-- ---------------------------------------------------------------------
insert into public.maintenance_tickets (id, establishment_id, room_id, title, priority, blocks_room, block_from, block_to)
select '30000000-0000-0000-0000-000000000001', ctx.est, r.id, 'Fuite salle de bain', 'haute', true, current_date + 10, current_date + 12
  from ctx, public.rooms r where r.number = '3';
select pg_temp.ok(public.room_capacity((select id from public.room_types where code = 'TEST'), current_date + 10) = 2,
                  'Chambre en maintenance retirée de la capacité vendable');
select pg_temp.fails($$insert into public.reservation_rooms (reservation_id, room_type_id, room_id, arrival_date, departure_date)
                      select '20000000-0000-0000-0000-000000000001', room_type_id, id, current_date + 11, current_date + 13 from public.rooms where number = '3'$$,
                     'Conflit', 'Réservation impossible sur une chambre hors service');
select pg_temp.fails($$insert into public.maintenance_tickets (establishment_id, room_id, title, blocks_room, block_from, block_to)
                      select est, (select id from public.rooms where number = '1'), 'Peinture', true, current_date + 4, current_date + 5 from ctx$$,
                     'réservation existe', 'Blocage maintenance refusé sur une chambre réservée');
update public.maintenance_tickets set status = 'termine' where id = '30000000-0000-0000-0000-000000000001';
select pg_temp.ok(public.room_capacity((select id from public.room_types where code = 'TEST'), current_date + 10) = 3,
                  'Ticket clôturé : chambre remise en vente');

-- ---------------------------------------------------------------------
-- Arrivée / départ => tâche de ménage visible en réception
-- ---------------------------------------------------------------------
update public.reservations set status = 'en_sejour' where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.ok((select occupied from public.room_status s join public.rooms r on r.id = s.room_id where r.number = '1'), 'Check-in : chambre occupée');
update public.reservations set status = 'terminee' where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.ok((select count(*) = 1 from public.housekeeping_tasks), 'Check-out : tâche de ménage créée');
select pg_temp.ok((select hk_status = 'a_nettoyer' from public.room_status s join public.rooms r on r.id = s.room_id where r.number = '1'),
                  'Check-out : chambre « à nettoyer »');

-- Housekeeping : voit son planning, jamais les clients
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.ok((select count(*) = 0 from public.guests), 'Ménage : aucun accès aux fiches clients');
select pg_temp.ok((select count(*) = 0 from public.reservations), 'Ménage : aucun accès aux réservations');
select pg_temp.ok((select count(*) = 3 from public.housekeeping_board(current_date)), 'Ménage : tableau des chambres sans données client');
update public.housekeeping_tasks set status = 'en_cours';
update public.housekeeping_tasks set status = 'controle';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok((select hk_status = 'prete' from public.room_status s join public.rooms r on r.id = s.room_id where r.number = '1'),
                  'Réception : chambre contrôlée => « prête » en temps réel');

-- ---------------------------------------------------------------------
-- Facturation individuelle
-- ---------------------------------------------------------------------
insert into public.reservation_charges (reservation_id, label, nature, quantity, unit_price_ttc, vat_rate)
values ('20000000-0000-0000-0000-000000000001', 'Petit-déjeuner', 'petit_dejeuner', 4, 15, 10),
       ('20000000-0000-0000-0000-000000000001', 'Bouteille de vin', 'boissons', 1, 36, 20);
select pg_temp.ok((select total_ttc = 396 and balance = 396 from public.v_reservation_balance where reservation_id = '20000000-0000-0000-0000-000000000001'),
                  'Solde réservation = 2×150 + 4×15 + 36 = 396 €');
insert into public.payments (establishment_id, method_id, amount, reservation_id)
select est, (select id from public.payment_methods where code = 'virement'), 100, '20000000-0000-0000-0000-000000000001' from ctx;
select pg_temp.ok((select balance = 296 and deposit_missing = 0 from public.v_reservation_balance where reservation_id = '20000000-0000-0000-0000-000000000001'),
                  'Acompte enregistré => solde recalculé (296 €)');
select pg_temp.fails($$insert into public.payments (establishment_id, method_id, amount, reservation_id, psp_reference)
                      select est, (select id from public.payment_methods where code='carte'), 10, '20000000-0000-0000-0000-000000000001', '4970101234567890' from ctx$$,
                     'check constraint', 'Numéro de carte refusé dans les paiements');

create temp table t_inv as select public.create_invoice_from_reservation('20000000-0000-0000-0000-000000000001') as id;
select pg_temp.ok((select abs(total_ttc - 396) <= 0.02 from public.invoices where id = (select id from t_inv)), 'Facture brouillon : TTC = 396 €');
select pg_temp.fails($$update public.invoices set status = 'emise' where id = (select id from t_inv)$$, 'issue_invoice', 'Émission directe interdite');
select pg_temp.ok(public.issue_invoice((select id from t_inv)) = 'FGA-' || extract(year from current_date) || '-00001', 'Numérotation chronologique FAC-AAAA-00001');
select pg_temp.fails($$update public.invoice_items set unit_price_ht = 1 where invoice_id = (select id from t_inv)$$, 'avoir', 'Lignes d''une facture émise non modifiables');
select pg_temp.fails($$update public.invoices set notes = 'x' where id = (select id from t_inv)$$, 'modification interdite', 'Facture émise non modifiable');
select pg_temp.fails($$delete from public.invoices where id = (select id from t_inv)$$, 'suppression interdite', 'Facture émise non supprimable');
update public.invoices set sent_at = now() where id = (select id from t_inv);
select pg_temp.ok(true, 'Date d''envoi email enregistrable sur facture émise');
create temp table t_av as select public.create_credit_note((select id from t_inv), 'Geste commercial') as id;
select pg_temp.ok(public.issue_invoice((select id from t_av)) like 'AGA-%', 'Avoir émis dans sa propre série');
select pg_temp.ok((select total_ttc < 0 from public.invoices where id = (select id from t_av)), 'Avoir en montant négatif');

-- ---------------------------------------------------------------------
-- Événementiel : catalogue, devis, acceptation, espaces, facturation
-- ---------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.event_spaces (id, establishment_id, name) select '40000000-0000-0000-0000-000000000001', est, 'Espace test' from ctx;
insert into public.catalog_items (id, establishment_id, category_id, reference, name, unit, vat_rate)
select '41000000-0000-0000-0000-000000000001', ctx.est, c.id, 'T-SALLE', 'Location espace test', 'jour', 20
  from ctx, public.catalog_categories c where c.code = 'SALLE';
insert into public.catalog_items (id, establishment_id, category_id, reference, name, unit, vat_rate)
select '41000000-0000-0000-0000-000000000002', ctx.est, c.id, 'T-DINER', 'Dîner test', 'personne', 10
  from ctx, public.catalog_categories c where c.code = 'DIN';
insert into public.catalog_prices (item_id, price_list_id, price_ht, valid_from)
select '41000000-0000-0000-0000-000000000001', id, 1000, current_date - 1 from public.price_lists where code = 'standard';
insert into public.catalog_prices (item_id, price_list_id, price_ht, valid_from)
select '41000000-0000-0000-0000-000000000002', id, 50, current_date - 1 from public.price_lists where code = 'standard';
insert into public.catalog_prices (item_id, price_list_id, price_ht, valid_from)
select '41000000-0000-0000-0000-000000000002', id, 60, current_date - 1 from public.price_lists where code = 'mariage';
select pg_temp.ok(public.catalog_price('41000000-0000-0000-0000-000000000002', 'mariage', current_date) = 60, 'Grille « mariage » prioritaire');
select pg_temp.ok(public.catalog_price('41000000-0000-0000-0000-000000000001', 'mariage', current_date) = 1000, 'Repli sur la grille standard');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');  -- commercial
insert into public.contacts (id, establishment_id, category, first_name, last_name, partner_first_name, partner_last_name, email)
select '50000000-0000-0000-0000-000000000001', est, 'prospect_mariage', 'Alice', 'Essai', 'Bruno', 'Essai', 'alice@test.local' from ctx;
insert into public.leads (id, establishment_id, contact_id, title, stage)
select '51000000-0000-0000-0000-000000000001', est, '50000000-0000-0000-0000-000000000001', 'Mariage Essai', 'qualification' from ctx;
insert into public.events (id, establishment_id, lead_id, event_type_id, contact_id, title, status, start_at, end_at, setup_start_at, teardown_end_at, guests_count)
select '52000000-0000-0000-0000-000000000001', ctx.est, '51000000-0000-0000-0000-000000000001', et.id, '50000000-0000-0000-0000-000000000001',
       'Mariage Essai', 'demande', (current_date + 200)::timestamptz + interval '15 hours', (current_date + 201)::timestamptz + interval '4 hours',
       (current_date + 199)::timestamptz + interval '9 hours', (current_date + 201)::timestamptz + interval '18 hours', 100
  from ctx, public.event_types et where et.code = 'MARIAGE';
insert into public.event_space_bookings (event_id, space_id, usage, slot, layout)
values ('52000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'evenement',
        tstzrange((current_date + 199)::timestamptz + interval '9 hours', (current_date + 201)::timestamptz + interval '18 hours'), 'banquet');
insert into public.event_services (event_id, item_id, label, quantity, unit_price_ht, vat_rate)
values ('52000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'Location espace', 1, public.catalog_price('41000000-0000-0000-0000-000000000001','mariage',current_date), 20),
       ('52000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000002', 'Dîner', 100, public.catalog_price('41000000-0000-0000-0000-000000000002','mariage',current_date), 10);

create temp table t_q as select public.create_quote_from_event('52000000-0000-0000-0000-000000000001') as id;
-- 1000 HT à 20 % + 6000 HT à 10 % => HT 7000, TVA 200 + 600 = 800, TTC 7800
select pg_temp.ok((select total_ht = 7000 and total_vat = 800 and total_ttc = 7800 from public.quotes where id = (select id from t_q)),
                  'Devis calculé : 7 000 € HT, 800 € TVA, 7 800 € TTC');
update public.quotes set global_discount_pct = 10 where id = (select id from t_q);
select pg_temp.ok((select total_ht = 6300 and total_ttc = 7020 from public.quotes where id = (select id from t_q)), 'Remise globale 10 % répercutée par taux de TVA');
update public.quotes set global_discount_pct = 0 where id = (select id from t_q);

-- hausse du catalogue après création : le devis ne bouge pas
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
update public.catalog_prices set valid_to = current_date where item_id = '41000000-0000-0000-0000-000000000002' and price_list_id = (select id from public.price_lists where code='mariage');
insert into public.catalog_prices (item_id, price_list_id, price_ht, valid_from)
select '41000000-0000-0000-0000-000000000002', id, 70, current_date from public.price_lists where code = 'mariage';
select pg_temp.ok((select total_ht = 7000 from public.quotes where id = (select id from t_q)), 'Changement de prix catalogue sans effet sur le devis existant');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
select pg_temp.ok(public.mark_quote_sent((select id from t_q)) like 'DGA-%', 'Envoi du devis : numéro attribué');
select pg_temp.ok((select stage = 'devis_envoye' from public.leads where id = '51000000-0000-0000-0000-000000000001'), 'Pipeline : étape « devis envoyé »');
select pg_temp.fails($$update public.quote_items set quantity = 120 where quote_id = (select id from t_q)$$, 'nouvelle version', 'Devis envoyé figé');
select pg_temp.fails($$update public.quotes set total_ttc = 1 where id = (select id from t_q)$$, 'non modifiable', 'Totaux d''un devis envoyé figés');
select public.accept_quote((select id from t_q), 'test', 'SIG-1');
select pg_temp.ok((select status = 'confirme' from public.events where id = '52000000-0000-0000-0000-000000000001'), 'Devis accepté => dossier confirmé');
select pg_temp.ok((select stage = 'confirme' from public.leads where id = '51000000-0000-0000-0000-000000000001'), 'Devis accepté => pipeline « confirmé »');
select pg_temp.ok((select count(*) = 13 from public.event_tasks where event_id = '52000000-0000-0000-0000-000000000001'), 'Checklist mariage générée (13 tâches)');
select pg_temp.ok((select sum(amount_ttc) = 7800 and count(*) = 2 from public.payment_schedules where event_id = '52000000-0000-0000-0000-000000000001'),
                  'Échéancier acompte 30 % + solde = 7 800 €');
select pg_temp.ok((select bool_and(firm) from public.event_space_bookings where event_id = '52000000-0000-0000-0000-000000000001'), 'Espaces bloqués à la confirmation');

-- autre événement sur le même espace pendant le démontage
insert into public.events (id, establishment_id, event_type_id, contact_id, title, status, start_at, end_at)
select '52000000-0000-0000-0000-000000000002', ctx.est, et.id, '50000000-0000-0000-0000-000000000001', 'Séminaire concurrent', 'demande',
       (current_date + 201)::timestamptz + interval '9 hours', (current_date + 201)::timestamptz + interval '17 hours'
  from ctx, public.event_types et where et.code = 'SEM_JE';
insert into public.event_space_bookings (event_id, space_id, slot)
values ('52000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001',
        tstzrange((current_date + 201)::timestamptz + interval '9 hours', (current_date + 201)::timestamptz + interval '17 hours'));
select pg_temp.fails($$update public.events set status = 'option' where id = '52000000-0000-0000-0000-000000000002'$$,
                     'Conflit d''espace', 'Conflit d''espace (pendant le démontage) refusé');

-- fiche de fonction versionnée
select pg_temp.ok(public.generate_function_sheet('52000000-0000-0000-0000-000000000001') = 1, 'Fiche de fonction v1');
select pg_temp.ok(public.generate_function_sheet('52000000-0000-0000-0000-000000000001') = 1, 'Pas de nouvelle version sans changement');
update public.events set guests_count = 110 where id = '52000000-0000-0000-0000-000000000001';
select pg_temp.ok(public.generate_function_sheet('52000000-0000-0000-0000-000000000001') = 2, 'Modification du dossier => fiche v2');
select pg_temp.ok((select changes_summary like '%participants%' from public.event_function_sheets where version = 2), 'Historique : rubrique modifiée tracée');

-- acompte facturé puis facture finale avec déduction
-- acompte encaissé AVANT la facture : il doit suivre la facture
insert into public.payments (establishment_id, event_id, schedule_id, method_id, amount)
select ctx.est, '52000000-0000-0000-0000-000000000001', (select id from public.payment_schedules where label like 'Acompte%' and event_id = '52000000-0000-0000-0000-000000000001'),
       (select id from public.payment_methods where active limit 1), 2340 from ctx;
create temp table t_dep as select public.create_deposit_invoice((select id from public.payment_schedules where label like 'Acompte%')) as id;
select pg_temp.ok((select abs(total_ttc - 2340) <= 0.02 from public.invoices where id = (select id from t_dep)), 'Facture d''acompte 30 % = 2 340 € TTC');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');  -- finance émet
select public.issue_invoice((select id from t_dep));
create temp table t_fin as select public.create_final_event_invoice('52000000-0000-0000-0000-000000000001') as id;
select public.issue_invoice((select id from t_fin));
select pg_temp.ok((select abs(total_ttc - 5460) <= 0.02 from public.invoices where id = (select id from t_fin)), 'Facture finale = 7 800 – 2 340 = 5 460 € TTC');
select pg_temp.ok((select payment_status = 'payee' from public.v_invoice_balance where invoice_id = (select id from t_dep)), 'Acompte encaissé avant facturation => facture d''acompte payée');
insert into public.payments (establishment_id, event_id, schedule_id, method_id, amount)
select ctx.est, '52000000-0000-0000-0000-000000000001', (select id from public.payment_schedules where label not like 'Acompte%' and event_id = '52000000-0000-0000-0000-000000000001'),
       (select id from public.payment_methods where active limit 1), 5460 from ctx;
select pg_temp.ok((select payment_status = 'payee' from public.v_invoice_balance where invoice_id = (select id from t_fin)), 'Solde encaissé sur l''échéance => facture finale payée');
select pg_temp.ok((select coalesce(sum(amount_ht), 0) = 7000 from public.v_revenue_invoiced_net
                    where activity = 'mariage'), 'CA facturé mariage = 7 000 € HT (acompte non compté deux fois)');

-- ---------------------------------------------------------------------
-- Finances : factures fournisseurs
-- ---------------------------------------------------------------------
insert into public.suppliers (id, establishment_id, name) select '60000000-0000-0000-0000-000000000001', est, 'Fournisseur test' from ctx;
insert into public.supplier_invoices (id, establishment_id, file_path, file_sha256, file_mime, status, supplier_id, extracted)
select '61000000-0000-0000-0000-000000000001', est, 'x/a.pdf', 'sha-a', 'application/pdf', 'a_valider', '60000000-0000-0000-0000-000000000001',
       '{"montant_ttc": 120}' from ctx;
select pg_temp.fails($$select public.validate_supplier_invoice('61000000-0000-0000-0000-000000000001')$$, 'manquants', 'Validation refusée si champs incomplets');
update public.supplier_invoices set invoice_number = 'F-1', invoice_date = current_date, due_date = current_date + 30,
       amount_ht = 100, amount_vat = 20, amount_ttc = 120, category_id = (select id from public.expense_categories where code = 'LINGE')
 where id = '61000000-0000-0000-0000-000000000001';
select pg_temp.ok((select coalesce(sum(amount_ht),0) = 0 from public.v_expenses_monthly), 'Facture non validée : jamais comptabilisée');
select public.validate_supplier_invoice('61000000-0000-0000-0000-000000000001');
select pg_temp.ok((select sum(amount_ht) = 100 from public.v_expenses_monthly), 'Facture validée => intégrée aux charges');
select pg_temp.ok((select charges_variables = 100 and ca_mariages = 1000 and ca_restauration = 6000 from public.v_operating_account
                    where month = date_trunc('month', current_date)::date), 'Compte d''exploitation : mariage hors F&B 1 000 €, restauration 6 000 €, charges 100 €');
insert into public.supplier_invoices (id, establishment_id, file_path, file_sha256, file_mime, status, supplier_id, invoice_number, invoice_date,
       amount_ht, amount_vat, amount_ttc, category_id)
select '61000000-0000-0000-0000-000000000002', est, 'x/b.pdf', 'sha-b', 'image/jpeg', 'a_valider', '60000000-0000-0000-0000-000000000001', 'F-1', current_date,
       100, 20, 120, (select id from public.expense_categories where code = 'LINGE') from ctx;
select pg_temp.fails($$select public.validate_supplier_invoice('61000000-0000-0000-0000-000000000002')$$, 'Doublon', 'Doublon fournisseur détecté');
select pg_temp.fails($$insert into public.supplier_invoices (establishment_id, file_path, file_sha256, file_mime) select est, 'x/c.pdf', 'sha-a', 'application/pdf' from ctx$$,
                     'duplicate key', 'Même fichier déposé deux fois refusé');
select pg_temp.fails($$update public.supplier_invoices set amount_ht = 1 where id = '61000000-0000-0000-0000-000000000001'$$, 'paiement', 'Facture fournisseur validée figée');
update public.supplier_invoices set paid = true, paid_on = current_date where id = '61000000-0000-0000-0000-000000000001';
select pg_temp.ok(true, 'Paiement fournisseur enregistrable après validation');

-- budget : répartition mensuelle exacte
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');  -- direction
select public.spread_budget((select id from public.budgets where line_code = 'hebergement'));
select pg_temp.ok((select sum(amount_ht) = 110000 and count(*) = 12 from public.budget_months bm join public.budgets b on b.id = bm.budget_id
                    where b.line_code = 'hebergement'), 'Budget 110 000 € réparti sur 12 mois sans écart d''arrondi');

-- ---------------------------------------------------------------------
-- Revenue Management
-- ---------------------------------------------------------------------
insert into public.pricing_rules (establishment_id, room_type_id, reference_rate_plan_id, base_price_ttc, min_price_ttc, max_price_ttc, weekend_uplift_pct)
select est, (select id from public.room_types where code = 'TEST'), (select id from public.rate_plans where code = 'FLEX'), 150, 110, 260, 10 from ctx;
insert into public.local_events (establishment_id, name, category, start_date, end_date, impact)
select est, 'Événement test', 'congres', current_date + 30, current_date + 31, 'tres_fort' from ctx;
select pg_temp.ok(public.generate_pricing_recommendations(current_date, current_date + 40) > 0, 'Recommandations générées');
select pg_temp.ok((select recommended_price_ttc > current_price_ttc and justification like '%Événement test%'
                    from public.pricing_recommendations where stay_date = current_date + 30), 'Événement très fort => hausse justifiée');
select pg_temp.ok((select bool_and(recommended_price_ttc between 110 and 260) from public.pricing_recommendations), 'Plancher / plafond respectés');
select public.decide_recommendation((select id from public.pricing_recommendations where stay_date = current_date + 30 and status = 'en_attente'), true, 'test');
select pg_temp.ok((select source = 'recommandation' from public.room_rates where stay_date = current_date + 30), 'Acceptation humaine => grille interne mise à jour');
select pg_temp.ok((public.kpi_period((select est from ctx), current_date + 3, current_date + 4)->>'taux_occupation')::numeric = 0.3333,
                  'TO = 1 chambre vendue / 3 disponibles');

-- ---------------------------------------------------------------------
-- Sécurité et audit
-- ---------------------------------------------------------------------
select pg_temp.as_user(null);  -- anonyme
select pg_temp.fails($$select count(*) from public.guests$$, 'permission denied', 'Anonyme : aucun accès aux données');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');  -- réception
select pg_temp.ok((select count(*) = 0 from public.audit_logs), 'Réception : journal d''audit invisible');
select pg_temp.ok((select count(*) = 0 from public.supplier_invoices), 'Réception : finances invisibles');
select pg_temp.fails($$select public.validate_supplier_invoice('61000000-0000-0000-0000-000000000002')$$, 'Droit insuffisant', 'Réception : validation financière interdite');
select pg_temp.fails($$insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000a2', 'admin')$$,
                     'row-level security', 'Auto-attribution du rôle admin impossible');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');  -- direction
select pg_temp.ok((select count(*) > 20 from public.audit_logs), 'Direction : journal d''audit alimenté');
select pg_temp.ok((select count(*) >= 1 from public.audit_logs where action = 'VALIDATE' and table_name = 'invoices'), 'Émission de facture journalisée');
reset role;
select pg_temp.fails($$update public.audit_logs set action = 'x'$$, 'lecture seule', 'Journal d''audit non modifiable (même propriétaire)');
select pg_temp.fails($$delete from public.audit_logs$$, 'lecture seule', 'Journal d''audit non supprimable');

-- ---------------------------------------------------------------------
-- Routine quotidienne
-- ---------------------------------------------------------------------
insert into public.leads (establishment_id, contact_id, title, stage, next_action, next_action_at)
select est, '50000000-0000-0000-0000-000000000001', 'Séminaire à relancer', 'devis_envoye', 'Rappeler le client', current_date from ctx;
select pg_temp.ok(not (public.run_daily_automations((select est from ctx)) ? 'erreur'), 'Routine quotidienne exécutée sans erreur');
select pg_temp.ok((select count(*) = 1 from public.notifications where kind = 'relance'), 'Alerte de relance commerciale produite');
select public.run_daily_automations((select est from ctx));
select pg_temp.ok((select count(*) = 1 from public.notifications where kind = 'relance'), 'Pas de doublon d''alerte au 2e passage');
select pg_temp.ok((select count(*) > 0 from public.otb_snapshots), 'Photo du carnet (pickup) enregistrée');
update public.automation_settings set enabled = false where code = 'revenue_management';
select pg_temp.ok(not (public.run_daily_automations((select est from ctx)) ? 'recommandations'), 'Automatisation désactivable');

-- ---------------------------------------------------------------------
-- Sécurité : matrice des rôles (élévation de privilèges, données financières)
-- ---------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');  -- ménage
select pg_temp.fails($$insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000a3', 'admin')$$, 'row-level security', 'Ménage : ne peut pas se donner le rôle admin');
select pg_temp.fails($$insert into public.user_permission_overrides (user_id, permission, granted) values ('00000000-0000-0000-0000-0000000000a3', 'settings.admin', true)$$, 'row-level security', 'Ménage : ne peut pas s''attribuer un droit');
select pg_temp.ok((select count(*) = 0 from public.expense_categories), 'Ménage : ne voit pas les finances');
select pg_temp.ok((select count(*) = 0 from public.invoices), 'Ménage : ne voit pas les factures');
select pg_temp.fails($$select public.run_automations_now()$$, 'roit', 'Ménage : ne peut pas lancer la routine');
select pg_temp.fails($$select public.export_guest_data('10000000-0000-0000-0000-000000000001')$$, 'roit', 'Ménage : pas d''export RGPD');
select pg_temp.ok(not public.ai_available(), 'Ménage : pas d''accès à l''IA');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');  -- réception
select pg_temp.fails($$select public.anonymize_guest('10000000-0000-0000-0000-000000000001', 'test')$$, 'roit', 'Réception : pas d''anonymisation');
delete from public.audit_logs;
reset role;
select pg_temp.ok((select count(*) > 0 from public.audit_logs), 'Réception : tentative d''effacement du journal sans effet');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');

-- ---------------------------------------------------------------------
-- Rooming list d'un groupe
-- ---------------------------------------------------------------------
insert into public.groups (id, establishment_id, code, name, arrival_date, departure_date, rooms_blocked, status)
select '70000000-0000-0000-0000-000000000001', est, 'GRP-TEST', 'Mariage test', current_date + 200, current_date + 202, 2, 'definitif' from ctx;
select public.save_reservation(jsonb_build_object('establishment_id', (select est from ctx), 'group_id', '70000000-0000-0000-0000-000000000001',
  'channel_id', (select id from public.reservation_channels where code = 'direct'), 'status', 'confirmee',
  'arrival_date', current_date + 200, 'departure_date', current_date + 202, 'room_type_id', (select id from public.room_types where code = 'TEST'),
  'guest', jsonb_build_object('last_name', 'Famille Martin'), 'occupant_name', 'M. et Mme Martin'));
select pg_temp.ok((select count(*) = 1 from public.v_rooming_list where group_id = '70000000-0000-0000-0000-000000000001' and occupant_name = 'M. et Mme Martin'), 'Rooming list : réservation rattachée au groupe avec occupants');

-- ---------------------------------------------------------------------
-- RGPD : droit d'accès et effacement
-- ---------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');  -- direction
select pg_temp.ok((public.export_guest_data('10000000-0000-0000-0000-000000000001')->'identite'->>'email') = 'jeanne@test.local', 'Export RGPD : identité du client');
select pg_temp.ok((select count(*) = 1 from public.audit_logs where action = 'EXPORT' and record_id = '10000000-0000-0000-0000-000000000001'), 'Export RGPD tracé dans le journal');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
insert into public.guests (id, establishment_id, first_name, last_name, email, phone)
select '10000000-0000-0000-0000-0000000000ff', est, 'Paul', 'Effacement', 'paul.efface@test.local', '0600000000' from ctx;
insert into public.guest_internal_notes (guest_id, note) values ('10000000-0000-0000-0000-0000000000ff', 'Note sur Paul');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');
select pg_temp.fails($$select public.anonymize_guest('10000000-0000-0000-0000-0000000000ff', '')$$, 'motif', 'Anonymisation : motif obligatoire');
select public.anonymize_guest('10000000-0000-0000-0000-0000000000ff', 'Demande du client');
reset role;
select pg_temp.ok((select email is null and last_name = 'Client anonymisé' and anonymized_at is not null from public.guests where id = '10000000-0000-0000-0000-0000000000ff'), 'Anonymisation : fiche client effacée');
select pg_temp.ok((select count(*) = 0 from public.guest_internal_notes where guest_id = '10000000-0000-0000-0000-0000000000ff'), 'Anonymisation : commentaires internes supprimés');
select pg_temp.ok((select count(*) = 0 from public.audit_logs where old_data::text ilike '%paul.efface%' or new_data::text ilike '%paul.efface%' or new_data::text ilike '%Note sur Paul%'), 'Anonymisation : données personnelles caviardées dans le journal');
select pg_temp.ok((select count(*) = 1 from public.audit_logs where action = 'ANONYMIZE' and record_id = '10000000-0000-0000-0000-0000000000ff'), 'Anonymisation tracée');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');
reset role;
create temp table t_martin as select guest_id from public.v_rooming_list where occupant_name = 'M. et Mme Martin';
grant select on t_martin to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');
select pg_temp.fails(format('select public.anonymize_guest(%L, %L)', (select guest_id from t_martin), 'test'), 'séjour', 'Anonymisation refusée si séjour à venir');
reset role;

-- ---------------------------------------------------------------------
-- Gestion des comptes : garde-fous administrateur
-- ---------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.fails($$update public.profiles set active = false where id = '00000000-0000-0000-0000-0000000000a1'$$, 'propre compte', 'Admin : ne peut pas désactiver son propre compte');
reset role;
select pg_temp.fails($$delete from public.user_roles where role = 'admin'$$, 'au moins un administrateur', 'Il reste toujours un administrateur actif');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
update public.profiles set active = false where id = '00000000-0000-0000-0000-0000000000a3';
reset role;
select pg_temp.ok((select not active from public.profiles where id = '00000000-0000-0000-0000-0000000000a3'), 'Admin : désactive le compte d''un employé');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.ok((select count(*) = 0 from public.rooms), 'Compte désactivé : plus aucun accès');
reset role;

-- ---------------------------------------------------------------------
-- Audit du 08/12 : facture TTC exacte, avoir, trop-perçu, version, conservation
-- ---------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table t_audit as select public.save_reservation(jsonb_build_object('establishment_id', (select est from ctx),
  'channel_id', (select id from public.reservation_channels where code = 'direct'), 'status', 'confirmee',
  'arrival_date', current_date + 600, 'departure_date', current_date + 603, 'room_type_id', (select id from public.room_types where code = 'TEST'),
  'room_id', (select id from public.rooms where number = '1' limit 1), 'nightly_rate_ttc', 250, 'guest', jsonb_build_object('last_name', 'Arrondi'))) as res;
create temp table t_audit_inv as select public.create_invoice_from_reservation((select res from t_audit)) as id;
select pg_temp.ok((select total_ttc = 750.00 from public.invoices where id = (select id from t_audit_inv)), 'Facture 3 nuits à 250 € TTC = 750,00 € exactement');
select pg_temp.ok((select count(*) = 1 from public.invoice_items where invoice_id = (select id from t_audit_inv)), 'Une ligne par période au même tarif');
select pg_temp.ok((select total_ht + total_vat = total_ttc and total_ht = 681.82 from public.invoices where id = (select id from t_audit_inv)), 'HT + TVA = TTC (681,82 + 68,18)');
select public.issue_invoice((select id from t_audit_inv));
insert into public.payments (establishment_id, invoice_id, method_id, amount)
select est, (select id from t_audit_inv), (select id from public.payment_methods where active limit 1), 300 from ctx;
select pg_temp.fails(format($f$insert into public.payments (establishment_id, invoice_id, method_id, amount) values (%L, %L, %L, 5000)$f$,
  (select est from ctx), (select id from t_audit_inv), (select id from public.payment_methods where active limit 1)), 'reste à payer', 'Paiement supérieur au solde refusé');
insert into public.payments (establishment_id, invoice_id, method_id, amount)
select est, (select id from t_audit_inv), (select id from public.payment_methods where active limit 1), 450 from ctx;
select pg_temp.ok((select payment_status = 'payee' from public.v_invoice_balance where invoice_id = (select id from t_audit_inv)), 'Solde exact accepté : facture payée');
insert into public.payments (establishment_id, invoice_id, method_id, amount)
select est, (select id from t_audit_inv), (select id from public.payment_methods where active limit 1), -50 from ctx;
select pg_temp.ok(true, 'Remboursement (montant négatif) accepté');
create temp table t_audit_av as select public.create_credit_note((select id from t_audit_inv), 'test') as id;
select pg_temp.ok((select total_ttc = -750.00 from public.invoices where id = (select id from t_audit_av)), 'Avoir = -750,00 € exactement');
select pg_temp.fails(format($f$select public.save_reservation(jsonb_build_object('id', %L, 'expected_updated_at', '2000-01-01T00:00:00Z', 'establishment_id', %L,
  'guest_id', (select guest_id from public.reservations where id = %L), 'channel_id', (select channel_id from public.reservations where id = %L),
  'status', 'confirmee', 'arrival_date', current_date + 600, 'departure_date', current_date + 603,
  'room_type_id', (select id from public.room_types where code = 'TEST'), 'nightly_rate_ttc', 250))$f$,
  (select res from t_audit), (select est from ctx), (select res from t_audit), (select res from t_audit)), 'modifiée par une autre personne', 'Modification concurrente détectée');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');
select pg_temp.ok((select count(*) >= 0 from public.retention_candidates()), 'Conservation : liste des fiches à anonymiser accessible à la direction');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select * from public.retention_candidates()$$, 'roit', 'Conservation : refusée au ménage');
reset role;
update public.guests set updated_at = now() - interval '5 years', created_at = now() - interval '5 years' where last_name = 'Paul' or id = '10000000-0000-0000-0000-0000000000ff';
insert into public.guests (id, establishment_id, last_name, created_at, updated_at) select '10000000-0000-0000-0000-0000000000ee', est, 'Ancien client', now() - interval '5 years', now() - interval '5 years' from ctx;
alter table public.guests disable trigger trg_guests_touch;
update public.guests set updated_at = now() - interval '5 years' where id = '10000000-0000-0000-0000-0000000000ee';
alter table public.guests enable trigger trg_guests_touch;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');
select pg_temp.ok((select count(*) = 1 from public.retention_candidates() where id = '10000000-0000-0000-0000-0000000000ee'), 'Conservation : client inactif depuis 5 ans repéré');
select pg_temp.ok(public.anonymize_expired() >= 1, 'Conservation : anonymisation en lot');
reset role;
select pg_temp.ok((select anonymized_at is not null from public.guests where id = '10000000-0000-0000-0000-0000000000ee'), 'Conservation : fiche anonymisée');

-- ---------------------------------------------------------------------
-- Double authentification : sans le code, aucun droit
-- ---------------------------------------------------------------------
reset role;
insert into auth.mfa_factors (user_id, status) values ('00000000-0000-0000-0000-0000000000a2', 'verified');
select set_config('request.jwt.claims', '{"aal":"aal1"}', false);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.ok(not public.has_perm('reservations.read'), 'MFA activée, code non saisi : aucun droit');
select pg_temp.ok((select count(*) = 0 from public.reservations), 'MFA activée, code non saisi : réservations invisibles');
select set_config('request.jwt.claims', '{"aal":"aal2"}', false);
select pg_temp.ok(public.has_perm('reservations.read'), 'MFA activée, code saisi : droits rétablis');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select set_config('request.jwt.claims', '{"aal":"aal1"}', false);
select pg_temp.ok(public.has_perm('reservations.read'), 'Sans MFA activée : fonctionnement inchangé');
select pg_temp.ok((select enabled from public.mfa_status() where user_id = '00000000-0000-0000-0000-0000000000a2'), 'Administrateur : voit qui a activé la MFA');
reset role;
select set_config('request.jwt.claims', '', false);
delete from auth.mfa_factors;

-- ---------------------------------------------------------------------
-- Taxe de séjour automatique
-- ---------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table t_ts as select public.save_reservation(jsonb_build_object('establishment_id', (select est from ctx),
  'channel_id', (select id from public.reservation_channels where code = 'direct'), 'status', 'confirmee', 'adults', 2, 'children', 1,
  'arrival_date', current_date + 700, 'departure_date', current_date + 703, 'room_type_id', (select id from public.room_types where code = 'TEST'),
  'nightly_rate_ttc', 200, 'guest', jsonb_build_object('last_name', 'Taxe'))) as res;
select pg_temp.ok((select count(*) = 0 from public.reservation_charges where reservation_id = (select res from t_ts) and nature = 'taxe_sejour'), 'Taxe de séjour désactivée : aucune ligne');
update public.automation_settings set enabled = true, params = '{"mode": "fixe", "tarif": 1.05}' where code = 'taxe_sejour';
select pg_temp.ok((select quantity = 6 and unit_price_ttc = 1.05 from public.reservation_charges where reservation_id = (select res from t_ts) and nature = 'taxe_sejour'), 'Activation : 2 adultes × 3 nuits (enfant exonéré)');
select pg_temp.ok((select total_ttc = 606.30 from public.v_reservation_balance where reservation_id = (select res from t_ts)), 'Solde du séjour = 600 + 6,30 de taxe');
update public.reservations set adults = 3 where id = (select res from t_ts);
select pg_temp.ok((select quantity = 9 from public.reservation_charges where reservation_id = (select res from t_ts) and nature = 'taxe_sejour'), 'Changement du nombre d''adultes : taxe recalculée');
create temp table t_ts_inv as select public.create_invoice_from_reservation((select res from t_ts)) as id;
select pg_temp.ok((select total_ttc = 609.45 from public.invoices where id = (select id from t_ts_inv)), 'Facture = 600 + 9,45 de taxe');
select pg_temp.ok((select vat_rate = 0 and line_ttc = 9.45 from public.invoice_items where invoice_id = (select id from t_ts_inv) and nature = 'taxe_sejour'), 'Taxe sur la facture, sans TVA');
update public.reservations set adults = 1 where id = (select res from t_ts);
select pg_temp.ok((select count(*) = 1 and min(quantity) = 9 from public.reservation_charges where reservation_id = (select res from t_ts) and nature = 'taxe_sejour'), 'Taxe facturée : plus modifiée');
create temp table t_ts2 as select public.save_reservation(jsonb_build_object('establishment_id', (select est from ctx),
  'channel_id', (select id from public.reservation_channels where code = 'direct'), 'status', 'confirmee', 'adults', 2,
  'arrival_date', current_date + 710, 'departure_date', current_date + 712, 'room_type_id', (select id from public.room_types where code = 'TEST'),
  'nightly_rate_ttc', 200, 'guest', jsonb_build_object('last_name', 'Annule'))) as res;
update public.reservations set status = 'annulee' where id = (select res from t_ts2);
select pg_temp.ok((select count(*) = 0 from public.reservation_charges where reservation_id = (select res from t_ts2) and nature = 'taxe_sejour'), 'Séjour annulé : taxe retirée');
select pg_temp.fails(format('delete from public.reservation_charges where reservation_id = %L', (select res from t_ts)), 'déjà sur une facture', 'Extra facturé : suppression refusée');
-- Mode « non classé » : 5,76 % du prix HT par personne, plafonné à 4,32 €
update public.automation_settings set params = '{"mode": "pourcentage", "taux": 5.76, "plafond": 4.32}' where code = 'taxe_sejour';
create temp table t_ts3 as select public.save_reservation(jsonb_build_object('establishment_id', (select est from ctx),
  'channel_id', (select id from public.reservation_channels where code = 'direct'), 'status', 'confirmee', 'adults', 2,
  'arrival_date', current_date + 720, 'departure_date', current_date + 722, 'room_type_id', (select id from public.room_types where code = 'TEST'),
  'nightly_rate_ttc', 250, 'guest', jsonb_build_object('last_name', 'NonClasse'))) as res;
select pg_temp.ok((select quantity * unit_price_ttc = 17.28 from public.reservation_charges where reservation_id = (select res from t_ts3) and nature = 'taxe_sejour'), 'Non classé, 250 €/nuit, 2 adultes, 2 nuits : plafond 4,32 € → 17,28 €');
create temp table t_ts4 as select public.save_reservation(jsonb_build_object('establishment_id', (select est from ctx),
  'channel_id', (select id from public.reservation_channels where code = 'direct'), 'status', 'confirmee', 'adults', 2, 'children', 2,
  'arrival_date', current_date + 730, 'departure_date', current_date + 731, 'room_type_id', (select id from public.room_types where code = 'TEST'),
  'nightly_rate_ttc', 110, 'guest', jsonb_build_object('last_name', 'Famille'))) as res;
-- 110 TTC → 100 HT ; ÷ 4 occupants = 25 ; × 5,76 % = 1,44 € par adulte → 2,88 €
select pg_temp.ok((select quantity * unit_price_ttc = 2.88 from public.reservation_charges where reservation_id = (select res from t_ts4) and nature = 'taxe_sejour'), 'Non classé, sous le plafond : 5,76 % du prix par personne, enfants exonérés');
reset role;
update public.automation_settings set enabled = false where code = 'taxe_sejour';

-- ---------------------------------------------------------------------
-- Benchmark concurrentiel
-- ---------------------------------------------------------------------
reset role;
-- les saisons de l'étude tarifaire ne doivent pas interférer avec ce scénario
create temp table t_seasons_bak as select * from public.seasons;
delete from public.seasons;
select set_config('request.jwt.claim.sub', '', false);
insert into public.competitors (id, establishment_id, name, segment) select ('c0000000-0000-0000-0000-00000000000' || i)::uuid, est, 'Concurrent ' || i, 'les_deux' from ctx, generate_series(1, 3) i;
insert into public.competitors (establishment_id, name, segment) select est, 'Palace de référence', 'reference' from ctx;
insert into public.competitor_rates (competitor_id, stay_date, price_ttc, observed_on) values
  ('c0000000-0000-0000-0000-000000000001', current_date + 36, 240, current_date),
  ('c0000000-0000-0000-0000-000000000002', current_date + 36, 260, current_date),
  ('c0000000-0000-0000-0000-000000000003', current_date + 36, 250, current_date - 100),  -- trop ancien : ignoré
  ('c0000000-0000-0000-0000-000000000003', current_date + 36, 230, current_date - 2);
insert into public.competitor_rates (competitor_id, stay_date, price_ttc) select id, current_date + 36, 900 from public.competitors where segment = 'reference';
select pg_temp.ok((select median_ttc = 240 and n = 3 from public.competitor_benchmark((select est from ctx), current_date + 36)), 'Médiane des derniers relevés frais, repère haut de gamme exclu');
select public.generate_pricing_recommendations(current_date + 36, current_date + 36);
select pg_temp.ok((select recommended_price_ttc > current_price_ttc and justification like '%Concurrents : médiane 240%'
                    from public.pricing_recommendations where stay_date = current_date + 36 and status = 'en_attente'), 'Concurrents nettement plus chers : hausse proposée et justifiée');
select pg_temp.ok(public.refresh_benchmark() > 100, 'Photo nocturne du positionnement');
select pg_temp.ok((select gap_pct < 0 and n = 3 from public.revenue_benchmark_daily where stay_date = current_date + 36), 'Écart de prix enregistré');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.ok((select count(*) = 0 from public.competitors), 'Ménage : ne voit pas les concurrents');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');
select pg_temp.ok((select count(*) = 10 from public.competitors), 'Direction : voit les concurrents (6 retenus + 4 de test)');
reset role;

-- ---------------------------------------------------------------------
-- Grille tarifaire saisonnière, calendrier, tableau de bord
-- ---------------------------------------------------------------------
reset role;
insert into public.seasons select * from t_seasons_bak;
delete from public.pricing_recommendations;
update public.pricing_rules set active = false where room_type_id = (select id from public.room_types where code = 'TEST');
insert into public.pricing_rules (establishment_id, room_type_id, reference_rate_plan_id, base_price_ttc, min_price_ttc, max_price_ttc, weekend_days, weekend_uplift_pct, rounding_step, min_change_eur)
select est, (select id from public.room_types where code = 'TEST'), (select id from public.rate_plans where code = 'FLEX'), 180, 145, 300, '{5,6}', 12, 5, 10 from ctx
on conflict (room_type_id, reference_rate_plan_id) do update set base_price_ttc = 180, min_price_ttc = 145, max_price_ttc = 300, weekend_uplift_pct = 12, active = true;
update public.pricing_rules set active = false where room_type_id <> (select id from public.room_types where code = 'TEST');
delete from public.seasons;
delete from public.local_events where source = 'étude tarifaire 08/12/2026';
insert into public.seasons (establishment_id, name, level, start_date, end_date, price_factor, min_price_ttc, max_price_ttc)
select est, 'Basse test', 'basse', current_date + 200, current_date + 206, 0.92, 145, 210 from ctx union all
select est, 'Été test', 'tres_haute', current_date + 207, current_date + 213, 1.25, 195, 300 from ctx;
create temp table t_grid as select d, public.grid_price((select id from public.pricing_rules where active limit 1), d) as p, extract(isodow from d)::int as dow
  from generate_series(current_date + 200, current_date + 213, interval '1 day') g(dd), lateral (select dd::date as d) x;
select pg_temp.ok((select bool_and(p = 165) from t_grid where d < current_date + 207 and dow not in (5, 6)), 'Grille basse saison semaine : 180 × 0,92 = 165 €');
select pg_temp.ok((select bool_and(p = 185) from t_grid where d < current_date + 207 and dow in (5, 6)), 'Grille basse saison week-end : +12 % = 185 €');
select pg_temp.ok((select bool_and(p = 250) from t_grid where d >= current_date + 207 and dow in (5, 6)), 'Grille été week-end : 250 €');
insert into public.local_events (establishment_id, name, category, start_date, end_date, impact) select est, 'Test très fort', 'festival', current_date + 208, current_date + 208, 'tres_fort' from ctx;
update public.pricing_rules set event_uplift_pct = '{"faible":0,"moyen":5,"fort":12,"tres_fort":20}' where active;
select pg_temp.ok(public.grid_price((select id from public.pricing_rules where active limit 1), current_date + 208) <= 300, 'Date spéciale : hausse plafonnée au maximum de la saison');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');
update public.room_rates set source = 'manuel', price_ttc = 999 where stay_date = current_date + 201;
insert into public.room_rates (rate_plan_id, room_type_id, stay_date, price_ttc, source)
select (select id from public.rate_plans where code = 'FLEX'), (select id from public.room_types where code = 'TEST'), current_date + 201, 199, 'manuel'
on conflict (rate_plan_id, room_type_id, stay_date) do update set price_ttc = 199, source = 'manuel';
select pg_temp.ok(public.apply_season_grid(current_date + 200, current_date + 213) = 13, 'Appliquer la grille : 13 dates écrites, la date saisie à la main est conservée');
select pg_temp.ok((select price_ttc = 199 from public.room_rates where stay_date = current_date + 201 and room_type_id = (select id from public.room_types where code = 'TEST')), 'Prix manuel conservé');
select pg_temp.ok((select count(*) >= 1 from public.rate_history(current_date + 201)), 'Historique des prix d''une date');
select pg_temp.ok((select count(*) = 14 from public.rate_calendar(current_date + 200, current_date + 213)), 'Calendrier tarifaire : une ligne par jour');
select pg_temp.ok((select applied_price = 199 and grid_price in (165, 185) from public.rate_calendar(current_date + 201, current_date + 201)), 'Calendrier : prix appliqué et prix de grille distincts');
select pg_temp.ok((public.rm_dashboard(extract(year from current_date)::int)->'totals'->>'sold')::int >= 0, 'Tableau de bord : indicateurs calculés');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select public.apply_season_grid(current_date + 200, current_date + 213)$$, 'roit', 'Ménage : ne peut pas modifier la grille');
select pg_temp.fails($$select public.rm_dashboard(2027)$$, 'roit', 'Ménage : pas d''accès au tableau de bord revenue');
reset role;
select pg_temp.ok(public.rm_target_alerts() >= 0, 'Alerte objectifs : exécution');

-- ---------------------------------------------------------------------
-- Budget annuel détaillé
-- ---------------------------------------------------------------------
reset role;
insert into public.budget_details (establishment_id, year, version, section, line, unit, month, value, sort_order, source)
select est, 2031, 'budget', 'HÉBERGEMENT', 'Chambres-nuits vendues • Airbnb', 'chambres_nuit', null::int, 452, 1, 'test' from ctx union all
select est, 2031, 'budget', 'HÉBERGEMENT', 'CA chambres • Airbnb', 'eur_ht', null, 79859, 2, 'test' from ctx;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');
select pg_temp.ok((select (public.rm_dashboard(2031)->'budget_channels'->0->>'revenue')::numeric = 79859), 'Tableau de bord : budget par canal');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.ok((select count(*) = 0 from public.budget_details), 'Ménage : ne voit pas le budget');
reset role;

-- ---------------------------------------------------------------------
-- Clôture journalière
-- ---------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
create temp table t_cl as select public.save_reservation(jsonb_build_object('establishment_id', (select est from ctx),
  'channel_id', (select id from public.reservation_channels where code = 'direct'), 'status', 'confirmee', 'adults', 2,
  'arrival_date', current_date - 1, 'departure_date', current_date + 1, 'room_type_id', (select id from public.room_types where code = 'TEST'),
  'room_id', (select id from public.rooms where number = '2' limit 1), 'nightly_rate_ttc', 200, 'guest', jsonb_build_object('last_name', 'Cloture'))) as res;
select pg_temp.ok((select count(*) >= 1 from public.day_close_checks(current_date - 1) where code = 'arrivee' and reservation_id = (select res from t_cl)), 'Contrôle : arrivée de la veille non enregistrée');
select pg_temp.fails($$select public.close_day(current_date - 1)$$, 'bloquant', 'Clôture refusée tant qu''une arrivée n''est pas enregistrée');
select pg_temp.fails($$select public.close_day(current_date - 1, null, null, null, null, true)$$, 'direction', 'Réception : ne peut pas forcer la clôture');
update public.reservations set status = 'en_sejour' where id = (select res from t_cl);
reset role;
delete from public.payments where received_on = current_date - 1;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
insert into public.payments (establishment_id, reservation_id, method_id, amount, received_on)
select est, (select res from t_cl), (select id from public.payment_methods where code = 'especes'), 100, current_date - 1 from ctx;
create temp table t_cl_id as select public.close_day(current_date - 1, 250, 150, 0, 'test') as id
  where not exists (select 1 from public.day_close_checks(current_date - 1) where severity = 'bloquant');
select pg_temp.ok((select count(*) = 1 from t_cl_id where id is not null), 'Clôture de la veille');
select pg_temp.ok((select cash_expected = 100 and cash_gap = 0 and (report->>'rooms_occupied')::int >= 1 from public.day_closures where id = (select id from t_cl_id)), 'Caisse : fond 150 + espèces 100 = 250 compté, écart 0 ; rapport figé');
select pg_temp.fails(format($f$update public.payments set amount = 90 where received_on = current_date - 1 and reservation_id = %L$f$, (select res from t_cl)), 'clôturée', 'Encaissement d''un jour clôturé : modification refusée');
select pg_temp.fails(format($f$insert into public.payments (establishment_id, reservation_id, method_id, amount, received_on) values (%L, %L, %L, 10, current_date - 1)$f$,
  (select est from ctx), (select res from t_cl), (select id from public.payment_methods where code = 'especes')), 'clôturée', 'Nouvel encaissement daté d''un jour clôturé : refusé');
select pg_temp.fails($$select public.close_day(current_date - 1)$$, 'déjà clôturée', 'Pas de double clôture');
select pg_temp.fails($$select public.reopen_day(current_date - 1, 'erreur')$$, 'direction', 'Réception : ne peut pas rouvrir');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');
select public.reopen_day(current_date - 1, 'correction de caisse');
select pg_temp.ok(not public.day_is_closed((select est from ctx), current_date - 1), 'Direction : réouverture avec motif');
reset role;
select pg_temp.ok(public.auto_close_previous_day() = 1, 'Clôture automatique de la veille');
select pg_temp.ok((select automatic from public.day_closures where business_date = current_date - 1 and status = 'cloturee'), 'Clôture automatique tracée');

-- ---------------------------------------------------------------------
-- Statuts ménage : changement manuel, historique, cohérence occupation / propreté
-- ---------------------------------------------------------------------
reset role;
create temp table t_hk as select r.id room from public.rooms r where r.number = '3';
grant select on t_hk to authenticated;
update public.profiles set active = true where id = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select public.set_room_status((select room from t_hk), 'en_cours', 'début du ménage');
select pg_temp.ok((select hk_status = 'en_cours' from public.room_status where room_id = (select room from t_hk)), 'Ménage : statut modifié manuellement (En nettoyage)');
select public.set_room_status((select room from t_hk), 'nettoyee');
select public.set_room_status((select room from t_hk), 'bloquee', 'odeur de tabac');
select public.set_room_status((select room from t_hk), 'prete');
select pg_temp.ok((select hk_status = 'prete' from public.room_status where room_id = (select room from t_hk)), 'Ménage : sortie manuelle du statut Hors service');
select pg_temp.ok((select count(*) = 4 from public.room_status_log((select room from t_hk))), 'Ménage : 4 changements historisés');
select pg_temp.ok((select source = 'manuel' and who is not null and note = 'odeur de tabac' from public.room_status_log((select room from t_hk)) where to_status = 'bloquee'), 'Historique : source, personne et motif conservés');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select public.set_room_status((select room from t_hk), 'a_nettoyer');
select pg_temp.ok((select hk_status = 'a_nettoyer' from public.room_status where room_id = (select room from t_hk)), 'Réception : peut aussi changer le statut');
reset role;
insert into public.housekeeping_tasks (room_id, task_date, kind) select room, current_date, 'controle' from t_hk;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select public.set_room_status((select room from t_hk), 'prete');
select pg_temp.ok((select status = 'controle' from public.housekeeping_tasks where room_id = (select room from t_hk) and task_date = current_date), 'Tâche du jour alignée sur le statut manuel');
update public.housekeeping_tasks set status = 'en_cours' where room_id = (select room from t_hk) and task_date = current_date;
select pg_temp.ok((select source = 'tache' from public.room_status_log((select room from t_hk), 1)), 'Changement par tâche historisé comme « tâche »');
select pg_temp.ok((select occupied = false from public.room_status where room_id = (select room from t_hk)), 'Occupation inchangée par le statut de propreté');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a6');

-- ---------------------------------------------------------------------
-- Portefeuille en temps réel
-- ---------------------------------------------------------------------
reset role;
create temp table t_pf (d date, y int); insert into t_pf select current_date + 60, extract(year from current_date + 60)::int;
grant select on t_pf to authenticated;
create or replace function pg_temp.pf(p_stage text) returns numeric language sql as $$
  select coalesce(sum(amount_ht), 0) from public.portfolio_lines((select y from t_pf)) where axis = 'hebergement' and stage = p_stage $$;
grant execute on all functions in schema pg_temp to anon, authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table t_pf0 as select pg_temp.pf('confirme') c, pg_temp.pf('option') o, pg_temp.pf('realise') r;
create temp table t_pfr as select public.save_reservation(jsonb_build_object('establishment_id', (select est from ctx),
  'channel_id', (select id from public.reservation_channels where code = 'direct'), 'status', 'option', 'adults', 2,
  'arrival_date', (select d from t_pf), 'departure_date', (select d from t_pf) + 2, 'room_type_id', (select id from public.room_types where code = 'TEST'),
  'room_id', (select id from public.rooms where number = '2' limit 1), 'nightly_rate_ttc', 220, 'guest', jsonb_build_object('last_name', 'Portefeuille'))) as res;
select pg_temp.ok(pg_temp.pf('option') - (select o from t_pf0) = 400, 'Portefeuille : option comptée en prévisionnel (2 × 200 € HT)');
update public.reservations set status = 'confirmee' where id = (select res from t_pfr);
select pg_temp.ok(pg_temp.pf('confirme') - (select c from t_pf0) = 400 and pg_temp.pf('option') = (select o from t_pf0), 'Portefeuille : confirmation → passe en confirmé, sans double compte');
create temp table t_pfi as select public.create_invoice_from_reservation((select res from t_pfr)) id;
select public.issue_invoice((select id from t_pfi));
select pg_temp.ok(pg_temp.pf('confirme') = (select c from t_pf0), 'Portefeuille : facturé → sort du confirmé');
select pg_temp.ok((select coalesce(sum(amount_ht), 0) from public.portfolio_lines(extract(year from current_date)::int) where stage = 'realise') > 0, 'Portefeuille : facture émise comptée en réalisé');
create temp table t_pfa as select public.create_credit_note((select id from t_pfi), 'test portefeuille') id;
select public.issue_invoice((select id from t_pfa));
select pg_temp.ok(pg_temp.pf('confirme') - (select c from t_pf0) = 400, 'Portefeuille : facture annulée par avoir → redevient confirmé');
update public.reservations set status = 'annulee', cancelled_at = now() where id = (select res from t_pfr);
select pg_temp.ok(pg_temp.pf('confirme') = (select c from t_pf0), 'Portefeuille : annulation → retirée');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select * from public.portfolio_lines(2027)$$, 'Droit', 'Ménage : pas d''accès au portefeuille');
reset role;

-- ---------------------------------------------------------------------
-- Factures : statut de paiement, envois ; fournisseurs : paiement partiel ; marges
-- ---------------------------------------------------------------------
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select payment_status = 'payee' from public.v_invoice_status where invoice_id = (select id from t_dep)) or
                  (select payment_status in ('emise', 'partielle', 'en_retard', 'envoyee') from public.v_invoice_status where invoice_id = (select id from t_dep)), 'Facture : statut de paiement calculé');
select pg_temp.ok((select payment_status = 'sans_objet' from public.v_invoice_status where invoice_id = (select id from t_pfa)), 'Avoir : sans statut de paiement');
select pg_temp.ok((select payment_status = 'annulee' from public.v_invoice_status where invoice_id = (select id from t_pfi)), 'Facture annulée par avoir : statut « annulée »');
select pg_temp.fails(format('select public.record_invoice_send(%L, ''email'', ''pas-une-adresse'')', (select id from t_dep)), 'invalide', 'Envoi : adresse e-mail vérifiée');
select public.record_invoice_send((select id from t_dep), 'email', 'client@example.com');
select pg_temp.ok((select sent_at is not null from public.invoices where id = (select id from t_dep)) and (select count(*) = 1 from public.invoice_sends where invoice_id = (select id from t_dep)), 'Envoi tracé (date + historique), facture inchangée');
-- fournisseur : paiement partiel puis total, puis décoché
update public.supplier_invoices set amount_paid = 50 where id = '61000000-0000-0000-0000-000000000001';
select pg_temp.ok((select payment_status = 'partielle' and remaining = 70 from public.v_supplier_invoice_status where id = '61000000-0000-0000-0000-000000000001'), 'Fournisseur : paiement partiel 50 / 120');
update public.supplier_invoices set amount_paid = 120 where id = '61000000-0000-0000-0000-000000000001';
select pg_temp.ok((select paid and paid_on is not null from public.supplier_invoices where id = '61000000-0000-0000-0000-000000000001'), 'Fournisseur : réglée en totalité → payée');
update public.supplier_invoices set paid = false where id = '61000000-0000-0000-0000-000000000001';
select pg_temp.ok((select not paid and amount_paid = 0 from public.supplier_invoices where id = '61000000-0000-0000-0000-000000000001'), 'Fournisseur : « payée » décochée → reste dû');
select pg_temp.fails($$update public.supplier_invoices set amount_paid = 500 where id = '61000000-0000-0000-0000-000000000001'$$, 'incohérent', 'Fournisseur : montant réglé > TTC refusé');
-- marge d'un dossier : 2 000 € de CA, 350 + 250 + 100 de coûts → 1 300 €, 65 %
insert into public.events (id, establishment_id, event_type_id, contact_id, title, status, start_at, end_at)
select '52000000-0000-0000-0000-0000000000f1', est, (select id from public.event_types where activity = 'seminaire' limit 1), '50000000-0000-0000-0000-000000000001', 'Séminaire marge', 'confirme',
       (current_date + 90)::timestamptz + interval '9 hours', (current_date + 90)::timestamptz + interval '18 hours' from ctx;
insert into public.event_services (event_id, label, service_date, quantity, unit_price_ht, vat_rate) values ('52000000-0000-0000-0000-0000000000f1', 'Journée d''étude', current_date + 90, 20, 100, 20);
insert into public.event_costs (event_id, kind, label, amount_ht) values
  ('52000000-0000-0000-0000-0000000000f1', 'restauration', 'Traiteur', 350), ('52000000-0000-0000-0000-0000000000f1', 'personnel', 'Extra', 250),
  ('52000000-0000-0000-0000-0000000000f1', 'autre', 'Fleurs', 100);
select pg_temp.ok((select (m->>'ca_ht')::numeric = 2000 and (m->>'couts_directs')::numeric = 700 and (m->>'marge')::numeric = 1300 and (m->>'taux_marge')::numeric = 0.65
                     from (select public.event_margin('52000000-0000-0000-0000-0000000000f1') m) z), 'Marge dossier : 2 000 − 700 = 1 300 €, 65 %');
select pg_temp.ok((select sum(couts_directs) >= 700 from public.activity_margins(extract(year from current_date + 90)::int) where axis = 'seminaires'), 'Marges par activité : coûts du séminaire affectés aux séminaires');
select pg_temp.ok((select count(*) > 0 from public.activity_margins(extract(year from current_date)::int) where axis = 'frais_generaux' or couts_directs > 0 or ca_ht <> 0), 'Marges par activité : calcul de l''année');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select public.event_margin('52000000-0000-0000-0000-0000000000f1')$$, 'Droit', 'Ménage : pas d''accès aux marges');
reset role;

-- ---------- Canaux de vente ----------
reset role;
create temp table cx as select (select id from public.reservation_channels where code = 'booking' limit 1) bk, (select id from public.reservation_channels where code = 'airbnb' limit 1) ab,
  (select count(*)::int from public.rooms where active and sellable) n, current_date + 200 d;
grant select on cx to authenticated;
update public.reservation_channels set units_for_sale = least(3, (select n from cx)) where code = 'booking';
update public.reservation_channels set units_for_sale = (select n from cx), whole_property = true where code = 'airbnb';
delete from public.channel_night_status;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
create temp table msg (k text, id uuid); 
with i as (insert into public.channel_messages (establishment_id, channel_id, external_ref, last_name, arrival_date, departure_date, total_ttc)
  select ctx.est, cx.bk, 'BK-1', 'Voyageur', cx.d, cx.d + 2, 340 from ctx, cx returning id) insert into msg select 'a', id from i;
select pg_temp.ok((select (b->'reception'->>'pending')::int = 1 from (select public.channel_board() b) z), 'Canaux : réservation reçue → voyant réception');
select pg_temp.fails($$insert into public.channel_messages (establishment_id, channel_id, external_ref, last_name, arrival_date, departure_date) select ctx.est, cx.bk, 'BK-1', 'Double', cx.d, cx.d + 1 from ctx, cx$$, 'duplicate', 'Canaux : même référence refusée');
select pg_temp.ok((public.integrate_channel_message((select id from msg where k = 'a'), (select id from public.rooms where active and sellable order by sort_order, id limit 1))->>'ok')::boolean, 'Canaux : intégration dans le PMS');
select pg_temp.ok((select r.status = 'confirmee' and r.channel_id = cx.bk and rr.nightly_rate_ttc = 170 and r.booking_conditions like 'Paiement encaissé%' from public.channel_messages m join public.reservations r on r.id = m.reservation_id join public.reservation_rooms rr on rr.reservation_id = r.id, cx where m.external_ref = 'BK-1'), 'Canaux : canal, prix et conditions de paiement repris');
select pg_temp.fails($$select public.integrate_channel_message((select id from msg where k = 'a'), (select id from public.rooms where active limit 1))$$, 'déjà été traitée', 'Canaux : pas de double intégration');
select pg_temp.ok((select count(*) = 1 from public.channel_board() b, jsonb_array_elements(b->'actions') a, cx where a->>'channel_id' = cx.ab::text and a->>'from_date' = cx.d::text and a->>'to_date' = (cx.d + 1)::text and a->>'action' = 'fermer'), 'Canaux : une suite vendue sur Booking → château à fermer sur Airbnb');
select pg_temp.ok((select b->'envoi'->>'color' = 'rouge' from (select public.channel_board() b) z), 'Canaux : flèche envoi rouge');
-- même suite, mêmes dates : rejet avec motif, sans créer de réservation
with i as (insert into public.channel_messages (establishment_id, channel_id, external_ref, last_name, arrival_date, departure_date)
  select ctx.est, cx.ab, 'AB-1', 'Conflit', cx.d, cx.d + 1 from ctx, cx returning id) insert into msg select 'b', id from i;
select pg_temp.ok(not (public.integrate_channel_message((select id from msg where k = 'b'), (select id from public.rooms where active and sellable order by sort_order, id limit 1))->>'ok')::boolean, 'Canaux : suite occupée → rejet');
select pg_temp.ok((select status = 'rejete' and error_message like 'Conflit%' and reservation_id is null from public.channel_messages where external_ref = 'AB-1') and not exists (select 1 from public.reservations where external_ref = 'AB-1'), 'Canaux : motif du rejet conservé, rien créé');
select pg_temp.ok((select b->'reception'->>'color' = 'rouge' from (select public.channel_board() b) z), 'Canaux : flèche réception rouge sur rejet');
select public.confirm_channel_nights(cx.ab, cx.d, cx.d + 1) from cx;
select pg_temp.ok((select count(*) = 0 from public.channel_board() b, jsonb_array_elements(b->'actions') a, cx where a->>'channel_id' = cx.ab::text and a->>'from_date' = cx.d::text), 'Canaux : dates fermées confirmées → plus rien à faire');
update public.reservations set status = 'annulee' where external_ref = 'BK-1';
select pg_temp.ok((select count(*) = 1 from public.channel_board() b, jsonb_array_elements(b->'actions') a, cx where a->>'channel_id' = cx.ab::text and a->>'from_date' = cx.d::text and a->>'action' = 'rouvrir'), 'Canaux : annulation → dates à rouvrir');
select public.confirm_channel_nights(cx.ab, cx.d, cx.d + 1) from cx;
select pg_temp.ok((select count(*) = 0 from public.channel_night_status s, cx where s.channel_id = cx.ab), 'Canaux : réouverture confirmée');
select public.set_channel_off_sale(cx.bk, cx.d, cx.d + 5, true) from cx;
select pg_temp.ok((select count(*) = 0 from public.channel_board() b, jsonb_array_elements(b->'actions') a, cx where a->>'channel_id' = cx.bk::text and a->>'from_date' between cx.d::text and (cx.d + 5)::text), 'Canaux : période hors vente → aucune action demandée');
-- Tarifs et disponibilités
reset role;
create temp table rx as select (select id from public.rate_plans order by code limit 1) as plan, (select room_type_id from public.rooms where active and sellable order by sort_order, id limit 1) as typ, current_date + 200 as d;
grant select on rx to authenticated;
insert into public.room_rates (rate_plan_id, room_type_id, stay_date, price_ttc) select plan, typ, d + g, 170 from rx, generate_series(0, 2) g
  on conflict (rate_plan_id, room_type_id, stay_date) do update set price_ttc = 170, min_stay = null, closed = false;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create function pg_temp.todo(c uuid) returns int language sql as $$ select count(*)::int from rx, jsonb_array_elements(public.rate_board(rx.typ, rx.d, rx.d + 2)->'channels') ch, jsonb_array_elements(ch->'todo') t where ch->>'id' = c::text and (t->>'stay_date')::date between rx.d and rx.d + 2 $$;
select pg_temp.ok(pg_temp.todo(cx.ab) = 0, 'Tarifs : canal sans tarif choisi → rien à reporter') from cx;
select public.set_channel_rate_plan(cx.ab, rx.plan) from cx, rx;
select pg_temp.ok(pg_temp.todo(cx.ab) = 3, 'Tarifs : tarif choisi → prix à reporter') from cx;
select pg_temp.ok((public.channel_board()->'envoi'->>'to_price')::int >= 3, 'Tarifs : comptés dans la flèche envoi');
select pg_temp.ok(public.confirm_channel_rates(cx.ab, rx.typ, rx.d, rx.d + 2) = 3, 'Tarifs : confirmation enregistrée') from cx, rx;
select pg_temp.ok(pg_temp.todo(cx.ab) = 0, 'Tarifs : après confirmation → plus rien à reporter') from cx;
reset role;
update public.room_rates r set price_ttc = 190 from rx where r.rate_plan_id = rx.plan and r.room_type_id = rx.typ and r.stay_date = rx.d;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok(pg_temp.todo(cx.ab) = 1, 'Tarifs : un prix changé → une nuit à reporter') from cx;
reset role;
update public.room_rates r set min_stay = 2 from rx where r.rate_plan_id = rx.plan and r.room_type_id = rx.typ and r.stay_date = rx.d + 1;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok(pg_temp.todo(cx.ab) = 2, 'Tarifs : un séjour minimum changé → à reporter aussi') from cx;
select public.set_channel_off_sale(cx.ab, rx.d, rx.d + 1, true) from cx, rx;
select pg_temp.ok(pg_temp.todo(cx.ab) = 0, 'Tarifs : nuits hors vente → rien à reporter') from cx;
select pg_temp.ok((select (n->>'total')::int >= (n->>'free')::int and (n->>'free')::int >= 0 from rx, jsonb_array_elements(public.rate_board(rx.typ, rx.d, rx.d)->'nights') n), 'Tarifs : suites libres calculées');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select public.rate_board((select typ from rx), current_date, current_date)$$, 'Droit', 'Tarifs : ménage sans accès');
select pg_temp.fails($$select public.confirm_channel_rates((select ab from cx), (select typ from rx), current_date, current_date)$$, 'Droit', 'Tarifs : ménage ne confirme pas');
select pg_temp.fails($$select public.channel_rate_nights((select ab from cx), current_date, current_date)$$, 'permission', 'Tarifs : fonction interne non exposée');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select public.channel_board()$$, 'Droit', 'Ménage : pas d''accès aux canaux');
select pg_temp.fails($$select public.channel_nights((select bk from cx), current_date, current_date)$$, 'permission', 'Canaux : fonction interne non exposée');
reset role;
-- Notes multiples, transferts et changement de chambre
reset role;
insert into public.rooms (establishment_id, room_type_id, number, name, sort_order) select r.establishment_id, r.room_type_id, 'T' || g, 'Test ' || g, 900 + g from (select * from public.rooms where active limit 1) r, generate_series(1, 4) g;
insert into public.room_status (room_id) select id from public.rooms r where number like 'T_' and not exists (select 1 from public.room_status s where s.room_id = r.id);
create temp table rm as select row_number() over (order by sort_order, id) n, id from public.rooms where active and sellable and number like 'T_'
  and not exists (select 1 from public.room_allocations a where a.room_id = rooms.id and a.period && daterange(current_date, current_date + 12));
grant select on rm to authenticated;
select pg_temp.ok((select count(*) >= 4 from rm), 'Séjour : chambres libres pour le test');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create function pg_temp.resa(nom text, ch bigint, nuits int, prix numeric, st text) returns uuid language sql as $$ select public.save_reservation(jsonb_build_object('establishment_id', (select id from public.establishments limit 1), 'guest', jsonb_build_object('last_name', nom), 'channel_id', (select id from public.reservation_channels where code = 'direct' limit 1),
  'status', st, 'arrival_date', current_date, 'departure_date', current_date + nuits, 'adults', 1, 'children', 0, 'room_type_id', (select room_type_id from public.rooms where id = (select id from rm where n = ch)), 'room_id', (select id from rm where n = ch), 'nightly_rate_ttc', prix)) $$;
create temp table sj as select pg_temp.resa('Alpha', 1, 4, 170, 'en_sejour') as a, pg_temp.resa('Beta', 2, 4, 150, 'confirmee') as b;
delete from public.reservation_charges where reservation_id in (select a from sj union select b from sj);
insert into public.reservation_charges (reservation_id, label, nature, quantity, unit_price_ttc, vat_rate) select a, 'Dîner', 'restauration'::public.revenue_nature, 1, 91, 10 from sj union all select a, 'Champagne', 'boissons'::public.revenue_nature, 1, 60, 20 from sj;
create temp table fo as select public.save_folio(a, null, 'Société', '{"kind":"societe","name":"Payeur SA"}') as soc from sj;
select pg_temp.ok((select count(*) = 1 from public.reservation_folios f join public.companies c on c.id = f.company_id where c.name = 'Payeur SA' and f.position = 2), 'Notes : note au nom d''une société');
-- trois nuits sur la société, dont deux qui ne se suivent pas
select public.move_account_lines(a, (select jsonb_agg(jsonb_build_object('t', 'nuit', 'id', n.reservation_room_id, 'date', n.stay_date)) from public.reservation_room_nights n join public.reservation_rooms rr on rr.id = n.reservation_room_id where rr.reservation_id = a and n.stay_date in (current_date, current_date + 1, current_date + 3)), soc) from sj, fo;
select public.split_charge((select id from public.reservation_charges where label = 'Dîner' and reservation_id = a), 2) from sj;
select pg_temp.ok((select count(*) = 2 and sum(round(quantity * unit_price_ttc, 2)) = 91 from public.reservation_charges, sj where reservation_id = a and label like 'Dîner (part%'), 'Notes : extra partagé sans perdre un centime');
select public.move_account_lines(a, (select jsonb_build_array(jsonb_build_object('t', 'extra', 'id', id)) from public.reservation_charges where reservation_id = a and label = 'Champagne'), null, b) from sj;
select pg_temp.ok((select reservation_id = b and transferred_from = a from public.reservation_charges, sj where label = 'Champagne'), 'Notes : extra transféré à un autre séjour');
select pg_temp.fails($$select public.move_account_lines(a, '[{"t":"nuit","id":"00000000-0000-0000-0000-000000000000","date":"2027-01-01"}]', null, b) from sj$$, 'Seuls les extras', 'Notes : les nuits ne changent pas de séjour');
create temp table fi as select public.create_invoice_from_reservation(a, soc) as i from sj, fo;
select pg_temp.ok((select i.total_ttc = 510 and i.company_id is not null and i.guest_id is null and (select count(*) = 2 from public.invoice_items x where x.invoice_id = i.id) from public.invoices i join fi on fi.i = i.id), 'Notes : facture société, nuits séparées bien décrites');
select pg_temp.fails($$select public.create_invoice_from_reservation(a, soc) from sj, fo$$, 'Rien à facturer', 'Notes : pas de double facturation');
select pg_temp.fails($$select public.move_account_lines(a, (select jsonb_agg(jsonb_build_object('t', 'nuit', 'id', n.reservation_room_id, 'date', n.stay_date)) from public.reservation_room_nights n where invoiced_in is not null and stay_date = current_date), null) from sj$$, 'déjà facturée', 'Notes : une nuit facturée ne bouge plus');
select pg_temp.fails($$select public.delete_folio(soc) from fo$$, 'pas vide', 'Notes : note non vide conservée');
create temp table fp as select public.create_invoice_from_reservation(a) as i from sj;
select pg_temp.ok((select i.total_ttc = 170 + 91 and i.guest_id is not null and i.company_id is null from public.invoices i join fp on fp.i = i.id), 'Notes : la note principale prend le reste');
select public.issue_invoice(i) from fi; select public.issue_invoice(i) from fp;
insert into public.payments (establishment_id, method_id, amount, reservation_id, folio_id) select (select id from public.establishments limit 1), (select id from public.payment_methods where active limit 1), 510, a, soc from sj, fo;
select pg_temp.ok((select v.payment_status = 'payee' from public.v_invoice_status v join fi on fi.i = v.invoice_id) and (select v.paid = 0 from public.v_invoice_status v join fp on fp.i = v.invoice_id), 'Notes : le règlement de la société ne paie que sa facture');
-- avoir : tout redevient facturable
create temp table av as select public.create_credit_note(i, 'Erreur') as i from fp; select public.issue_invoice(i) from av;
select pg_temp.ok((select count(*) = 0 from public.reservation_charges, sj where reservation_id = a and invoiced_in is not null), 'Avoir : extras et nuits redeviennent facturables');
create temp table br as select public.create_invoice_from_reservation(a) as i from sj;
select pg_temp.ok((select i.total_ttc = 261 from public.invoices i join br on br.i = i.id), 'Avoir : nouvelle facture complète');
select public.discard_draft_invoice(i) from br;
select pg_temp.ok((select not exists (select 1 from public.invoices i join br on br.i = i.id)) and (select count(*) = 1 from public.reservation_room_nights n join public.reservation_rooms rr on rr.id = n.reservation_room_id, sj where rr.reservation_id = a and n.invoiced_in is null), 'Brouillon annulé : lignes libérées');
-- changement de chambre immédiat, avec des nuits déjà facturées
select pg_temp.fails($$select public.change_room(a, current_date + 1, (select id from rm where n = 2)) from sj$$, 'Conflit', 'Chambre : occupée → refus');
select pg_temp.ok((select count(*) = 1 from public.reservation_rooms, sj where reservation_id = a), 'Chambre : rien ne change après un refus');
select pg_temp.fails($$select public.change_room(a, current_date + 1, (select id from rm where n = 3), 200) from sj$$, 'déjà facturées', 'Chambre : prix figé si nuits facturées');
create temp table mv as select public.change_room(a, current_date + 2, (select id from rm where n = 3), null, 'Climatisation') as r from sj;
select pg_temp.ok((select count(*) = 2 and min(departure_date) = current_date + 2 and max(departure_date) = current_date + 4 from public.reservation_rooms, sj where reservation_id = a)
  and (select count(*) = 4 and sum(rate_ttc) = 680 and count(*) filter (where invoiced_in is not null) = 3 and count(*) filter (where folio_id is not null) = 3 from public.reservation_room_nights n join public.reservation_rooms rr on rr.id = n.reservation_room_id, sj where rr.reservation_id = a), 'Chambre : changement prévu, prix, notes et factures conservés');
select pg_temp.ok((select s.occupied from public.room_status s join rm on rm.id = s.room_id where n = 1) and not (select s.occupied from public.room_status s join rm on rm.id = s.room_id where n = 3), 'Chambre : rien ne bouge avant le jour prévu');
select pg_temp.fails($$select public.confirm_room_move((r->>'id')::uuid) from mv$$, 'prévu le', 'Chambre : pas de confirmation anticipée');
select pg_temp.fails($$select public.save_reservation(jsonb_build_object('id', a, 'establishment_id', (select id from public.establishments limit 1), 'guest_id', (select guest_id from public.reservations where id = a), 'channel_id', (select id from public.reservation_channels where code = 'direct' limit 1), 'status', 'en_sejour', 'arrival_date', current_date, 'departure_date', current_date + 2, 'adults', 1, 'room_type_id', (select room_type_id from public.rooms limit 1))) from sj$$, 'annulez-le', 'Chambre : raccourcir le séjour exige d''annuler le changement');
select public.save_reservation(jsonb_build_object('id', a, 'establishment_id', (select id from public.establishments limit 1), 'guest_id', (select guest_id from public.reservations where id = a), 'channel_id', (select id from public.reservation_channels where code = 'direct' limit 1), 'status', 'en_sejour', 'arrival_date', current_date, 'departure_date', current_date + 5, 'adults', 1, 'nightly_rate_ttc', 0, 'room_type_id', (select room_type_id from public.rooms limit 1), 'room_id', (select id from rm where n = 1))) from sj;
select pg_temp.ok((select count(*) = 5 and sum(rate_ttc) = 850 from public.reservation_room_nights n join public.reservation_rooms rr on rr.id = n.reservation_room_id, sj where rr.reservation_id = a) and (select count(distinct room_id) = 2 from public.reservation_rooms, sj where reservation_id = a), 'Chambre : prolonger garde les deux chambres et les prix');
create temp table du as select public.duplicate_reservation(a) as i from sj;
select pg_temp.ok((select count(*) = 1 and min(departure_date - arrival_date) = 5 from public.reservation_rooms where reservation_id = (select i from du)), 'Chambre : une copie ne reprend pas le changement de chambre');
select public.cancel_room_move((r->>'id')::uuid) from mv;
select pg_temp.ok((select count(*) = 1 and max(departure_date) = current_date + 5 from public.reservation_rooms, sj where reservation_id = a) and (select count(*) = 5 and count(*) filter (where invoiced_in is not null) = 3 from public.reservation_room_nights n join public.reservation_rooms rr on rr.id = n.reservation_room_id, sj where rr.reservation_id = a), 'Chambre : changement annulé, tout revient en place');
-- client en séjour : changement tout de suite, le ménage est prévenu
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table mw as select public.change_room(a, current_date, (select id from rm where n = 4)) as r from sj;
select pg_temp.ok((select (r->>'now')::boolean from mw) and (select s.occupied from public.room_status s join rm on rm.id = s.room_id where n = 4) and not (select s.occupied from public.room_status s join rm on rm.id = s.room_id where n = 1)
  and exists (select 1 from public.housekeeping_tasks h join rm on rm.id = h.room_id where n = 1 and h.task_date = current_date and h.kind = 'depart'), 'Chambre : changement immédiat, ménage demandé');
update public.reservations set status = 'terminee' where id = (select a from sj);
select pg_temp.ok(not (select s.occupied from public.room_status s join rm on rm.id = s.room_id where n = 4), 'Chambre : départ de la bonne chambre');
select pg_temp.ok(jsonb_array_length(public.reservation_account(a)->'lines') = 7 and jsonb_array_length(public.reservation_account(a)->'folios') = 1, 'Compte du séjour : lecture complète') from sj;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select public.reservation_account(a) from sj$$, 'Droit', 'Compte du séjour : ménage sans accès');
select pg_temp.fails($$select public.change_room(b, current_date, (select id from rm where n = 3)) from sj$$, 'Droit', 'Chambre : ménage sans accès');
reset role;
-- Budget, projection et charges du mois
reset role;
create temp table bg as select extract(year from current_date)::int + 3 as y, (select id from public.establishments limit 1) as est,
  (select id from public.expense_categories where code = 'PDJ' limit 1) as pdj, (select id from public.expense_categories where code = 'MKT' limit 1) as mkt;
grant select on bg to authenticated;
insert into public.budgets (establishment_id, year, version, line_kind, line_code, label, annual_amount_ht, reference_previous_year)
  select est, y, 'budget', k, c, c, a, r from bg, (values ('revenu', 'ca_restauration', 12000, 9000), ('revenu', 'ca_boissons', 1200, 1000), ('revenu', 'autres_revenus', 600, null), ('charge', 'PDJ', 1200, 1100), ('charge', 'MKT', 2400, 2000)) v(k, c, a, r);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.spread_budget(b.id) from public.budgets b, bg where b.year = bg.y;
create function pg_temp.bb(p_code text, p_key text, p_m int) returns numeric language sql as $$ select (r->p_key->>(p_m - 1))::numeric from jsonb_array_elements(public.budget_board((select y from bg))->'rows') r where r->>'code' = p_code $$;
grant execute on all functions in schema pg_temp to authenticated;
select pg_temp.ok(pg_temp.bb('restauration', 'budget', 5) = 1100 and pg_temp.bb('annexes', 'budget', 5) = 50, 'Budget : boissons avec la restauration, autres revenus repris');
select pg_temp.ok((select (r->>'prev_estimate')::numeric = 10000 from jsonb_array_elements(public.budget_board((select y from bg))->'rows') r where r->>'code' = 'restauration') and (public.budget_board((select y from bg))->>'previous_is_estimate')::boolean, 'Budget : année précédente estimée');
select public.save_month_charges(est, make_date(y, 5, 1), jsonb_build_array(jsonb_build_object('category_id', pdj, 'amount', 60), jsonb_build_object('category_id', mkt, 'amount', 250)), false) from bg;
select pg_temp.ok(pg_temp.bb('PDJ', 'reel', 5) = 60 and pg_temp.bb('PDJ', 'projection', 5) = 100 and pg_temp.bb('MKT', 'projection', 5) = 250, 'Charges : mois incomplet → le budget reste un minimum');
select public.save_month_charges(est, make_date(y, 5, 1), jsonb_build_array(jsonb_build_object('category_id', pdj, 'amount', 70), jsonb_build_object('category_id', mkt, 'amount', null)), true) from bg;
select pg_temp.ok(pg_temp.bb('PDJ', 'projection', 5) = 70 and pg_temp.bb('MKT', 'projection', 5) = 0 and (select count(*) = 1 from public.financial_entries, bg where month = make_date(y, 5, 1)) and (public.budget_board((select y from bg))->'done') = '[5]', 'Charges : mois complet → la projection prend le réel, sans doublon');
insert into public.financial_entries (establishment_id, month, direction, category_id, amount_ht, label) select est, make_date(y, 5, 1), 'charge', pdj, 30, 'Autre' from bg;
select pg_temp.ok(pg_temp.bb('PDJ', 'reel', 5) = 100, 'Charges : la saisie du mois s''ajoute aux autres écritures');
insert into public.financial_entries (establishment_id, month, direction, revenue_nature, amount_ht, label) select est, make_date(y, 6, 1), 'revenu', 'restauration', 5000, 'Hors logiciel' from bg;
select pg_temp.ok(pg_temp.bb('restauration', 'reel', 6) = 5000 and pg_temp.bb('restauration', 'projection', 6) = 5000 and pg_temp.bb('restauration', 'projection', 7) = 1100, 'Budget : revenu saisi à la main compté, budget gardé pour les mois à venir');
-- mois passé : la projection est le réel, même sous le budget
insert into public.budgets (establishment_id, year, version, line_kind, line_code, label, annual_amount_ht) select est, y - 5, 'budget', 'revenu', 'ca_restauration', 'x', 1200 from bg;
select public.spread_budget(b.id) from public.budgets b, bg where b.year = bg.y - 5;
select pg_temp.ok((select sum(v::numeric) = 0 from jsonb_array_elements(public.budget_board((select y - 5 from bg))->'rows') r, jsonb_array_elements_text(r->'projection') v where r->>'code' = 'restauration'), 'Budget : mois passés → projection = réel');
-- séjour facturé en partie : l'autre note reste dans le confirmé
reset role; insert into public.rooms (establishment_id, room_type_id, number, name, sort_order) select establishment_id, room_type_id, 'BUD', 'Budget', 990 from public.rooms where active limit 1;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table br2 as select public.save_reservation(jsonb_build_object('establishment_id', est, 'guest', jsonb_build_object('last_name', 'Partiel'), 'channel_id', (select id from public.reservation_channels where code = 'direct' limit 1), 'status', 'confirmee', 'arrival_date', make_date(y, 3, 10), 'departure_date', make_date(y, 3, 14), 'adults', 1, 'room_type_id', (select room_type_id from public.rooms where number = 'BUD'), 'room_id', (select id from public.rooms where number = 'BUD'), 'nightly_rate_ttc', 110)) r from bg;
create temp table bf2 as select public.save_folio(r, null, 'Société', '{"kind":"societe","name":"Partielle SA"}') f from br2;
select public.move_account_lines(r, (select jsonb_agg(jsonb_build_object('t', 'nuit', 'id', n.reservation_room_id, 'date', n.stay_date)) from public.reservation_room_nights n join public.reservation_rooms rr on rr.id = n.reservation_room_id where rr.reservation_id = r and n.stay_date < make_date((select y from bg), 3, 12)), f) from br2, bf2;
create temp table bi2 as select public.create_invoice_from_reservation(r, f) i from br2, bf2;
select pg_temp.ok(pg_temp.bb('hebergement', 'confirme', 3) = 400, 'Portefeuille : un brouillon de facture ne sort rien du confirmé');
select public.issue_invoice(i) from bi2;
select pg_temp.ok(pg_temp.bb('hebergement', 'confirme', 3) = 200, 'Portefeuille : une note facturée, l''autre reste confirmée');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.fails($$select public.save_month_charges(est, make_date(y, 5, 1), '[]', true) from bg$$, 'Droit', 'Charges : réception sans accès');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select public.budget_board(2027)$$, 'Droit', 'Budget : ménage sans accès');
reset role;
-- Nature des prestations : les repas d'un séminaire vont en restauration
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table ns as select e.id ev, extract(year from e.start_at)::int y, date_trunc('month', e.start_at)::date m from public.events e join public.event_types t on t.id = e.event_type_id
  where t.activity = 'seminaire' and e.status in ('demande', 'option') and not exists (select 1 from public.quotes q where q.event_id = e.id) order by e.start_at limit 1;
select pg_temp.ok((select count(*) = 1 from ns), 'Nature : dossier de séminaire pour le test');
create function pg_temp.na(p_axis text, p_stage text) returns numeric language sql as $$ select coalesce(sum(amount_ht), 0) from ns, public.portfolio_lines(ns.y) l where l.axis = p_axis and l.stage = p_stage and l.month = ns.m $$;
grant execute on all functions in schema pg_temp to authenticated;
delete from public.event_services where event_id = (select ev from ns);
create temp table n0 as select pg_temp.na('restauration', 'option') r, pg_temp.na('seminaires', 'option') s;
create temp table nq as select public.create_quote_from_event(ev) q from ns;
insert into public.quote_items (quote_id, label, nature, quantity, unit_price_ht, vat_rate) select q, 'Dîner au château', 'restauration'::public.revenue_nature, 10, 80, 10 from nq union all select q, 'Privatisation soirée', 'privatisation'::public.revenue_nature, 1, 3000, 20 from nq;
select public.mark_quote_sent(q) from nq;
select pg_temp.ok(pg_temp.na('restauration', 'option') - (select r from n0) = 800 and pg_temp.na('seminaires', 'option') - (select s from n0) = 3000, 'Nature : devis envoyé réparti entre restauration et séminaires');
insert into public.event_services (event_id, label, quantity, unit_price_ht, vat_rate) select ev, ' dîner au Château', 10, 80, 10 from ns union all select ev, 'Privatisation soirée', 1, 3000, 20 from ns;
select pg_temp.ok((select string_agg(nature::text, ',' order by nature::text) = 'privatisation,restauration' from public.event_services where event_id = (select ev from ns)), 'Nature : reprise du devis du dossier');
select pg_temp.ok(pg_temp.na('restauration', 'option') - (select r from n0) = 800 and pg_temp.na('seminaires', 'option') - (select s from n0) = 3000, 'Nature : prestations réparties de la même façon, sans double compte');
reset role;
-- Facture électronique
select pg_temp.ok(public.valid_siret('94914472900025') and public.valid_siret('949144729') and not public.valid_siret('94914472900026') and not public.valid_siret('123') and public.fr_vat('949144729') = 'FR72949144729' and public.fr_vat('898544408') = 'FR35898544408', 'SIRET : clé de contrôle et numéro de TVA');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table fe as select (select id from public.establishments limit 1) est, null::uuid co, null::uuid inv, null::uuid b2c;
select pg_temp.fails($$insert into public.companies (establishment_id, name, siret) select est, 'Fausse', '12345678901234' from fe$$, 'pas valide', 'SIRET : faux numéro refusé');
with c as (insert into public.companies (establishment_id, name, siret, vat_number) select est, 'Electronique SA', '898 544 408 00013', 'fr 35 898 544 408' from fe returning id) update fe set co = (select id from c);
select pg_temp.ok((select siret = '89854440800013' and vat_number = 'FR35898544408' and country = 'FR' from public.companies, fe where id = co), 'Société : numéros nettoyés');
with i as (insert into public.invoices (establishment_id, kind, activity, company_id) select est, 'facture', 'seminaire', co from fe returning id) update fe set inv = (select id from i);
insert into public.invoice_items (invoice_id, label, nature, quantity, unit_price_ht, vat_rate) select inv, 'Séminaire', 'location_espace', 1, 1000, 20 from fe;
select pg_temp.ok((select public.invoice_missing(inv) = array['l''adresse de la société'] from fe), 'Facture : données manquantes signalées');
select pg_temp.fails($$select public.set_einvoice_status(inv, 'deposee') from fe$$, 'émise', 'Facture : un brouillon ne se dépose pas');
update public.companies set address_line = '1 rue du Test', postal_code = '33000', city = 'Bordeaux' where id = (select co from fe);
select public.issue_invoice(inv) from fe;
select pg_temp.ok((select public.invoice_missing(inv) = '{}' from fe) and (select customer_snapshot->>'type' = 'societe' and customer_snapshot->>'siret' = '89854440800013' and seller_snapshot->>'siret' = '94914472900025' and (seller_snapshot->>'debits') = 'false' from public.invoices, fe where id = inv), 'Facture : identités figées à l''émission');
select public.set_einvoice_status(inv, 'deposee', 'Plateforme test', 'R1') from fe;
select pg_temp.ok((select einvoice_status = 'deposee' and einvoice_platform = 'Plateforme test' from public.invoices, fe where id = inv), 'Facture : dépôt suivi');
create temp table er0 as select coalesce(sum((v->>'ht')::numeric), 0) ht from jsonb_array_elements(public.ereporting(current_date, current_date)->'ventes') v;
with i as (insert into public.invoices (establishment_id, kind, activity, guest_id) select est, 'facture', 'hebergement', (select id from public.guests limit 1) from fe returning id) update fe set b2c = (select id from i);
insert into public.invoice_items (invoice_id, label, nature, quantity, unit_price_ht, vat_rate) select b2c, 'Nuit', 'hebergement', 1, 200, 10 from fe;
select public.issue_invoice(b2c) from fe;
select pg_temp.ok((select coalesce(sum((v->>'ht')::numeric), 0) - (select ht from er0) = 200 from jsonb_array_elements(public.ereporting(current_date, current_date)->'ventes') v), 'Relevé : ventes aux particuliers, sans les factures de sociétés');
select pg_temp.fails($$select public.set_einvoice_status(b2c, 'deposee') from fe$$, 'particulier', 'Facture : particulier hors plateforme');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.fails($$select public.ereporting(current_date, current_date)$$, 'Droit', 'Relevé : ménage sans accès');
reset role;
update public.establishments set siret = null;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table fx as select id from public.invoices where status = 'brouillon' and kind = 'facture' and exists (select 1 from public.invoice_items x where x.invoice_id = invoices.id) limit 1;
select case when exists (select 1 from fx) then pg_temp.fails($$select public.issue_invoice(id) from fx$$, 'SIRET du château', 'Facture : pas d''émission sans SIRET du château') end;
reset role;
update public.establishments set siret = '94914472900025';
-- Formulaire du site
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.fails($$select public.submit_lead('{}'::jsonb, 'x')$$, 'permission', 'Formulaire : réservé au serveur');
reset role;
create function pg_temp.lead(j jsonb, ip text) returns text language sql as $$ select coalesce(r->>'reason', r->>'ok') from (select public.submit_lead('{"kind":"mariage","first_name":"Léa","last_name":"Exemple","email":"lea.form@exemple.fr","phone":"06","date":"","date_alt":"","guests":"","message":"","company":"","flexible":false,"rooms":true}'::jsonb || j, ip) r) x $$;
select pg_temp.ok(pg_temp.lead(jsonb_build_object('date', (current_date + 300)::text, 'guests', '90', 'message', 'Bonjour'), 'a') = 'true', 'Formulaire : demande reçue');
select pg_temp.ok((select l.stage = 'demande_recue' and l.title = 'Mariage – Léa Exemple' and l.guests_count = 90 and l.desired_date = current_date + 300 and l.next_action_at is not null and l.needs like '%hébergement%Bonjour' and c.category = 'prospect_mariage' and c.source = 'Site internet'
  from public.leads l join public.contacts c on c.id = l.contact_id where c.email = 'lea.form@exemple.fr'), 'Formulaire : demande et contact bien remplis');
select pg_temp.ok(exists (select 1 from public.notifications where kind = 'demande_site'), 'Formulaire : équipe prévenue');
select pg_temp.lead(jsonb_build_object('date', (current_date + 300)::text), 'a');
select pg_temp.ok(pg_temp.lead('{"kind":"soiree","email":"LEA.form@exemple.fr","company":"Fictive SA","last_name":"Autre"}', 'a') = 'true', 'Formulaire : deuxième projet du même contact');
select pg_temp.ok((select count(*) = 2 and count(distinct contact_id) = 1 from public.leads where contact_id in (select id from public.contacts where lower(email) = 'lea.form@exemple.fr')) and (select last_name = 'Exemple' from public.contacts where email = 'lea.form@exemple.fr'), 'Formulaire : pas de doublon, fiche existante intacte');
select pg_temp.ok(pg_temp.lead('{"email":"nul"}', 'b') = 'champs' and pg_temp.lead('{"date":"2020-01-01"}', 'b') = 'champs' and pg_temp.lead('{"date":"pas une date"}', 'b') = 'champs' and pg_temp.lead('{"guests":"-3"}', 'b') = 'champs' and pg_temp.lead('{"kind":"autre"}', 'b') = 'champs', 'Formulaire : valeurs fausses refusées');
select pg_temp.lead(jsonb_build_object('email', 'x' || g || '@exemple.fr'), 'c') from generate_series(1, 5) g;
select pg_temp.ok(pg_temp.lead('{"email":"x6@exemple.fr"}', 'c') = 'trop' and pg_temp.lead('{"email":"x7@exemple.fr"}', 'd') = 'true', 'Formulaire : envois répétés bloqués, les autres passent');
-- Modèles de devis
create temp table tx as select (select id from public.establishments limit 1) as est;
with t as (insert into public.quote_templates (establishment_id, name, activity, intro_text, deposit_pct, validity_days, photo_paths) select est, 'Test', 'seminaire', 'Bonjour', 40, 10, array['devis/a.jpg'] from tx returning id)
insert into public.quote_template_items (template_id, section, label, nature, per_person, quantity, unit_price_ht, vat_rate, sort_order)
select id, 'Location', 'Salle', 'location_espace'::public.revenue_nature, false, 1, 1000, 20, 1 from t union all select id, 'Restauration', 'Repas', 'restauration', true, 1, 35, 10, 2 from t;
create temp table te as select (select id from public.quote_templates where name = 'Test') as tpl,
  (select e.id from public.events e where status in ('demande','option','confirme') and not exists (select 1 from public.event_services s where s.event_id = e.id) limit 1) as ev;
insert into public.events (establishment_id, event_type_id, contact_id, title, status, start_at, end_at)
  select tx.est, (select id from public.event_types limit 1), (select id from public.contacts where anonymized_at is null limit 1), 'Dossier modèle', 'demande', now() + interval '500 days', now() + interval '501 days' from tx;
update te set ev = (select id from public.events where title = 'Dossier modèle');
grant select on te to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.fails($$select public.create_quote_from_template(ev, tpl) from te$$, 'participants', 'Modèles : nombre de participants exigé');
create temp table tq as select public.create_quote_from_template(ev, tpl, 50) as id from te;
select pg_temp.ok((select q.total_ht = 2750 and q.total_ttc = 3125 and q.deposit_pct = 40 and q.valid_until = current_date + 10 and q.photo_paths = array['devis/a.jpg'] and q.origin = 'pms' from public.quotes q join tq using (id)), 'Modèles : lignes par personne, totaux, acompte, validité et photos');
select pg_temp.ok((select count(*) = 2 from public.event_services s join te on te.ev = s.event_id), 'Modèles : prestations du dossier remplies');
select public.create_quote_from_template(ev, tpl, 60) from te;
select pg_temp.ok((select count(*) = 2 from public.event_services s join te on te.ev = s.event_id), 'Modèles : prestations existantes conservées');
select pg_temp.ok(public.mark_quote_sent(id) like 'DGA-%', 'Modèles : numéro propre au PMS') from tq;
create temp table tr as select public.revise_quote(id) as id from tq;
select pg_temp.ok((select photo_paths = array['devis/a.jpg'] from public.quotes join tr using (id)), 'Modèles : photos gardées dans la nouvelle version');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.ok((select count(*) = 0 from public.quote_templates), 'Modèles : invisibles pour le ménage');
select pg_temp.fails($$select public.create_quote_from_template(ev, tpl, 5) from te$$, 'Droit', 'Modèles : création refusée au ménage');
reset role;
-- Acceptation en ligne
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.event_space_bookings (event_id, space_id, usage, slot, firm) select te.ev, (select id from public.event_spaces order by sort_order, id limit 1), 'evenement', tstzrange(now() + interval '500 days', now() + interval '501 days'), false from te;
create temp table lk as select public.mark_quote_sent(id) as num, id as q, null::text as tok from tr;
update lk set tok = public.create_quote_link(q);
select pg_temp.ok((select length(tok) = 64 from lk), 'En ligne : lien créé');
select pg_temp.fails($$select * from public.quote_links$$, 'permission', 'En ligne : jetons illisibles dans l''application');
select pg_temp.fails($$select public.accept_quote_online('x', 'Test', null, null, null)$$, 'permission', 'En ligne : acceptation réservée au serveur');
select pg_temp.fails($$select public.accept_quote_apply((select q from lk))$$, 'permission', 'En ligne : fonction interne non exposée');
reset role;
create function pg_temp.acc(t text, n text) returns text language sql as $$ select coalesce(r->>'reason', r->>'ok') from (select public.accept_quote_online(encode(sha256(convert_to(t, 'UTF8')), 'hex'), n, 'Directrice', '1.2.3.4', 'test') r) x $$;
select pg_temp.ok(pg_temp.acc('faux', 'Client Test') = 'inconnu', 'En ligne : jeton inconnu refusé');
select pg_temp.ok(pg_temp.acc(tok, ' a ') = 'nom', 'En ligne : nom obligatoire') from lk;
-- la salle est prise entre-temps par un autre dossier ferme
create temp table oth as select gen_random_uuid() as id;
insert into public.events (id, establishment_id, event_type_id, contact_id, title, status, start_at, end_at) select oth.id, tx.est, (select id from public.event_types limit 1), (select id from public.contacts limit 1), 'Autre dossier', 'demande', now() + interval '500 days', now() + interval '501 days' from oth, tx;
insert into public.event_space_bookings (event_id, space_id, usage, slot, firm) select oth.id, (select id from public.event_spaces order by sort_order, id limit 1), 'evenement', tstzrange(now() + interval '500 days', now() + interval '501 days'), true from oth;
update public.event_space_bookings set firm = true where event_id = (select id from oth);
select pg_temp.ok(pg_temp.acc(tok, 'Client Test') = 'conflit', 'En ligne : date prise entre-temps → rien n''est accepté') from lk;
select pg_temp.ok((select q.status = 'envoye' and e.status = 'demande' and not exists (select 1 from public.quote_acceptances) from public.quotes q join lk on lk.q = q.id join public.events e on e.id = q.event_id), 'En ligne : devis et dossier inchangés après blocage');
select pg_temp.ok(exists (select 1 from public.notifications where kind = 'devis_acceptation' and severity = 'urgent'), 'En ligne : équipe prévenue du blocage');
delete from public.event_space_bookings where event_id = (select id from oth);
select set_config('app.recompute', 'on', false);
update public.quotes set valid_until = current_date - 1 where id = (select q from lk);
select pg_temp.ok(pg_temp.acc(tok, 'Client Test') = 'expire', 'En ligne : devis expiré refusé') from lk;
update public.quotes set valid_until = current_date + 5 where id = (select q from lk);
select set_config('app.recompute', '', false);
select pg_temp.ok(pg_temp.acc(tok, 'Client Test') = 'true', 'En ligne : devis accepté') from lk;
select pg_temp.ok((select q.status = 'accepte' and q.signature_provider = 'en_ligne' and e.status = 'confirme' and a.signer_name = 'Client Test' and a.total_ttc = q.total_ttc
  from public.quotes q join lk on lk.q = q.id join public.events e on e.id = q.event_id join public.quote_acceptances a on a.quote_id = q.id), 'En ligne : dossier confirmé et preuve gardée');
select pg_temp.ok((select count(*) = 2 and sum(amount_ttc) = max(q.total_ttc) from public.payment_schedules s join lk on lk.q = s.quote_id join public.quotes q on q.id = lk.q), 'En ligne : échéancier acompte + solde');
select pg_temp.ok(pg_temp.acc(tok, 'Client Test') = 'deja_accepte', 'En ligne : pas de double acceptation') from lk;
-- E-mails des devis
create temp table ex as select q.id as q, q.establishment_id as est, q.contact_id as c from public.quotes q where q.contact_id is not null limit 1;
grant select on ex to authenticated;
insert into public.email_messages (establishment_id, kind, quote_id, contact_id, sender, recipients, subject, body) select est, 'devis', q, c, 'a@b.fr', array['x@y.fr'], 'Objet', 'Texte' from ex;
select pg_temp.fails($$insert into public.email_messages (establishment_id, kind, quote_id, sender, recipients, subject, body) select est, 'devis', q, 'a@b.fr', array['x@y.fr'], 'o', 't' from ex$$, 'duplicate', 'E-mails : double envoi simultané refusé');
update public.email_messages set status = 'envoye';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok((select count(*) = 1 from public.email_messages), 'E-mails : visibles par la direction');
select pg_temp.fails($$insert into public.email_messages (establishment_id, kind, quote_id, sender, recipients, subject, body) select est, 'devis', q, 'a@b.fr', array['x@y.fr'], 'o', 't' from ex$$, 'permission', 'E-mails : écriture réservée au serveur');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.ok((select count(*) = 0 from public.email_messages), 'E-mails : invisibles pour le ménage');
reset role;
update public.contacts set anonymized_at = now() where id = (select c from ex) and anonymized_at is null;
select pg_temp.ok((select body = '[anonymisé]' and recipients = array['[anonymisé]'] from public.email_messages limit 1), 'E-mails : contenu anonymisé avec le contact');

\o
\echo 'TOUS LES SCÉNARIOS SONT PASSÉS'
