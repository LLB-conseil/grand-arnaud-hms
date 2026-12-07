-- =====================================================================
-- Migration 0002 : PMS – chambres, tarifs, clients, réservations,
-- inventaire (anti double-réservation), ménage, maintenance, groupes,
-- canaux de distribution
-- =====================================================================
set search_path = public, extensions;

-- ---------------------------------------------------------------------
-- Chambres
-- ---------------------------------------------------------------------
create table public.room_types (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  code             text not null,
  name             text not null,
  description      text,
  base_capacity    int  not null default 2 check (base_capacity > 0),
  max_capacity     int  not null default 2 check (max_capacity >= base_capacity),
  sort_order       int  not null default 0,
  active           boolean not null default true,
  unique (establishment_id, code)
);

create table public.rooms (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  room_type_id     uuid not null references public.room_types(id),
  number           text not null,            -- saisi par l'administrateur
  name             text,
  floor            text,
  max_capacity     int check (max_capacity > 0),
  features         text[] not null default '{}',
  notes            text,
  sellable         boolean not null default true,  -- retirée de la vente durablement
  active           boolean not null default true,
  sort_order       int not null default 0,
  created_at       timestamptz not null default now(),
  unique (establishment_id, number)
);

-- Statut opérationnel (ménage) – une ligne par chambre, temps réel
create type public.hk_status as enum ('a_nettoyer','en_cours','nettoyee','controlee','prete','bloquee');
create table public.room_status (
  room_id      uuid primary key references public.rooms(id) on delete cascade,
  hk_status    public.hk_status not null default 'prete',
  occupied     boolean not null default false,
  assigned_to  uuid references public.profiles(id),
  updated_at   timestamptz not null default now(),
  updated_by   uuid
);
create or replace function public.rooms_init_status() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into public.room_status(room_id) values (new.id) on conflict do nothing; return new; end $$;
create trigger trg_rooms_init_status after insert on public.rooms
  for each row execute function public.rooms_init_status();

-- ---------------------------------------------------------------------
-- Canaux de distribution
-- ---------------------------------------------------------------------
create table public.reservation_channels (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  code             text not null,            -- direct, telephone, email, airbnb, booking, autre
  name             text not null,
  is_ota           boolean not null default false,
  commission_pct   numeric(5,2) not null default 0 check (commission_pct between 0 and 100),
  fixed_fee        numeric(10,2) not null default 0,
  active           boolean not null default true,
  unique (establishment_id, code)
);

-- ---------------------------------------------------------------------
-- Plans tarifaires et prix journaliers
-- ---------------------------------------------------------------------
create type public.rate_kind as enum ('flexible','non_remboursable','direct','ota','groupe','entreprise','promotionnel');

create table public.rate_plans (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  code             text not null,
  name             text not null,
  kind             public.rate_kind not null,
  includes_breakfast boolean not null default false,
  cancellation_policy text,                  -- texte affiché au client
  cancellation_days   int,                   -- délai d'annulation sans frais
  deposit_pct      numeric(5,2) not null default 0 check (deposit_pct between 0 and 100),
  channel_ids      uuid[] not null default '{}',
  derived_from     uuid references public.rate_plans(id),  -- tarif dérivé (ex. OTA = base +15 %)
  derived_pct      numeric(6,2),
  vat_rate         numeric(5,2) not null default 10.00,   -- TVA hébergement (paramétrable)
  active           boolean not null default true,
  unique (establishment_id, code)
);

-- Prix par type de chambre, plan et date (la « grille » éditable)
create table public.room_rates (
  rate_plan_id   uuid not null references public.rate_plans(id) on delete cascade,
  room_type_id   uuid not null references public.room_types(id) on delete cascade,
  stay_date      date not null,
  price_ttc      numeric(10,2) not null check (price_ttc >= 0),
  min_price_ttc  numeric(10,2),
  max_price_ttc  numeric(10,2),
  min_stay       int check (min_stay >= 1),
  closed         boolean not null default false,          -- stop sell
  closed_to_arrival   boolean not null default false,
  closed_to_departure boolean not null default false,
  source         text not null default 'manuel',          -- manuel / recommandation / regle
  updated_at     timestamptz not null default now(),
  updated_by     uuid,
  primary key (rate_plan_id, room_type_id, stay_date),
  check (min_price_ttc is null or max_price_ttc is null or min_price_ttc <= max_price_ttc)
);
create trigger trg_room_rates_audit after insert or update or delete on public.room_rates
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- Clients
-- ---------------------------------------------------------------------
create table public.guests (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  first_name       text,
  last_name        text not null,
  email            text,
  phone            text,
  address_line     text,
  postal_code      text,
  city             text,
  country          text,
  company_id       uuid,                      -- FK ajoutée en 0003
  language         text default 'fr',
  marketing_consent boolean not null default false,
  marketing_consent_at timestamptz,
  anonymized_at    timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index guests_search_idx on public.guests
  using gin (to_tsvector('simple', coalesce(first_name,'')||' '||coalesce(last_name,'')||' '||coalesce(email,'')||' '||coalesce(phone,'')));
create index guests_email_idx on public.guests (lower(email));
create trigger trg_guests_touch before update on public.guests for each row execute function public.touch_updated_at();
create trigger trg_guests_audit after insert or update or delete on public.guests for each row execute function public.audit_row();

create table public.guest_preferences (
  id        uuid primary key default gen_random_uuid(),
  guest_id  uuid not null references public.guests(id) on delete cascade,
  category  text not null,                 -- chambre, alimentation, accueil…
  value     text not null,
  created_at timestamptz not null default now()
);

-- Commentaires internes : table séparée, droit spécifique (minimisation RGPD)
create table public.guest_internal_notes (
  id         uuid primary key default gen_random_uuid(),
  guest_id   uuid not null references public.guests(id) on delete cascade,
  note       text not null check (length(note) <= 1000),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- Historique des échanges (email, appel, rendez-vous…) partagé PMS / CRM
create table public.interactions (
  id         uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  guest_id   uuid references public.guests(id) on delete cascade,
  contact_id uuid,                         -- FK ajoutée en 0003
  lead_id    uuid,
  kind       text not null check (kind in ('email','appel','rendez_vous','visite','note','sms','autre')),
  subject    text,
  body       text,
  occurred_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);

-- ---------------------------------------------------------------------
-- Groupes / blocs (logique OPERA simplifiée pour 9 chambres)
-- ---------------------------------------------------------------------
create type public.group_status as enum ('tentative','definitif','annule','termine');
create table public.groups (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  code             text not null,
  name             text not null,
  arrival_date     date not null,
  departure_date   date not null check (departure_date > arrival_date),
  rooms_blocked    int not null default 0,
  participants     int,
  negotiated_rate_ttc numeric(10,2),
  rate_plan_id     uuid references public.rate_plans(id),
  cutoff_date      date,                    -- date de libération des chambres non nominées
  status           public.group_status not null default 'tentative',
  event_id         uuid,                    -- FK ajoutée en 0003
  notes            text,
  created_at       timestamptz not null default now(),
  unique (establishment_id, code)
);

-- ---------------------------------------------------------------------
-- Réservations
-- ---------------------------------------------------------------------
create type public.reservation_status as enum
  ('demande','option','confirmee','en_sejour','terminee','annulee','no_show');

create table public.reservations (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  number           text not null,
  guest_id         uuid not null references public.guests(id),
  channel_id       uuid not null references public.reservation_channels(id),
  group_id         uuid references public.groups(id) on delete set null,
  status           public.reservation_status not null default 'demande',
  arrival_date     date not null,
  departure_date   date not null,
  nights           int generated always as (departure_date - arrival_date) stored,
  adults           int not null default 1 check (adults >= 0),
  children         int not null default 0 check (children >= 0),
  rate_plan_id     uuid references public.rate_plans(id),
  stay_purpose     text check (stay_purpose in ('loisir','affaires','mariage','seminaire','evenement','autre')),
  special_requests text,
  booking_conditions text,
  cancellation_policy text,
  deposit_required numeric(10,2) not null default 0 check (deposit_required >= 0),
  option_expires_at timestamptz,
  external_ref     text,                    -- code de réservation plateforme
  eta              time,                    -- heure d'arrivée prévue
  etd              time,                    -- heure de départ prévue
  checked_in_at    timestamptz,
  checked_out_at   timestamptz,
  cancelled_at     timestamptz,
  cancel_reason    text,
  duplicated_from  uuid references public.reservations(id),
  created_by       uuid references public.profiles(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (establishment_id, number),
  check (departure_date > arrival_date)
);
create index reservations_dates_idx on public.reservations (establishment_id, arrival_date, departure_date);
create index reservations_guest_idx on public.reservations (guest_id);
create index reservations_status_idx on public.reservations (status);

create or replace function public.reservations_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.number is null or new.number = '' then
    new.number := public.next_document_number(new.establishment_id, 'RES', current_date);
  end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  return new;
end $$;
create trigger trg_reservations_number before insert on public.reservations
  for each row execute function public.reservations_before_insert();
create trigger trg_reservations_touch before update on public.reservations
  for each row execute function public.touch_updated_at();
create trigger trg_reservations_audit after insert or update or delete on public.reservations
  for each row execute function public.audit_row();

-- Une réservation peut porter plusieurs chambres (segments)
create table public.reservation_rooms (
  id               uuid primary key default gen_random_uuid(),
  reservation_id   uuid not null references public.reservations(id) on delete cascade,
  room_type_id     uuid not null references public.room_types(id),
  room_id          uuid references public.rooms(id),     -- null = non attribuée
  arrival_date     date not null,
  departure_date   date not null,
  adults           int not null default 1,
  children         int not null default 0,
  nightly_rate_ttc numeric(10,2) not null default 0 check (nightly_rate_ttc >= 0),
  vat_rate         numeric(5,2) not null default 10.00,
  occupant_name    text,                      -- rooming list : nom de l'occupant
  created_at       timestamptz not null default now(),
  check (departure_date > arrival_date)
);
create index reservation_rooms_res_idx on public.reservation_rooms (reservation_id);
create trigger trg_reservation_rooms_audit after insert or update or delete on public.reservation_rooms
  for each row execute function public.audit_row();

-- Ventilation par nuit (base de l'ADR / RevPAR et du CA prévisionnel)
create table public.reservation_room_nights (
  reservation_room_id uuid not null references public.reservation_rooms(id) on delete cascade,
  stay_date        date not null,
  rate_ttc         numeric(10,2) not null,
  vat_rate         numeric(5,2) not null,
  rate_ht          numeric(10,2) generated always as (round(rate_ttc / (1 + vat_rate/100), 2)) stored,
  primary key (reservation_room_id, stay_date)
);
create index rrn_date_idx on public.reservation_room_nights (stay_date);

-- ---------------------------------------------------------------------
-- INVENTAIRE : une seule table d'occupation physique des chambres.
-- La contrainte d'exclusion rend la double réservation IMPOSSIBLE,
-- y compris en cas de saisies simultanées.
-- ---------------------------------------------------------------------
create type public.allocation_kind as enum ('reservation','hors_service');
create table public.room_allocations (
  id                  uuid primary key default gen_random_uuid(),
  room_id             uuid not null references public.rooms(id),
  period              daterange not null,     -- [arrivée, départ)
  kind                public.allocation_kind not null,
  reservation_room_id uuid unique references public.reservation_rooms(id) on delete cascade,
  maintenance_ticket_id uuid,                 -- FK ci-dessous
  reason              text,
  created_at          timestamptz not null default now(),
  check (not isempty(period)),
  check ((kind = 'reservation') = (reservation_room_id is not null)),
  constraint room_allocations_no_overlap exclude using gist (room_id with =, period with &&)
);

-- Statuts qui occupent physiquement une chambre
create or replace function public.reservation_holds_inventory(s public.reservation_status)
returns boolean language sql immutable set search_path = public as $$ select s in ('option','confirmee','en_sejour','terminee') $$;

-- Synchronise allocations + nuits à chaque changement de segment ou de statut
create or replace function public.sync_reservation_room(p_rr_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare rr record; v_status public.reservation_status;
begin
  select * into rr from public.reservation_rooms where id = p_rr_id;
  if not found then return; end if;
  select status into v_status from public.reservations where id = rr.reservation_id;

  -- nuits
  delete from public.reservation_room_nights where reservation_room_id = rr.id
    and (stay_date < rr.arrival_date or stay_date >= rr.departure_date);
  insert into public.reservation_room_nights (reservation_room_id, stay_date, rate_ttc, vat_rate)
  select rr.id, d::date, rr.nightly_rate_ttc, rr.vat_rate
    from generate_series(rr.arrival_date, rr.departure_date - 1, interval '1 day') d
  on conflict (reservation_room_id, stay_date) do nothing;

  -- allocation physique
  if rr.room_id is not null and public.reservation_holds_inventory(v_status) then
    insert into public.room_allocations (room_id, period, kind, reservation_room_id)
    values (rr.room_id, daterange(rr.arrival_date, rr.departure_date, '[)'), 'reservation', rr.id)
    on conflict (reservation_room_id) do update
      set room_id = excluded.room_id, period = excluded.period;
  else
    delete from public.room_allocations where reservation_room_id = rr.id;
  end if;
exception when exclusion_violation then
  raise exception 'Conflit : la chambre est déjà occupée ou hors service sur tout ou partie de la période %–%',
    rr.arrival_date, rr.departure_date using errcode = 'P0001', hint = 'CONFLIT_CHAMBRE';
end $$;

create or replace function public.trg_reservation_rooms_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- un changement de tarif nominal ne réécrit pas les nuits déjà ventilées
  if tg_op = 'UPDATE' and new.nightly_rate_ttc is distinct from old.nightly_rate_ttc then
    update public.reservation_room_nights set rate_ttc = new.nightly_rate_ttc, vat_rate = new.vat_rate
     where reservation_room_id = new.id;
  end if;
  perform public.sync_reservation_room(new.id);
  return new;
end $$;
create trigger trg_reservation_rooms_sync after insert or update on public.reservation_rooms
  for each row execute function public.trg_reservation_rooms_sync();

-- Changement de statut / dates d'une réservation
create or replace function public.trg_reservations_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status = 'annulee' and old.status <> 'annulee' then new.cancelled_at := now(); end if;
  if new.status = 'en_sejour' and old.status <> 'en_sejour' then new.checked_in_at := coalesce(new.checked_in_at, now()); end if;
  if new.status = 'terminee' and old.status <> 'terminee' then new.checked_out_at := coalesce(new.checked_out_at, now()); end if;
  return new;
end $$;
create trigger trg_reservations_status before update of status on public.reservations
  for each row execute function public.trg_reservations_status();

create or replace function public.trg_reservations_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  -- déplacement global des dates : on décale les segments qui suivaient les dates de la réservation
  if new.arrival_date <> old.arrival_date or new.departure_date <> old.departure_date then
    update public.reservation_rooms
       set arrival_date = new.arrival_date, departure_date = new.departure_date
     where reservation_id = new.id
       and arrival_date = old.arrival_date and departure_date = old.departure_date;
  end if;
  if new.status is distinct from old.status then
    for r in select id from public.reservation_rooms where reservation_id = new.id loop
      perform public.sync_reservation_room(r.id);
    end loop;
  end if;
  return new;
end $$;
create trigger trg_reservations_after after update on public.reservations
  for each row execute function public.trg_reservations_after();

-- ---------------------------------------------------------------------
-- Ménage
-- ---------------------------------------------------------------------
create type public.task_status as enum ('a_faire','en_cours','fait','controle','annule');
create table public.housekeeping_tasks (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms(id),
  task_date     date not null default current_date,
  kind          text not null default 'depart' check (kind in ('depart','recouche','controle','grand_menage','autre')),
  status        public.task_status not null default 'a_faire',
  priority      int not null default 2 check (priority between 1 and 3),  -- 1 = arrivée du jour
  assigned_to   uuid references public.profiles(id),
  checklist     jsonb not null default '[]'::jsonb,     -- [{label, done}]
  comment       text,
  photo_paths   text[] not null default '{}',
  started_at    timestamptz,
  done_at       timestamptz,
  checked_by    uuid references public.profiles(id),
  checked_at    timestamptz,
  source_reservation_id uuid references public.reservations(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index hk_tasks_date_idx on public.housekeeping_tasks (task_date, room_id);
create unique index hk_tasks_one_departure on public.housekeeping_tasks (room_id, task_date, kind)
  where status <> 'annule' and kind = 'depart';

-- Le statut de la tâche alimente instantanément le statut chambre (vu par la réception en temps réel)
create or replace function public.trg_hk_task_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'en_cours' then new.started_at := coalesce(new.started_at, now()); end if;
  if new.status = 'fait' then new.done_at := coalesce(new.done_at, now()); end if;
  if new.status = 'controle' then new.checked_at := coalesce(new.checked_at, now()); new.checked_by := coalesce(new.checked_by, auth.uid()); end if;
  update public.room_status set
    hk_status = case new.status when 'a_faire' then 'a_nettoyer' when 'en_cours' then 'en_cours'
                                when 'fait' then 'nettoyee' when 'controle' then 'prete' else hk_status end,
    assigned_to = coalesce(new.assigned_to, assigned_to),
    updated_at = now(), updated_by = auth.uid()
  where room_id = new.room_id and hk_status <> 'bloquee';
  return new;
end $$;
create trigger trg_hk_task_status before insert or update of status on public.housekeeping_tasks
  for each row execute function public.trg_hk_task_status();

-- Automatisation n°9 : départ client => tâche de ménage
create or replace function public.trg_checkout_creates_hk() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status = 'terminee' and old.status = 'en_sejour' then
    for r in select room_id from public.reservation_rooms where reservation_id = new.id and room_id is not null loop
      insert into public.housekeeping_tasks (room_id, task_date, kind, priority, source_reservation_id)
      values (r.room_id, current_date, 'depart',
              case when exists (select 1 from public.reservation_rooms x join public.reservations y on y.id = x.reservation_id
                                 where x.room_id = r.room_id and x.arrival_date = current_date
                                   and y.status in ('option','confirmee')) then 1 else 2 end,
              new.id)
      on conflict do nothing;
      update public.room_status set occupied = false where room_id = r.room_id;
    end loop;
  elsif new.status = 'en_sejour' and old.status <> 'en_sejour' then
    update public.room_status set occupied = true
     where room_id in (select room_id from public.reservation_rooms where reservation_id = new.id and room_id is not null);
  end if;
  return new;
end $$;
create trigger trg_checkout_creates_hk after update of status on public.reservations
  for each row execute function public.trg_checkout_creates_hk();

-- ---------------------------------------------------------------------
-- Maintenance
-- ---------------------------------------------------------------------
create table public.equipment (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  name             text not null,
  room_id          uuid references public.rooms(id),
  zone             text,
  brand            text,
  serial_number    text,
  installed_on     date,
  notes            text
);

create type public.ticket_status as enum ('a_traiter','en_cours','en_attente','termine');
create table public.maintenance_tickets (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  room_id          uuid references public.rooms(id),
  equipment_id     uuid references public.equipment(id),
  zone             text,
  title            text not null,
  description      text,
  priority         text not null default 'normale' check (priority in ('basse','normale','haute','urgente')),
  status           public.ticket_status not null default 'a_traiter',
  assigned_to      uuid references public.profiles(id),
  supplier_id      uuid,                         -- FK ajoutée en 0005
  -- chambre retirée de la vente pendant la période indiquée
  blocks_room      boolean not null default false,
  block_from       date,
  block_to         date,                         -- exclusif
  cost_ht          numeric(10,2),
  intervention_date date,
  photo_paths      text[] not null default '{}',
  comments         jsonb not null default '[]'::jsonb,
  closed_at        timestamptz,
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (not blocks_room or (room_id is not null and block_from is not null and block_to > block_from))
);
alter table public.room_allocations
  add constraint room_allocations_ticket_fk foreign key (maintenance_ticket_id)
  references public.maintenance_tickets(id) on delete cascade;
create unique index room_alloc_ticket_uidx on public.room_allocations (maintenance_ticket_id) where maintenance_ticket_id is not null;
create trigger trg_tickets_touch before update on public.maintenance_tickets for each row execute function public.touch_updated_at();
create trigger trg_tickets_audit after insert or update or delete on public.maintenance_tickets for each row execute function public.audit_row();

-- Automatisation n°8 : chambre en maintenance => indisponible à la vente
create or replace function public.trg_ticket_blocks_room() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'termine' then new.closed_at := coalesce(new.closed_at, now()); end if;
  return new;
end $$;
create trigger trg_ticket_before before insert or update on public.maintenance_tickets
  for each row execute function public.trg_ticket_blocks_room();

create or replace function public.trg_ticket_sync_allocation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.blocks_room and new.status <> 'termine' then
    insert into public.room_allocations (room_id, period, kind, maintenance_ticket_id, reason)
    values (new.room_id, daterange(new.block_from, new.block_to, '[)'), 'hors_service', new.id, new.title)
    on conflict (maintenance_ticket_id) where maintenance_ticket_id is not null
    do update set room_id = excluded.room_id, period = excluded.period, reason = excluded.reason;
    update public.room_status set hk_status = 'bloquee', updated_at = now()
     where room_id = new.room_id and current_date >= new.block_from and current_date < new.block_to;
  else
    delete from public.room_allocations where maintenance_ticket_id = new.id;
    if tg_op = 'UPDATE' and old.blocks_room then
      update public.room_status set hk_status = 'a_nettoyer', updated_at = now()
       where room_id = old.room_id and hk_status = 'bloquee';
    end if;
  end if;
  return new;
exception when exclusion_violation then
  raise exception 'Impossible de bloquer la chambre : une réservation existe sur la période. Déplacez-la d''abord.'
    using errcode = 'P0001', hint = 'CONFLIT_CHAMBRE';
end $$;
create trigger trg_ticket_sync_allocation after insert or update on public.maintenance_tickets
  for each row execute function public.trg_ticket_sync_allocation();

-- ---------------------------------------------------------------------
-- Connexions aux canaux (Airbnb iCal, Booking, channel manager…)
-- ---------------------------------------------------------------------
create table public.channel_connections (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  channel_id       uuid not null references public.reservation_channels(id),
  room_id          uuid references public.rooms(id),       -- iCal : un flux par annonce/chambre
  method           text not null check (method in ('ical_import','ical_export','api_partenaire','channel_manager')),
  direction        text not null check (direction in ('import','export','bidirectionnel')),
  -- l'URL iCal privée est un secret : stockée dans Supabase Vault, ici seulement sa référence
  secret_ref       text,
  export_token     text unique default encode(extensions.gen_random_bytes(24), 'hex'),
  enabled          boolean not null default true,
  sync_interval_minutes int not null default 30 check (sync_interval_minutes >= 15),
  last_sync_at     timestamptz,
  last_status      text,
  next_sync_at     timestamptz,
  created_at       timestamptz not null default now(),
  check (method not in ('ical_import','ical_export') or direction <> 'bidirectionnel')  -- iCal n'est jamais bidirectionnel
);

create table public.channel_sync_logs (
  id               bigint generated always as identity primary key,
  connection_id    uuid not null references public.channel_connections(id) on delete cascade,
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  status           text not null check (status in ('en_cours','succes','partiel','echec')),
  events_read      int default 0,
  created_count    int default 0,
  updated_count    int default 0,
  cancelled_count  int default 0,
  conflicts        jsonb not null default '[]'::jsonb,
  error_message    text
);

-- Dé-duplication des imports externes
create table public.external_bookings (
  id               uuid primary key default gen_random_uuid(),
  connection_id    uuid not null references public.channel_connections(id) on delete cascade,
  external_uid     text not null,
  reservation_id   uuid references public.reservations(id) on delete set null,
  raw_summary      text,
  start_date       date not null,
  end_date         date not null,
  last_seen_at     timestamptz not null default now(),
  removed_at       timestamptz,                -- disparu du flux => à vérifier (annulation probable)
  conflict         boolean not null default false,
  unique (connection_id, external_uid)
);
