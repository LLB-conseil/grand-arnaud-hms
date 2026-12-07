-- =====================================================================
-- GRAND ARNAUD – HOTEL MANAGEMENT SYSTEM
-- Migration 0001 : fondations (établissement, utilisateurs, rôles,
-- permissions, journal d'audit, numérotation des documents)
-- =====================================================================

create extension if not exists btree_gist with schema extensions;
create extension if not exists pgcrypto with schema extensions;
set search_path = public, extensions;

-- ---------------------------------------------------------------------
-- Établissement (multi-établissement prévu dès l'origine)
-- ---------------------------------------------------------------------
create table public.establishments (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  legal_name    text,
  siret         text,
  vat_number    text,
  address_line  text,
  postal_code   text,
  city          text,
  country       text not null default 'FR',
  timezone      text not null default 'Europe/Paris',
  currency      char(3) not null default 'EUR',
  email         text,
  phone         text,
  website       text,
  logo_path     text,
  invoice_legal_mentions text,     -- mentions légales imprimées sur les factures
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Rôles et permissions
-- ---------------------------------------------------------------------
create type public.app_role as enum
  ('admin','direction','reception','commercial','housekeeping','technique','finance');

create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  email       text,
  phone       text,
  active      boolean not null default true,
  default_establishment_id uuid references public.establishments(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.user_roles (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  role        public.app_role not null,
  granted_by  uuid references public.profiles(id),
  granted_at  timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.permissions (
  code        text primary key,           -- ex. 'reservations.write'
  module      text not null,
  label       text not null
);

create table public.role_permissions (
  role        public.app_role not null,
  permission  text not null references public.permissions(code) on delete cascade,
  primary key (role, permission)
);

-- Droits individuels supplémentaires ou retirés (surcharge du rôle)
create table public.user_permission_overrides (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  permission  text not null references public.permissions(code) on delete cascade,
  granted     boolean not null,           -- true = ajout, false = retrait
  primary key (user_id, permission)
);

-- Vérifie une permission pour l'utilisateur connecté (contrôle côté serveur)
create or replace function public.has_perm(p_code text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  with me as (select auth.uid() as uid)
  select coalesce(
    (select o.granted from public.user_permission_overrides o, me
      where o.user_id = me.uid and o.permission = p_code),
    exists (
      select 1 from public.user_roles ur
      join public.profiles p on p.id = ur.user_id and p.active
      left join public.role_permissions rp on rp.role = ur.role
      , me
      where ur.user_id = me.uid
        and (ur.role = 'admin' or rp.permission = p_code)
    ),
    false)
$$;

create or replace function public.has_role(p_role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
                 where ur.user_id = auth.uid() and ur.role = p_role and p.active)
$$;

create or replace function public.my_permissions()
returns setof text language sql stable security definer set search_path = public as $$
  select code from public.permissions where public.has_perm(code)
$$;

-- Création automatique du profil à l'inscription (aucun rôle par défaut)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Horodatage générique
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;

create trigger trg_establishments_touch before update on public.establishments
  for each row execute function public.touch_updated_at();
create trigger trg_profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- Journal d'audit (append-only)
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  actor_id     uuid,                    -- null = système / automatisation
  action       text not null,           -- INSERT / UPDATE / DELETE / LOGIN / EXPORT / VALIDATE ...
  table_name   text,
  record_id    text,
  old_data     jsonb,
  new_data     jsonb,
  changed_keys text[],
  context      jsonb not null default '{}'::jsonb
);
create index audit_logs_record_idx on public.audit_logs (table_name, record_id);
create index audit_logs_time_idx on public.audit_logs (occurred_at desc);

create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb; v_new jsonb; v_keys text[]; v_id text;
begin
  if tg_op in ('UPDATE','DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT','UPDATE') then v_new := to_jsonb(new); end if;
  v_id := coalesce(v_new->>'id', v_old->>'id');
  if tg_op = 'UPDATE' then
    select array_agg(k) into v_keys from jsonb_object_keys(v_new) k
     where k <> 'updated_at' and v_new->k is distinct from v_old->k;
    if v_keys is null then return new; end if;   -- rien de significatif
  end if;
  insert into public.audit_logs (actor_id, action, table_name, record_id, old_data, new_data, changed_keys)
  values (auth.uid(), tg_op, tg_table_name, v_id, v_old, v_new, v_keys);
  return coalesce(new, old);
end $$;

-- Événements applicatifs (connexion, export, validation...) journalisés depuis le front ou les Edge Functions
create or replace function public.log_event(p_action text, p_context jsonb default '{}'::jsonb,
                                            p_table text default null, p_record text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Utilisateur non authentifié'; end if;
  if p_action not in ('LOGIN','LOGOUT','EXPORT','VALIDATE','SEND','PRINT','VIEW_SENSITIVE','AI_QUERY') then
    raise exception 'Action de journal non autorisée : %', p_action;
  end if;
  insert into public.audit_logs (actor_id, action, table_name, record_id, context)
  values (auth.uid(), p_action, p_table, p_record, coalesce(p_context, '{}'::jsonb));
end $$;

-- Le journal ne peut être ni modifié ni supprimé (sauf purge de conservation contrôlée)
create or replace function public.audit_logs_protect()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' and current_setting('app.audit_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'Le journal d''audit est en lecture seule';
end $$;
create trigger trg_audit_logs_protect before update or delete on public.audit_logs
  for each row execute function public.audit_logs_protect();

create or replace function public.purge_audit_logs(p_before timestamptz)
returns bigint language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
  if not public.has_role('admin') then raise exception 'Réservé à l''administrateur'; end if;
  if p_before > now() - interval '1 year' then
    raise exception 'Conservation minimale d''un an pour le journal d''audit';
  end if;
  perform set_config('app.audit_purge', 'on', true);
  delete from public.audit_logs where occurred_at < p_before;
  get diagnostics n = row_count;
  insert into public.audit_logs (actor_id, action, context)
  values (auth.uid(), 'PURGE', jsonb_build_object('before', p_before, 'rows', n));
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Numérotation chronologique continue des documents (factures, avoirs, devis…)
-- Verrou de ligne : pas de trou ni de doublon, même en concurrence.
-- ---------------------------------------------------------------------
create table public.document_counters (
  establishment_id uuid not null references public.establishments(id),
  series      text not null,            -- 'FAC', 'AV', 'DEV', 'CTR', 'RES', 'PRO'
  year        int  not null,
  last_value  int  not null default 0,
  primary key (establishment_id, series, year)
);

create or replace function public.next_document_number(p_establishment uuid, p_series text, p_date date default current_date)
returns text language plpgsql security definer set search_path = public as $$
declare v int; y int := extract(year from p_date);
begin
  insert into public.document_counters (establishment_id, series, year, last_value)
  values (p_establishment, p_series, y, 1)
  on conflict (establishment_id, series, year)
  do update set last_value = public.document_counters.last_value + 1
  returning last_value into v;
  return p_series || '-' || y || '-' || lpad(v::text, 5, '0');
end $$;
revoke execute on function public.next_document_number(uuid, text, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Paramètres applicatifs clé/valeur par établissement
-- ---------------------------------------------------------------------
create table public.settings (
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  key         text not null,
  value       jsonb not null,
  description text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id),
  primary key (establishment_id, key)
);
create trigger trg_settings_audit after insert or update or delete on public.settings
  for each row execute function public.audit_row();
create trigger trg_user_roles_audit after insert or update or delete on public.user_roles
  for each row execute function public.audit_row();
create trigger trg_user_perm_audit after insert or update or delete on public.user_permission_overrides
  for each row execute function public.audit_row();
create trigger trg_role_perm_audit after insert or update or delete on public.role_permissions
  for each row execute function public.audit_row();
