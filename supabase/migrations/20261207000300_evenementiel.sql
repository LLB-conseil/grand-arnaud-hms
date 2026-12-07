-- =====================================================================
-- Migration 0003 : CRM, événements (mariages, séminaires, privés),
-- espaces, catalogue, prestataires, tâches, fiches de fonction
-- =====================================================================
set search_path = public, extensions;

-- ---------------------------------------------------------------------
-- CRM
-- ---------------------------------------------------------------------
create table public.companies (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  name             text not null,
  siret            text,
  vat_number       text,
  kind             text not null default 'entreprise' check (kind in ('entreprise','agence','partenaire','institution','autre')),
  address_line     text, postal_code text, city text, country text default 'FR',
  billing_email    text,
  phone            text,
  website          text,
  notes            text,
  created_at       timestamptz not null default now()
);
alter table public.guests add constraint guests_company_fk foreign key (company_id) references public.companies(id) on delete set null;

create type public.contact_category as enum
  ('prospect_mariage','client_mariage','prospect_seminaire','client_seminaire','entreprise',
   'agence','partenaire','prestataire','particulier');

create table public.contacts (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  company_id       uuid references public.companies(id) on delete set null,
  guest_id         uuid references public.guests(id) on delete set null,   -- lien avec la fiche hébergement
  category         public.contact_category not null,
  first_name       text,
  last_name        text not null,
  partner_first_name text,                 -- mariage : second(e) marié(e)
  partner_last_name  text,
  job_title        text,
  email            text,
  phone            text,
  address_line     text, postal_code text, city text,
  source           text,                    -- origine du contact : site, salon, bouche-à-oreille, agence…
  marketing_consent boolean not null default false,
  anonymized_at    timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index contacts_search_idx on public.contacts
  using gin (to_tsvector('simple', coalesce(first_name,'')||' '||coalesce(last_name,'')||' '||coalesce(email,'')||' '||coalesce(phone,'')));
create trigger trg_contacts_touch before update on public.contacts for each row execute function public.touch_updated_at();
create trigger trg_contacts_audit after insert or update or delete on public.contacts for each row execute function public.audit_row();
alter table public.interactions add constraint interactions_contact_fk foreign key (contact_id) references public.contacts(id) on delete cascade;

create table public.event_types (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  code             text not null,
  name             text not null,
  activity         text not null check (activity in ('mariage','seminaire','evenement_prive','autre')),
  default_checklist jsonb not null default '[]'::jsonb,  -- [{label, offset_days, role}]
  unique (establishment_id, code)
);

create type public.pipeline_stage as enum
  ('nouveau','demande_recue','qualification','visite_programmee','devis_envoye','relance',
   'negociation','option','confirme','perdu','termine');

create table public.leads (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  contact_id       uuid not null references public.contacts(id),
  company_id       uuid references public.companies(id),
  event_type_id    uuid references public.event_types(id),
  title            text not null,
  stage            public.pipeline_stage not null default 'nouveau',
  desired_date     date,
  desired_date_alt date,
  guests_count     int,
  budget_estimate  numeric(12,2),
  needs            text,
  owner_id         uuid references public.profiles(id),
  next_action      text,
  next_action_at   date,
  lost_reason      text,
  stage_changed_at timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index leads_stage_idx on public.leads (establishment_id, stage);
create trigger trg_leads_touch before update on public.leads for each row execute function public.touch_updated_at();
create trigger trg_leads_audit after insert or update or delete on public.leads for each row execute function public.audit_row();
create or replace function public.trg_leads_stage() returns trigger language plpgsql set search_path = public as $$
begin if new.stage is distinct from old.stage then new.stage_changed_at := now(); end if; return new; end $$;
create trigger trg_leads_stage before update of stage on public.leads for each row execute function public.trg_leads_stage();
alter table public.interactions add constraint interactions_lead_fk foreign key (lead_id) references public.leads(id) on delete cascade;

-- ---------------------------------------------------------------------
-- Espaces (salles, parc, chapelle…) – données saisies par l'administrateur
-- ---------------------------------------------------------------------
create table public.event_spaces (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  name             text not null,
  description      text,
  surface_m2       numeric(8,2),
  capacities       jsonb not null default '{}'::jsonb,   -- {"theatre":..,"banquet":..,"cocktail":..,"u":..}
  equipment        text[] not null default '{}',
  constraints      text,
  photo_paths      text[] not null default '{}',
  indoor           boolean,
  active           boolean not null default true,
  sort_order       int not null default 0,
  unique (establishment_id, name)
);

-- ---------------------------------------------------------------------
-- Dossiers événementiels
-- ---------------------------------------------------------------------
create type public.event_status as enum ('demande','option','confirme','en_cours','termine','annule','perdu');
create table public.events (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  reference        text not null,
  lead_id          uuid references public.leads(id) on delete set null,
  event_type_id    uuid not null references public.event_types(id),
  contact_id       uuid not null references public.contacts(id),
  company_id       uuid references public.companies(id),
  title            text not null,
  status           public.event_status not null default 'demande',
  start_at         timestamptz not null,
  end_at           timestamptz not null,
  setup_start_at   timestamptz,               -- installation
  teardown_end_at  timestamptz,               -- démontage / remise en état
  guests_count     int,
  beds_needed      int,                       -- mariage : couchages
  seminar_format   text check (seminar_format in ('journee_etude','residentiel','demi_journee','reunion','team_building','evenement_pro','privatisation')),
  days_count       int,
  budget           numeric(12,2),
  option_expires_at date,
  owner_id         uuid references public.profiles(id),
  day_of_info      text,                      -- infos utiles jour J
  internal_notes   text,
  details          jsonb not null default '{}'::jsonb,   -- champs spécifiques (restauration, pauses, matériel…)
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (establishment_id, reference),
  check (end_at > start_at),
  check (setup_start_at is null or setup_start_at <= start_at),
  check (teardown_end_at is null or teardown_end_at >= end_at)
);
create index events_dates_idx on public.events (establishment_id, start_at);
create trigger trg_events_touch before update on public.events for each row execute function public.touch_updated_at();
create trigger trg_events_audit after insert or update or delete on public.events for each row execute function public.audit_row();
create or replace function public.events_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reference is null or new.reference = '' then
    new.reference := public.next_document_number(new.establishment_id, 'EVT', coalesce(new.start_at::date, current_date));
  end if;
  return new;
end $$;
create trigger trg_events_ref before insert on public.events for each row execute function public.events_before_insert();

alter table public.groups add constraint groups_event_fk foreign key (event_id) references public.events(id) on delete set null;

-- Occupation des espaces : plusieurs espaces, plusieurs créneaux, montage/démontage inclus.
-- Contrainte d'exclusion : aucun chevauchement sur un même espace pour des créneaux « fermes ».
create table public.event_space_bookings (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid references public.events(id) on delete cascade,
  space_id         uuid not null references public.event_spaces(id),
  usage            text not null default 'evenement' check (usage in ('evenement','installation','demontage','visite','fermeture','indisponibilite')),
  slot             tstzrange not null,
  layout           text,                      -- configuration : théâtre, banquet, U…
  attendees        int,
  firm             boolean not null default false,  -- true dès option/confirmation
  notes            text,
  check (not isempty(slot)),
  check (event_id is not null or usage in ('fermeture','indisponibilite','visite')),
  constraint space_no_overlap exclude using gist (space_id with =, slot with &&) where (firm)
);
create index esb_event_idx on public.event_space_bookings (event_id);

-- Automatisation n°3 : confirmation/option d'un événement => espaces bloqués
create or replace function public.trg_events_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    begin
      update public.event_space_bookings
         set firm = new.status in ('option','confirme','en_cours','termine')
       where event_id = new.id;
    exception when exclusion_violation then
      raise exception 'Conflit d''espace : un autre événement occupe déjà un espace sur ces créneaux'
        using errcode = 'P0001', hint = 'CONFLIT_ESPACE';
    end;
    if new.status in ('annule','perdu') then
      update public.groups set status = 'annule' where event_id = new.id and status <> 'termine';
    end if;
  end if;
  return new;
end $$;
create trigger trg_events_status after update of status on public.events
  for each row execute function public.trg_events_status();

create or replace function public.trg_esb_firm_default() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.event_id is null then new.firm := true;
  else select status in ('option','confirme','en_cours','termine') into new.firm from public.events where id = new.event_id;
  end if;
  return new;
exception when exclusion_violation then
  raise exception 'Conflit d''espace' using errcode = 'P0001', hint = 'CONFLIT_ESPACE';
end $$;
create trigger trg_esb_firm_default before insert on public.event_space_bookings
  for each row execute function public.trg_esb_firm_default();

-- ---------------------------------------------------------------------
-- Catalogue des prestations, prix versionnés par grille
-- ---------------------------------------------------------------------
create table public.catalog_categories (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  code             text not null,
  name             text not null,
  revenue_nature   text not null,      -- nature de CA pour le compte d'exploitation
  sort_order       int not null default 0,
  unique (establishment_id, code)
);

create table public.catalog_items (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  category_id      uuid not null references public.catalog_categories(id),
  reference        text not null,
  name             text not null,
  description      text,
  unit             text not null default 'unite' check (unit in ('unite','personne','nuit','chambre_nuit','jour','demi_journee','heure','forfait','bouteille')),
  vat_rate         numeric(5,2) not null,
  internal_cost_ht numeric(10,2),
  space_id         uuid references public.event_spaces(id),
  active           boolean not null default true,
  unique (establishment_id, reference)
);

create table public.price_lists (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  code             text not null,     -- standard, mariage, seminaire, pro, particulier, haute_saison, basse_saison, weekend, semaine
  name             text not null,
  priority         int not null default 0,
  unique (establishment_id, code)
);

create table public.catalog_prices (
  id               uuid primary key default gen_random_uuid(),
  item_id          uuid not null references public.catalog_items(id) on delete cascade,
  price_list_id    uuid not null references public.price_lists(id) on delete cascade,
  price_ht         numeric(10,2) not null check (price_ht >= 0),
  valid_from       date not null default current_date,
  valid_to         date,
  check (valid_to is null or valid_to > valid_from),
  constraint catalog_prices_no_overlap exclude using gist
    (item_id with =, price_list_id with =, daterange(valid_from, valid_to, '[)') with &&)
);
create trigger trg_catalog_prices_audit after insert or update or delete on public.catalog_prices
  for each row execute function public.audit_row();

-- Prix applicable : grille demandée, sinon grille standard
create or replace function public.catalog_price(p_item uuid, p_price_list_code text, p_date date)
returns numeric language sql stable set search_path = public as $$
  select cp.price_ht from public.catalog_prices cp
    join public.price_lists pl on pl.id = cp.price_list_id
   where cp.item_id = p_item and pl.code in (p_price_list_code, 'standard')
     and cp.valid_from <= p_date and (cp.valid_to is null or cp.valid_to > p_date)
   order by (pl.code = p_price_list_code) desc
   limit 1
$$;

-- Prestations commandées sur le dossier (le « bon de commande » vivant)
create table public.event_services (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.events(id) on delete cascade,
  item_id          uuid references public.catalog_items(id),
  label            text not null,
  service_date     date,
  service_time     time,
  quantity         numeric(10,2) not null default 1,
  unit_price_ht    numeric(10,2) not null,
  vat_rate         numeric(5,2) not null,
  notes            text,
  sort_order       int not null default 0
);

-- ---------------------------------------------------------------------
-- Prestataires (répertoire commun : événementiel + fournisseurs)
-- ---------------------------------------------------------------------
create table public.suppliers (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  name             text not null,
  kind             text not null default 'fournisseur' check (kind in ('traiteur','photographe','dj','fleuriste','decorateur','technicien','animateur','fournisseur','autre')),
  siret            text, vat_number text,
  contact_name     text, email text, phone text,
  address_line     text, postal_code text, city text,
  iban_last4       text,                   -- jamais l'IBAN complet ici
  default_category_id uuid,               -- FK ajoutée en 0005
  rates_notes      text,
  notes            text,
  active           boolean not null default true,
  created_at       timestamptz not null default now()
);
create index suppliers_name_idx on public.suppliers (establishment_id, lower(name));
alter table public.maintenance_tickets add constraint tickets_supplier_fk foreign key (supplier_id) references public.suppliers(id);

create table public.event_suppliers (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.events(id) on delete cascade,
  supplier_id      uuid not null references public.suppliers(id),
  role             text,
  arrival_time     timestamptz,
  amount_ht        numeric(10,2),
  billed_to        text check (billed_to in ('chateau','client')),
  notes            text
);

-- ---------------------------------------------------------------------
-- Tâches, planning et checklists
-- ---------------------------------------------------------------------
create table public.event_tasks (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.events(id) on delete cascade,
  label            text not null,
  kind             text not null default 'tache' check (kind in ('tache','visite','rendez_vous','degustation','installation','jour_j','demontage','remise_en_etat')),
  due_at           timestamptz,
  assigned_to      uuid references public.profiles(id),
  assigned_role    public.app_role,
  status           public.task_status not null default 'a_faire',
  auto_generated   boolean not null default false,
  done_at          timestamptz,
  created_at       timestamptz not null default now()
);
create index event_tasks_due_idx on public.event_tasks (due_at) where status in ('a_faire','en_cours');

-- Automatisation n°1 : événement confirmé => tâches de la checklist type
create or replace function public.generate_event_tasks(p_event uuid)
returns int language plpgsql security definer set search_path = public as $$
declare e record; t jsonb; n int := 0;
begin
  select ev.*, et.default_checklist into e from public.events ev join public.event_types et on et.id = ev.event_type_id where ev.id = p_event;
  if exists (select 1 from public.event_tasks where event_id = p_event and auto_generated) then return 0; end if;
  for t in select * from jsonb_array_elements(e.default_checklist) loop
    insert into public.event_tasks (event_id, label, kind, due_at, assigned_role, auto_generated)
    values (p_event, t->>'label', coalesce(t->>'kind','tache'),
            e.start_at + make_interval(days => coalesce((t->>'offset_days')::int, 0)),
            nullif(t->>'role','')::public.app_role, true);
    n := n + 1;
  end loop;
  return n;
end $$;

create table public.event_documents (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.events(id) on delete cascade,
  kind             text not null check (kind in ('plan','menu','contrat_prestataire','planning','photo','autre')),
  title            text not null,
  storage_path     text not null,            -- bucket privé « event-documents »
  uploaded_by      uuid references public.profiles(id) default auth.uid(),
  uploaded_at      timestamptz not null default now()
);

-- Fiches de fonction versionnées (instantané figé à chaque génération)
create table public.event_function_sheets (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.events(id) on delete cascade,
  version          int not null,
  content          jsonb not null,
  changes_summary  text,
  generated_at     timestamptz not null default now(),
  generated_by     uuid,
  unique (event_id, version)
);

create or replace function public.build_function_sheet(p_event uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'reference', e.reference, 'titre', e.title, 'type', et.name, 'statut', e.status,
    'client', concat_ws(' ', c.first_name, c.last_name,
                        case when c.partner_last_name is not null then '& '||concat_ws(' ', c.partner_first_name, c.partner_last_name) end),
    'societe', co.name,
    'debut', e.start_at, 'fin', e.end_at, 'installation', e.setup_start_at, 'demontage', e.teardown_end_at,
    'participants', e.guests_count, 'couchages', e.beds_needed,
    'referent', p.full_name,
    'consignes', e.day_of_info,
    'details', e.details,
    'espaces', coalesce((select jsonb_agg(jsonb_build_object('espace', s.name, 'usage', b.usage,
                          'debut', lower(b.slot), 'fin', upper(b.slot), 'configuration', b.layout, 'personnes', b.attendees)
                          order by lower(b.slot))
                         from public.event_space_bookings b join public.event_spaces s on s.id = b.space_id
                         where b.event_id = e.id), '[]'::jsonb),
    'prestations', coalesce((select jsonb_agg(jsonb_build_object('libelle', sv.label, 'date', sv.service_date,
                          'heure', sv.service_time, 'quantite', sv.quantity, 'notes', sv.notes)
                          order by sv.service_date, sv.service_time, sv.sort_order)
                         from public.event_services sv where sv.event_id = e.id), '[]'::jsonb),
    'prestataires', coalesce((select jsonb_agg(jsonb_build_object('nom', su.name, 'type', su.kind, 'role', es.role,
                          'arrivee', es.arrival_time, 'telephone', su.phone))
                         from public.event_suppliers es join public.suppliers su on su.id = es.supplier_id
                         where es.event_id = e.id), '[]'::jsonb),
    'hebergement', coalesce((select jsonb_agg(jsonb_build_object('groupe', g.name, 'arrivee', g.arrival_date,
                          'depart', g.departure_date, 'chambres', g.rooms_blocked))
                         from public.groups g where g.event_id = e.id), '[]'::jsonb),
    'checklist', coalesce((select jsonb_agg(jsonb_build_object('tache', t.label, 'echeance', t.due_at, 'statut', t.status)
                          order by t.due_at)
                         from public.event_tasks t where t.event_id = e.id), '[]'::jsonb)
  )
  from public.events e
  join public.event_types et on et.id = e.event_type_id
  join public.contacts c on c.id = e.contact_id
  left join public.companies co on co.id = e.company_id
  left join public.profiles p on p.id = e.owner_id
  where e.id = p_event
$$;

-- Génère une nouvelle version uniquement si le contenu a changé
create or replace function public.generate_function_sheet(p_event uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_new jsonb := public.build_function_sheet(p_event); v_last record; v_ver int;
begin
  if v_new is null then raise exception 'Dossier introuvable'; end if;
  select version, content into v_last from public.event_function_sheets where event_id = p_event order by version desc limit 1;
  if found and v_last.content = v_new then return v_last.version; end if;
  v_ver := coalesce(v_last.version, 0) + 1;
  insert into public.event_function_sheets (event_id, version, content, changes_summary, generated_by)
  values (p_event, v_ver, v_new,
          case when v_last.version is null then 'Création' else
            (select string_agg(k, ', ') from jsonb_object_keys(v_new) k where v_new->k is distinct from v_last.content->k) end,
          auth.uid());
  return v_ver;
end $$;
