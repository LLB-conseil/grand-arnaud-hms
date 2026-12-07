-- =====================================================================
-- Migration 0004 : devis, contrats, factures, avoirs, paiements,
-- échéanciers, consommations (folio hébergement)
-- Règles : numérotation chronologique continue attribuée à l'émission,
-- document émis = figé, correction par avoir uniquement.
-- =====================================================================
set search_path = public, extensions;

create type public.revenue_activity as enum ('hebergement','mariage','seminaire','evenement_prive','autre');
create type public.revenue_nature as enum
  ('hebergement','petit_dejeuner','restauration','boissons','location_espace','privatisation',
   'materiel','activite','prestation','taxe_sejour','frais','autre');

-- ---------------------------------------------------------------------
-- Consommations / extras rattachés à une réservation (folio)
-- ---------------------------------------------------------------------
create table public.reservation_charges (
  id               uuid primary key default gen_random_uuid(),
  reservation_id   uuid not null references public.reservations(id) on delete cascade,
  item_id          uuid references public.catalog_items(id),
  charge_date      date not null default current_date,
  label            text not null,
  nature           public.revenue_nature not null,
  quantity         numeric(10,2) not null default 1,
  unit_price_ttc   numeric(10,2) not null,
  vat_rate         numeric(5,2) not null,
  invoiced_in      uuid,                       -- facture qui l'a reprise
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now()
);
create trigger trg_res_charges_audit after insert or update or delete on public.reservation_charges
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- Devis (versionnés)
-- ---------------------------------------------------------------------
create type public.quote_status as enum ('brouillon','envoye','accepte','refuse','expire','remplace');
create table public.quotes (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  number           text,                       -- attribué à l'envoi
  version          int not null default 1,
  parent_quote_id  uuid references public.quotes(id),
  event_id         uuid references public.events(id) on delete restrict,
  lead_id          uuid references public.leads(id),
  contact_id       uuid references public.contacts(id),
  guest_id         uuid references public.guests(id),
  company_id       uuid references public.companies(id),
  activity         public.revenue_activity not null,
  price_list_code  text not null default 'standard',
  status           public.quote_status not null default 'brouillon',
  title            text,
  intro_text       text,
  commercial_terms text,
  cancellation_terms text,
  payment_terms    text,
  valid_until      date,
  global_discount_pct numeric(5,2) not null default 0 check (global_discount_pct between 0 and 100),
  deposit_pct      numeric(5,2) not null default 30 check (deposit_pct between 0 and 100),
  total_ht         numeric(12,2) not null default 0,
  total_vat        numeric(12,2) not null default 0,
  total_ttc        numeric(12,2) not null default 0,
  customer_snapshot jsonb,                     -- figé à l'envoi
  pdf_path         text,
  sent_at          timestamptz,
  accepted_at      timestamptz,
  signature_provider text,
  signature_ref    text,
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (establishment_id, number),
  check (contact_id is not null or guest_id is not null)
);
create trigger trg_quotes_touch before update on public.quotes for each row execute function public.touch_updated_at();
create trigger trg_quotes_audit after insert or update or delete on public.quotes for each row execute function public.audit_row();

create table public.quote_items (
  id               uuid primary key default gen_random_uuid(),
  quote_id         uuid not null references public.quotes(id) on delete cascade,
  item_id          uuid references public.catalog_items(id),
  section          text,                       -- regroupement : Espaces, Restauration, Hébergement…
  label            text not null,
  description      text,
  nature           public.revenue_nature not null,
  service_date     date,
  quantity         numeric(10,2) not null default 1 check (quantity >= 0),
  unit             text,
  unit_price_ht    numeric(10,2) not null check (unit_price_ht >= 0),   -- copie du catalogue : insensible aux hausses ultérieures
  discount_pct     numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  vat_rate         numeric(5,2) not null check (vat_rate >= 0),
  line_ht          numeric(12,2) generated always as (round(quantity * unit_price_ht * (1 - discount_pct/100), 2)) stored,
  sort_order       int not null default 0
);
create index quote_items_quote_idx on public.quote_items (quote_id);

-- Recalcul des totaux (remise globale appliquée par taux de TVA, arrondi par taux)
create or replace function public.recompute_quote(p_quote uuid)
returns void language plpgsql security definer set search_path = public as $$
declare q record; v_ht numeric := 0; v_vat numeric := 0; r record;
begin
  select * into q from public.quotes where id = p_quote;
  for r in select vat_rate, sum(line_ht) as ht from public.quote_items where quote_id = p_quote group by vat_rate loop
    v_ht  := v_ht  + round(r.ht * (1 - q.global_discount_pct/100), 2);
    v_vat := v_vat + round(round(r.ht * (1 - q.global_discount_pct/100), 2) * r.vat_rate / 100, 2);
  end loop;
  perform set_config('app.recompute', 'on', true);
  update public.quotes set total_ht = v_ht, total_vat = v_vat, total_ttc = v_ht + v_vat where id = p_quote;
  perform set_config('app.recompute', 'off', true);
end $$;

-- Un devis envoyé/accepté est figé : toute modification passe par une nouvelle version
create or replace function public.trg_quote_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare s public.quote_status;
begin
  select status into s from public.quotes where id = coalesce(new.quote_id, old.quote_id);
  if s is not null and s <> 'brouillon' then
    raise exception 'Devis déjà émis (%): créez une nouvelle version', s using errcode = 'P0001', hint = 'DOCUMENT_FIGE';
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_quote_items_guard before insert or update or delete on public.quote_items
  for each row execute function public.trg_quote_items_guard();

create or replace function public.trg_quote_items_total() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.recompute_quote(coalesce(new.quote_id, old.quote_id)); return null; end $$;
create trigger trg_quote_items_total after insert or update or delete on public.quote_items
  for each row execute function public.trg_quote_items_total();

create or replace function public.trg_quotes_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'brouillon' then raise exception 'Un devis émis ne peut pas être supprimé' using hint = 'DOCUMENT_FIGE'; end if;
    return old;
  end if;
  if old.status <> 'brouillon' and current_setting('app.recompute', true) is distinct from 'on' then
    -- seules les transitions de statut et métadonnées d'envoi/signature sont permises
    if (new.total_ht, new.total_vat, new.total_ttc, new.global_discount_pct, new.deposit_pct,
        new.commercial_terms, new.cancellation_terms, new.payment_terms, new.valid_until, new.number,
        new.customer_snapshot, new.contact_id, new.guest_id)
       is distinct from
       (old.total_ht, old.total_vat, old.total_ttc, old.global_discount_pct, old.deposit_pct,
        old.commercial_terms, old.cancellation_terms, old.payment_terms, old.valid_until, old.number,
        old.customer_snapshot, old.contact_id, old.guest_id) then
      raise exception 'Devis déjà émis : contenu non modifiable, créez une nouvelle version' using errcode = 'P0001', hint = 'DOCUMENT_FIGE';
    end if;
  end if;
  if old.status <> 'brouillon' and new.status = 'brouillon' then
    raise exception 'Un devis émis ne peut pas revenir en brouillon' using hint = 'DOCUMENT_FIGE';
  end if;
  return new;
end $$;
create trigger trg_quotes_guard before update or delete on public.quotes
  for each row execute function public.trg_quotes_guard();
create or replace function public.trg_quotes_discount() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.global_discount_pct is distinct from old.global_discount_pct then perform public.recompute_quote(new.id); end if;
  return null;
end $$;
create trigger trg_quotes_discount after update of global_discount_pct on public.quotes
  for each row execute function public.trg_quotes_discount();

-- Création d'un devis depuis un dossier : reprend les prestations du dossier
create or replace function public.create_quote_from_event(p_event uuid, p_price_list text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare e record; v_q uuid; v_activity public.revenue_activity;
begin
  if not public.has_perm('quotes.write') then raise exception 'Droit insuffisant'; end if;
  select ev.*, et.activity as act into e from public.events ev join public.event_types et on et.id = ev.event_type_id where ev.id = p_event;
  if not found then raise exception 'Dossier introuvable'; end if;
  v_activity := case e.act when 'mariage' then 'mariage' when 'seminaire' then 'seminaire'
                           when 'evenement_prive' then 'evenement_prive' else 'autre' end;
  insert into public.quotes (establishment_id, event_id, lead_id, contact_id, company_id, activity, price_list_code, title,
                             valid_until)
  values (e.establishment_id, e.id, e.lead_id, e.contact_id, e.company_id, v_activity,
          coalesce(p_price_list, case e.act when 'mariage' then 'mariage' when 'seminaire' then 'seminaire' else 'standard' end),
          e.title, current_date + 30)
  returning id into v_q;
  insert into public.quote_items (quote_id, item_id, section, label, nature, service_date, quantity, unit, unit_price_ht, vat_rate, sort_order)
  select v_q, s.item_id, cc.name, s.label, coalesce(cc.revenue_nature, 'prestation')::public.revenue_nature, s.service_date,
         s.quantity, ci.unit, s.unit_price_ht, s.vat_rate, s.sort_order
    from public.event_services s
    left join public.catalog_items ci on ci.id = s.item_id
    left join public.catalog_categories cc on cc.id = ci.category_id
   where s.event_id = p_event;
  return v_q;
end $$;

-- Envoi : numéro définitif + instantané client
create or replace function public.mark_quote_sent(p_quote uuid)
returns text language plpgsql security definer set search_path = public as $$
declare q record; v_num text;
begin
  if not public.has_perm('quotes.write') then raise exception 'Droit insuffisant'; end if;
  select * into q from public.quotes where id = p_quote for update;
  if q.status <> 'brouillon' then raise exception 'Devis déjà envoyé'; end if;
  if not exists (select 1 from public.quote_items where quote_id = p_quote) then raise exception 'Devis vide'; end if;
  v_num := coalesce(q.number, public.next_document_number(q.establishment_id, 'DEV'));
  update public.quotes set number = v_num, status = 'envoye', sent_at = now(),
         customer_snapshot = (select to_jsonb(c) - 'id' from public.contacts c where c.id = q.contact_id)
   where id = p_quote;
  -- une version précédente envoyée est remplacée
  update public.quotes set status = 'remplace' where id = q.parent_quote_id and status = 'envoye';
  update public.leads set stage = 'devis_envoye' where id = q.lead_id and stage in ('nouveau','demande_recue','qualification','visite_programmee','relance','negociation');
  return v_num;
end $$;

-- Nouvelle version d'un devis émis (copie en brouillon)
create or replace function public.revise_quote(p_quote uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_new uuid; q record;
begin
  if not public.has_perm('quotes.write') then raise exception 'Droit insuffisant'; end if;
  select * into q from public.quotes where id = p_quote;
  if q.status = 'accepte' then raise exception 'Devis accepté : établir un avenant ou un nouveau devis'; end if;
  insert into public.quotes (establishment_id, version, parent_quote_id, event_id, lead_id, contact_id, guest_id, company_id, activity,
          price_list_code, title, intro_text, commercial_terms, cancellation_terms, payment_terms, valid_until,
          global_discount_pct, deposit_pct)
  select establishment_id, version + 1, id, event_id, lead_id, contact_id, guest_id, company_id, activity,
         price_list_code, title, intro_text, commercial_terms, cancellation_terms, payment_terms, current_date + 30,
         global_discount_pct, deposit_pct
    from public.quotes where id = p_quote returning id into v_new;
  insert into public.quote_items (quote_id, item_id, section, label, description, nature, service_date, quantity, unit,
                                  unit_price_ht, discount_pct, vat_rate, sort_order)
  select v_new, item_id, section, label, description, nature, service_date, quantity, unit, unit_price_ht, discount_pct, vat_rate, sort_order
    from public.quote_items where quote_id = p_quote;
  return v_new;
end $$;

-- ---------------------------------------------------------------------
-- Échéancier de paiement
-- ---------------------------------------------------------------------
create table public.payment_schedules (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  event_id         uuid references public.events(id) on delete cascade,
  reservation_id   uuid references public.reservations(id) on delete cascade,
  quote_id         uuid references public.quotes(id),
  label            text not null,
  due_date         date not null,
  amount_ttc       numeric(12,2) not null check (amount_ttc > 0),
  invoice_id       uuid,                    -- facture d'acompte émise pour cette échéance
  reminder_sent_at timestamptz,
  check (event_id is not null or reservation_id is not null)
);

-- Automatisation n°5 : devis accepté => dossier confirmé + échéancier
create or replace function public.accept_quote(p_quote uuid, p_signature_provider text default null, p_signature_ref text default null)
returns void language plpgsql security definer set search_path = public as $$
declare q record; e record;
begin
  if not public.has_perm('quotes.write') then raise exception 'Droit insuffisant'; end if;
  select * into q from public.quotes where id = p_quote for update;
  if q.status <> 'envoye' then raise exception 'Seul un devis envoyé peut être accepté (statut : %)', q.status; end if;
  update public.quotes set status = 'accepte', accepted_at = now(),
         signature_provider = p_signature_provider, signature_ref = p_signature_ref where id = p_quote;
  -- autres versions ouvertes du même dossier : remplacées
  update public.quotes set status = 'remplace' where event_id = q.event_id and id <> p_quote and status in ('brouillon','envoye');
  if q.event_id is not null then
    update public.events set status = 'confirme' where id = q.event_id and status in ('demande','option');
    update public.leads set stage = 'confirme' where id = q.lead_id;
    perform public.generate_event_tasks(q.event_id);
    select * into e from public.events where id = q.event_id;
    if q.deposit_pct > 0 then
      insert into public.payment_schedules (establishment_id, event_id, quote_id, label, due_date, amount_ttc)
      values (q.establishment_id, q.event_id, q.id, 'Acompte ' || q.deposit_pct || ' %', current_date + 7,
              round(q.total_ttc * q.deposit_pct / 100, 2));
    end if;
    insert into public.payment_schedules (establishment_id, event_id, quote_id, label, due_date, amount_ttc)
    select q.establishment_id, q.event_id, q.id, 'Solde', greatest(current_date, e.start_at::date - 30),
           q.total_ttc - round(q.total_ttc * q.deposit_pct / 100, 2)
     where q.total_ttc - round(q.total_ttc * q.deposit_pct / 100, 2) > 0;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Contrats
-- ---------------------------------------------------------------------
create table public.contracts (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  number           text,
  event_id         uuid not null references public.events(id) on delete restrict,
  quote_id         uuid references public.quotes(id),
  template_code    text not null,
  body_snapshot    text,                   -- texte figé au moment de l'émission
  status           text not null default 'brouillon' check (status in ('brouillon','envoye','signe','resilie')),
  pdf_path         text,
  sent_at          timestamptz,
  signed_at        timestamptz,
  signature_provider text,
  signature_ref    text,
  created_at       timestamptz not null default now()
);
create trigger trg_contracts_audit after insert or update or delete on public.contracts for each row execute function public.audit_row();
create or replace function public.trg_contracts_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'brouillon' then raise exception 'Contrat émis : suppression interdite' using hint='DOCUMENT_FIGE'; end if;
    return old;
  end if;
  if old.status in ('envoye','signe') and (new.body_snapshot is distinct from old.body_snapshot or new.quote_id is distinct from old.quote_id) then
    raise exception 'Contrat émis : contenu non modifiable' using hint='DOCUMENT_FIGE';
  end if;
  return new;
end $$;
create trigger trg_contracts_guard before update or delete on public.contracts for each row execute function public.trg_contracts_guard();

-- ---------------------------------------------------------------------
-- Factures (hébergement ET événementiel : une seule série chronologique)
-- ---------------------------------------------------------------------
create type public.invoice_kind as enum ('facture','acompte','intermediaire','finale','avoir','proforma');
create type public.invoice_status as enum ('brouillon','emise');

create table public.invoices (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  kind             public.invoice_kind not null default 'facture',
  status           public.invoice_status not null default 'brouillon',
  number           text,                       -- attribué à l'émission (FAC / AV / PRO)
  issue_date       date,
  due_date         date,
  activity         public.revenue_activity not null,
  reservation_id   uuid references public.reservations(id) on delete restrict,
  event_id         uuid references public.events(id) on delete restrict,
  quote_id         uuid references public.quotes(id),
  guest_id         uuid references public.guests(id),
  contact_id       uuid references public.contacts(id),
  company_id       uuid references public.companies(id),
  credited_invoice_id uuid references public.invoices(id),   -- pour un avoir
  customer_snapshot jsonb,                    -- identité/adresse client figée à l'émission
  seller_snapshot  jsonb,                     -- mentions vendeur figées à l'émission
  total_ht         numeric(12,2) not null default 0,
  total_vat        numeric(12,2) not null default 0,
  total_ttc        numeric(12,2) not null default 0,
  vat_breakdown    jsonb,                     -- [{rate, base_ht, vat}] figé
  notes            text,
  payment_terms    text,
  pdf_path         text,
  pdf_sha256       text,                      -- empreinte du PDF archivé
  sent_at          timestamptz,
  einvoice_platform text,                     -- plateforme agréée (réforme facturation électronique)
  einvoice_status  text,
  einvoice_ref     text,
  issued_by        uuid references public.profiles(id),
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (establishment_id, number),
  check (kind <> 'avoir' or credited_invoice_id is not null),
  check (guest_id is not null or contact_id is not null or company_id is not null)
);
create index invoices_dates_idx on public.invoices (establishment_id, issue_date);
create trigger trg_invoices_touch before update on public.invoices for each row execute function public.touch_updated_at();
create trigger trg_invoices_audit after insert or update or delete on public.invoices for each row execute function public.audit_row();
alter table public.payment_schedules add constraint ps_invoice_fk foreign key (invoice_id) references public.invoices(id);
alter table public.reservation_charges add constraint rc_invoice_fk foreign key (invoiced_in) references public.invoices(id);

create table public.invoice_items (
  id               uuid primary key default gen_random_uuid(),
  invoice_id       uuid not null references public.invoices(id) on delete cascade,
  label            text not null,
  nature           public.revenue_nature not null,
  service_date     date,
  quantity         numeric(10,2) not null default 1,
  unit_price_ht    numeric(12,4) not null,      -- négatif autorisé : déduction d'acompte, avoir
  discount_pct     numeric(5,2) not null default 0,
  vat_rate         numeric(5,2) not null,
  line_ht          numeric(12,2) generated always as (round(quantity * unit_price_ht * (1 - discount_pct/100), 2)) stored,
  source_invoice_id uuid references public.invoices(id),   -- ligne de déduction d'un acompte
  sort_order       int not null default 0
);
create index invoice_items_inv_idx on public.invoice_items (invoice_id);

create or replace function public.recompute_invoice(p_inv uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_ht numeric := 0; v_vat numeric := 0; v_bd jsonb := '[]'; r record;
begin
  for r in select vat_rate, sum(line_ht) ht from public.invoice_items where invoice_id = p_inv group by vat_rate order by vat_rate loop
    v_ht := v_ht + r.ht; v_vat := v_vat + round(r.ht * r.vat_rate / 100, 2);
    v_bd := v_bd || jsonb_build_object('rate', r.vat_rate, 'base_ht', r.ht, 'vat', round(r.ht * r.vat_rate / 100, 2));
  end loop;
  perform set_config('app.recompute', 'on', true);
  update public.invoices set total_ht = v_ht, total_vat = v_vat, total_ttc = v_ht + v_vat, vat_breakdown = v_bd where id = p_inv;
  perform set_config('app.recompute', 'off', true);
end $$;

-- Protection : facture émise = immuable (seuls envoi, PDF archivé et statut e-invoicing évoluent)
create or replace function public.trg_invoice_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare s public.invoice_status;
begin
  select status into s from public.invoices where id = coalesce(new.invoice_id, old.invoice_id);
  if s = 'emise' then raise exception 'Facture émise : lignes non modifiables. Établissez un avoir.' using errcode='P0001', hint='DOCUMENT_FIGE'; end if;
  return coalesce(new, old);
end $$;
create trigger trg_invoice_items_guard before insert or update or delete on public.invoice_items
  for each row execute function public.trg_invoice_items_guard();
create or replace function public.trg_invoice_items_total() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.recompute_invoice(coalesce(new.invoice_id, old.invoice_id)); return null; end $$;
create trigger trg_invoice_items_total after insert or update or delete on public.invoice_items
  for each row execute function public.trg_invoice_items_total();

create or replace function public.trg_invoices_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'emise' then raise exception 'Facture émise : suppression interdite' using hint='DOCUMENT_FIGE'; end if;
    return old;
  end if;
  if old.status = 'emise' then
    if new.status <> 'emise'
       or (to_jsonb(new) - array['pdf_path','pdf_sha256','sent_at','einvoice_platform','einvoice_status','einvoice_ref','updated_at'])
          is distinct from
          (to_jsonb(old) - array['pdf_path','pdf_sha256','sent_at','einvoice_platform','einvoice_status','einvoice_ref','updated_at']) then
      raise exception 'Facture émise : modification interdite. Établissez un avoir.' using errcode='P0001', hint='DOCUMENT_FIGE';
    end if;
    if old.pdf_sha256 is not null and new.pdf_sha256 is distinct from old.pdf_sha256 then
      raise exception 'Le PDF archivé d''une facture émise ne peut pas être remplacé' using hint='DOCUMENT_FIGE';
    end if;
  elsif new.status = 'emise' and current_setting('app.issuing', true) is distinct from 'on' then
    raise exception 'Utilisez la fonction issue_invoice() pour émettre une facture';
  end if;
  return new;
end $$;
create trigger trg_invoices_guard before update or delete on public.invoices
  for each row execute function public.trg_invoices_guard();

-- Brouillon de facture depuis une réservation : nuits + consommations non facturées
create or replace function public.create_invoice_from_reservation(p_res uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare r record; v_inv uuid;
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant'; end if;
  select * into r from public.reservations where id = p_res;
  if not found then raise exception 'Réservation introuvable'; end if;
  insert into public.invoices (establishment_id, kind, activity, reservation_id, guest_id, due_date)
  values (r.establishment_id, 'facture', 'hebergement', r.id, r.guest_id, r.departure_date) returning id into v_inv;
  insert into public.invoice_items (invoice_id, label, nature, service_date, quantity, unit_price_ht, vat_rate, sort_order)
  select v_inv, 'Hébergement – ' || rt.name || coalesce(' – ' || ro.number, '') || ' – nuit du ' || to_char(n.stay_date, 'DD/MM/YYYY'),
         'hebergement', n.stay_date, 1, round(n.rate_ttc / (1 + n.vat_rate/100), 4), n.vat_rate, 0
    from public.reservation_rooms rr
    join public.reservation_room_nights n on n.reservation_room_id = rr.id
    join public.room_types rt on rt.id = rr.room_type_id
    left join public.rooms ro on ro.id = rr.room_id
   where rr.reservation_id = p_res;
  insert into public.invoice_items (invoice_id, label, nature, service_date, quantity, unit_price_ht, vat_rate, sort_order)
  select v_inv, c.label, c.nature, c.charge_date, c.quantity, round(c.unit_price_ttc / (1 + c.vat_rate/100), 4), c.vat_rate, 1
    from public.reservation_charges c where c.reservation_id = p_res and c.invoiced_in is null;
  update public.reservation_charges set invoiced_in = v_inv where reservation_id = p_res and invoiced_in is null;
  return v_inv;
end $$;

-- Facture d'acompte pour une échéance : ventilée au prorata des taux de TVA du devis accepté
create or replace function public.create_deposit_invoice(p_schedule uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare s record; q record; v_inv uuid; v_ratio numeric;
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant'; end if;
  select * into s from public.payment_schedules where id = p_schedule;
  if s.invoice_id is not null then raise exception 'Facture déjà créée pour cette échéance'; end if;
  select * into q from public.quotes where id = s.quote_id and status = 'accepte';
  if not found then raise exception 'Aucun devis accepté pour cette échéance'; end if;
  v_ratio := s.amount_ttc / nullif(q.total_ttc, 0);
  insert into public.invoices (establishment_id, kind, activity, event_id, quote_id, contact_id, company_id, due_date)
  values (s.establishment_id, 'acompte', q.activity, s.event_id, q.id, q.contact_id, q.company_id, s.due_date)
  returning id into v_inv;
  insert into public.invoice_items (invoice_id, label, nature, quantity, unit_price_ht, vat_rate)
  select v_inv, s.label || ' – devis ' || q.number || ' (TVA ' || vat_rate || ' %)', 'prestation', 1,
         round(sum(line_ht) * (1 - q.global_discount_pct/100) * v_ratio, 2), vat_rate
    from public.quote_items where quote_id = q.id group by vat_rate;
  update public.payment_schedules set invoice_id = v_inv where id = p_schedule;
  return v_inv;
end $$;

-- Facture finale d'un événement : lignes du devis accepté – acomptes facturés
create or replace function public.create_final_event_invoice(p_event uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare q record; v_inv uuid;
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant'; end if;
  select * into q from public.quotes where event_id = p_event and status = 'accepte' order by accepted_at desc limit 1;
  if not found then raise exception 'Aucun devis accepté sur ce dossier'; end if;
  insert into public.invoices (establishment_id, kind, activity, event_id, quote_id, contact_id, company_id, due_date)
  values (q.establishment_id, 'finale', q.activity, p_event, q.id, q.contact_id, q.company_id, current_date + 30)
  returning id into v_inv;
  insert into public.invoice_items (invoice_id, label, nature, service_date, quantity, unit_price_ht, discount_pct, vat_rate, sort_order)
  select v_inv, label, nature, service_date, quantity, round(unit_price_ht * (1 - q.global_discount_pct/100), 4), discount_pct, vat_rate, sort_order
    from public.quote_items where quote_id = q.id;
  insert into public.invoice_items (invoice_id, label, nature, quantity, unit_price_ht, vat_rate, source_invoice_id, sort_order)
  select v_inv, 'Déduction acompte ' || i.number, 'prestation', 1, -ii.line_ht, ii.vat_rate, i.id, 9999
    from public.invoices i join public.invoice_items ii on ii.invoice_id = i.id
   where i.event_id = p_event and i.kind in ('acompte','intermediaire') and i.status = 'emise';
  return v_inv;
end $$;

-- Avoir total ou partiel d'une facture émise
create or replace function public.create_credit_note(p_invoice uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare i record; v_av uuid;
begin
  if not public.has_perm('billing.issue') then raise exception 'Droit insuffisant'; end if;
  select * into i from public.invoices where id = p_invoice;
  if i.status <> 'emise' or i.kind in ('avoir','proforma') then raise exception 'Seule une facture émise peut faire l''objet d''un avoir'; end if;
  insert into public.invoices (establishment_id, kind, activity, reservation_id, event_id, guest_id, contact_id, company_id,
                               credited_invoice_id, notes)
  values (i.establishment_id, 'avoir', i.activity, i.reservation_id, i.event_id, i.guest_id, i.contact_id, i.company_id,
          i.id, 'Avoir sur facture ' || i.number || ' – ' || coalesce(p_reason, ''))
  returning id into v_av;
  insert into public.invoice_items (invoice_id, label, nature, service_date, quantity, unit_price_ht, discount_pct, vat_rate, sort_order)
  select v_av, label, nature, service_date, -quantity, unit_price_ht, discount_pct, vat_rate, sort_order
    from public.invoice_items where invoice_id = p_invoice;
  return v_av;
end $$;

-- Émission : numéro chronologique, instantanés client/vendeur, verrouillage
create or replace function public.issue_invoice(p_invoice uuid)
returns text language plpgsql security definer set search_path = public as $$
declare i record; v_num text; v_series text; v_last date; v_cust jsonb; v_seller jsonb;
begin
  if not public.has_perm('billing.issue') then raise exception 'Droit insuffisant pour émettre une facture'; end if;
  select * into i from public.invoices where id = p_invoice for update;
  if i.status = 'emise' then raise exception 'Facture déjà émise'; end if;
  if not exists (select 1 from public.invoice_items where invoice_id = p_invoice) then raise exception 'Facture vide'; end if;
  v_series := case i.kind when 'avoir' then 'AV' when 'proforma' then 'PRO' else 'FAC' end;
  -- chronologie : pas d'émission antidatée par rapport à la dernière facture de la série
  select max(issue_date) into v_last from public.invoices
   where establishment_id = i.establishment_id and status = 'emise' and number like v_series || '-%';
  if v_last is not null and current_date < v_last then raise exception 'Date d''émission antérieure à la dernière facture'; end if;

  select coalesce(
           (select jsonb_build_object('nom', concat_ws(' ', g.first_name, g.last_name), 'email', g.email,
                   'adresse', g.address_line, 'cp', g.postal_code, 'ville', g.city, 'pays', g.country)
              from public.guests g where g.id = i.guest_id and i.company_id is null),
           (select jsonb_build_object('nom', co.name, 'siret', co.siret, 'tva', co.vat_number,
                   'adresse', co.address_line, 'cp', co.postal_code, 'ville', co.city, 'pays', co.country,
                   'email', co.billing_email)
              from public.companies co where co.id = i.company_id),
           (select jsonb_build_object('nom', concat_ws(' ', c.first_name, c.last_name), 'email', c.email,
                   'adresse', c.address_line, 'cp', c.postal_code, 'ville', c.city)
              from public.contacts c where c.id = i.contact_id))
    into v_cust;
  select jsonb_build_object('raison_sociale', coalesce(legal_name, name), 'siret', siret, 'tva', vat_number,
         'adresse', address_line, 'cp', postal_code, 'ville', city, 'mentions', invoice_legal_mentions)
    into v_seller from public.establishments where id = i.establishment_id;

  v_num := public.next_document_number(i.establishment_id, v_series);
  perform set_config('app.issuing', 'on', true);
  update public.invoices set status = 'emise', number = v_num, issue_date = current_date,
         due_date = coalesce(due_date, current_date), customer_snapshot = v_cust, seller_snapshot = v_seller,
         issued_by = auth.uid()
   where id = p_invoice;
  perform set_config('app.issuing', 'off', true);
  insert into public.audit_logs (actor_id, action, table_name, record_id, context)
  values (auth.uid(), 'VALIDATE', 'invoices', p_invoice::text, jsonb_build_object('numero', v_num, 'total_ttc', i.total_ttc));
  return v_num;
end $$;

-- ---------------------------------------------------------------------
-- Paiements (aucune donnée de carte : seule la référence du prestataire)
-- ---------------------------------------------------------------------
create table public.payment_methods (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  code             text not null,          -- carte, virement, especes, cheque, cheque_vacances, autre
  name             text not null,
  active           boolean not null default true,
  unique (establishment_id, code)
);

create table public.payments (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  method_id        uuid not null references public.payment_methods(id),
  amount           numeric(12,2) not null check (amount <> 0),   -- négatif = remboursement
  received_on      date not null default current_date,
  reservation_id   uuid references public.reservations(id) on delete restrict,
  event_id         uuid references public.events(id) on delete restrict,
  invoice_id       uuid references public.invoices(id),
  schedule_id      uuid references public.payment_schedules(id),
  payer_name       text,
  reference        text,                    -- n° de chèque, libellé virement
  psp_provider     text,                    -- ex. stripe
  psp_reference    text,                    -- identifiant de transaction ; jamais le PAN
  notes            text,
  reconciled       boolean not null default false,  -- rapprochement bancaire
  reconciled_at    timestamptz,
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  check (reservation_id is not null or event_id is not null or invoice_id is not null),
  check (psp_reference is null or psp_reference !~ '\d{13,19}')   -- garde-fou anti-numéro de carte
);
create index payments_res_idx on public.payments (reservation_id);
create index payments_evt_idx on public.payments (event_id);
create trigger trg_payments_audit after insert or update or delete on public.payments for each row execute function public.audit_row();

-- Un paiement rattaché à une facture hérite automatiquement de son dossier
create or replace function public.trg_payments_link() returns trigger
language plpgsql security definer set search_path = public as $$
declare i record;
begin
  if new.invoice_id is not null then
    select reservation_id, event_id into i from public.invoices where id = new.invoice_id;
    new.reservation_id := coalesce(new.reservation_id, i.reservation_id);
    new.event_id := coalesce(new.event_id, i.event_id);
  end if;
  return new;
end $$;
create trigger trg_payments_link before insert or update on public.payments for each row execute function public.trg_payments_link();

-- ---------------------------------------------------------------------
-- Soldes – toujours calculés, jamais stockés (automatisation n°6)
-- ---------------------------------------------------------------------
create or replace view public.v_reservation_balance with (security_invoker = true) as
select r.id as reservation_id, r.number, r.establishment_id,
       coalesce(n.total, 0) + coalesce(c.total, 0) as total_ttc,
       r.deposit_required,
       coalesce(p.paid, 0) as paid,
       coalesce(n.total, 0) + coalesce(c.total, 0) - coalesce(p.paid, 0) as balance,
       greatest(r.deposit_required - coalesce(p.paid, 0), 0) as deposit_missing
  from public.reservations r
  left join lateral (select sum(n.rate_ttc) total from public.reservation_rooms rr
                       join public.reservation_room_nights n on n.reservation_room_id = rr.id where rr.reservation_id = r.id) n on true
  left join lateral (select sum(round(quantity * unit_price_ttc, 2)) total from public.reservation_charges where reservation_id = r.id) c on true
  left join lateral (select sum(amount) paid from public.payments where reservation_id = r.id) p on true;

create or replace view public.v_event_balance with (security_invoker = true) as
select e.id as event_id, e.reference, e.establishment_id, e.status,
       q.total_ttc as signed_ttc,
       coalesce(inv.invoiced, 0) as invoiced_ttc,
       coalesce(p.paid, 0) as paid,
       coalesce(q.total_ttc, 0) - coalesce(p.paid, 0) as balance,
       (select min(due_date) from public.payment_schedules s where s.event_id = e.id
          and s.amount_ttc > coalesce((select sum(amount) from public.payments x where x.schedule_id = s.id), 0)) as next_due_date
  from public.events e
  left join lateral (select total_ttc from public.quotes where event_id = e.id and status = 'accepte' order by accepted_at desc limit 1) q on true
  left join lateral (select sum(total_ttc) invoiced from public.invoices
                      where event_id = e.id and status = 'emise' and kind in ('acompte','intermediaire','finale','facture','avoir')) inv on true
  left join lateral (select sum(amount) paid from public.payments where event_id = e.id) p on true;

create or replace view public.v_invoice_balance with (security_invoker = true) as
select i.id as invoice_id, i.number, i.kind, i.issue_date, i.due_date, i.total_ttc,
       coalesce(p.paid, 0) as paid,
       i.total_ttc - coalesce(p.paid, 0) - coalesce(cr.credited, 0) as remaining,
       case when i.total_ttc - coalesce(p.paid, 0) - coalesce(cr.credited, 0) <= 0 then 'payee'
            when i.due_date < current_date then 'en_retard' else 'a_payer' end as payment_status
  from public.invoices i
  left join lateral (select sum(amount) paid from public.payments where invoice_id = i.id) p on true
  left join lateral (select -sum(total_ttc) credited from public.invoices a where a.credited_invoice_id = i.id and a.status = 'emise') cr on true
 where i.status = 'emise' and i.kind not in ('avoir','proforma');
