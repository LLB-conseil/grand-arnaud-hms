-- Modèles de devis, et cohabitation avec LabEvent (qui garde ses propres devis et sa numérotation)

-- 1. Origine du devis : ceux repris de LabEvent s'y gèrent toujours, le PMS ne les envoie pas
alter table public.quotes add column if not exists origin text not null default 'pms' check (origin in ('pms', 'labevent'));
alter table public.quotes add column if not exists photo_paths text[] not null default '{}';
update public.quotes set origin = 'labevent' where number ~ '^DEV-20\d\d-1\d{4}(/\d+)?$' and origin <> 'labevent';

-- 2. Numéros distincts de ceux de LabEvent (DEV-, FAC-) : DGA- pour les devis, FGA- pour les factures, AGA- pour les avoirs.
--    Les compteurs déjà utilisés restent en place, aucun document existant n'est renuméroté.
do $mig$
declare s text; n text;
begin
  s := pg_get_functiondef('public.mark_quote_sent(uuid)'::regprocedure);
  n := replace(s, 'next_document_number(q.establishment_id, ''DEV'')', 'next_document_number(q.establishment_id, ''DGA'')');
  if n = s and position('''DGA''' in s) = 0 then raise exception 'mark_quote_sent : texte inattendu'; end if;
  execute n;
  s := pg_get_functiondef('public.issue_invoice(uuid)'::regprocedure);
  n := replace(s, 'when ''avoir'' then ''AV'' when ''proforma'' then ''PRO'' else ''FAC'' end', 'when ''avoir'' then ''AGA'' when ''proforma'' then ''PRO'' else ''FGA'' end');
  if n = s and position('''FGA''' in s) = 0 then raise exception 'issue_invoice : texte inattendu'; end if;
  execute n;
  -- une nouvelle version garde les photos
  s := pg_get_functiondef('public.revise_quote(uuid)'::regprocedure);
  if position('photo_paths' in s) = 0 then
    n := regexp_replace(s, 'global_discount_pct,\s*deposit_pct\)', 'global_discount_pct, deposit_pct, photo_paths)');
    n := regexp_replace(n, 'current_date \+ 30,\s*global_discount_pct,\s*deposit_pct', 'current_date + 30, global_discount_pct, deposit_pct, photo_paths');
    if (length(n) - length(replace(n, 'photo_paths', ''))) / 11 <> 2 then raise exception 'revise_quote : texte inattendu'; end if;
    execute n;
  end if;
end $mig$;

-- 3. Modèles
create table if not exists public.quote_templates (
  id               uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  name             text not null check (length(trim(name)) > 0),
  activity         public.revenue_activity not null,
  intro_text       text,
  commercial_terms text,
  cancellation_terms text,
  payment_terms    text,
  deposit_pct      numeric(5,2) not null default 30 check (deposit_pct between 0 and 100),
  validity_days    int not null default 30 check (validity_days between 1 and 365),
  photo_paths      text[] not null default '{}' check (cardinality(photo_paths) <= 6),
  active           boolean not null default true,
  sort_order       int not null default 0,
  updated_at       timestamptz not null default now(),
  unique (establishment_id, name)
);
create table if not exists public.quote_template_items (
  id            uuid primary key default gen_random_uuid(),
  template_id   uuid not null references public.quote_templates(id) on delete cascade,
  section       text,
  label         text not null check (length(trim(label)) > 0),
  description   text,
  nature        public.revenue_nature not null default 'prestation',
  per_person    boolean not null default false,     -- quantité multipliée par le nombre de participants
  quantity      numeric(10,2) not null default 1 check (quantity >= 0),
  unit          text,
  unit_price_ht numeric(10,2) not null check (unit_price_ht >= 0),
  vat_rate      numeric(5,2) not null check (vat_rate >= 0),
  sort_order    int not null default 0
);
create index if not exists quote_template_items_tpl_idx on public.quote_template_items (template_id, sort_order);
drop trigger if exists trg_quote_templates_touch on public.quote_templates;
create trigger trg_quote_templates_touch before update on public.quote_templates for each row execute function public.touch_updated_at();

alter table public.quote_templates enable row level security;
alter table public.quote_template_items enable row level security;
revoke all on public.quote_templates, public.quote_template_items from anon;
do $$ declare t text; begin
  foreach t in array array['quote_templates', 'quote_template_items'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.has_perm(''quotes.read'')) or (select public.has_perm(''catalog.write'')))', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.has_perm(''catalog.write''))) with check ((select public.has_perm(''catalog.write'')))', t || '_write', t);
  end loop;
end $$;

-- 4. Un devis complet depuis un modèle. Les prestations du dossier sont remplies aussi si elles sont vides (fiche de fonction).
create or replace function public.create_quote_from_template(p_event uuid, p_template uuid, p_guests int default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare e record; t public.quote_templates; v_q uuid; v_guests int;
begin
  if not public.has_perm('quotes.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  select ev.* into e from public.events ev where ev.id = p_event;
  if not found then raise exception 'Dossier introuvable'; end if;
  if e.status in ('perdu', 'annule', 'termine') then raise exception 'Ce dossier est clos : rouvrez-le avant de créer un devis'; end if;
  select * into t from public.quote_templates where id = p_template and active and establishment_id = e.establishment_id;
  if not found then raise exception 'Modèle introuvable ou désactivé'; end if;
  v_guests := coalesce(p_guests, e.guests_count);
  if coalesce(v_guests, 0) <= 0 and exists (select 1 from public.quote_template_items where template_id = t.id and per_person) then
    raise exception 'Indiquez le nombre de participants : ce modèle contient des prix par personne';
  end if;
  insert into public.quotes (establishment_id, event_id, lead_id, contact_id, company_id, activity, price_list_code, title, valid_until,
                             intro_text, commercial_terms, cancellation_terms, payment_terms, deposit_pct, photo_paths)
  values (e.establishment_id, e.id, e.lead_id, e.contact_id, e.company_id, t.activity,
          case t.activity when 'mariage' then 'mariage' when 'seminaire' then 'seminaire' else 'standard' end, e.title, current_date + t.validity_days,
          t.intro_text, t.commercial_terms, t.cancellation_terms, t.payment_terms, t.deposit_pct, t.photo_paths)
  returning id into v_q;
  insert into public.quote_items (quote_id, section, label, description, nature, quantity, unit, unit_price_ht, vat_rate, sort_order)
  select v_q, i.section, i.label, i.description, i.nature, i.quantity * case when i.per_person then v_guests else 1 end, i.unit, i.unit_price_ht, i.vat_rate, i.sort_order
    from public.quote_template_items i where i.template_id = t.id;
  if not exists (select 1 from public.event_services where event_id = e.id) then
    insert into public.event_services (event_id, label, quantity, unit_price_ht, vat_rate, notes, sort_order)
    select e.id, i.label, i.quantity * case when i.per_person then v_guests else 1 end, i.unit_price_ht, i.vat_rate, i.description, i.sort_order
      from public.quote_template_items i where i.template_id = t.id;
  end if;
  return v_q;
end $$;
revoke execute on function public.create_quote_from_template(uuid, uuid, int) from public, anon;
grant execute on function public.create_quote_from_template(uuid, uuid, int) to authenticated;

-- 5. Photos des devis : dossier « devis/ » du stockage privé « branding »
do $$ begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    execute $p$drop policy if exists "gah_devis_photos_i" on storage.objects$p$;
    execute $p$create policy "gah_devis_photos_i" on storage.objects for insert to authenticated
      with check (bucket_id = 'branding' and name like 'devis/%' and (select public.has_perm('catalog.write')))$p$;
  end if;
end $$;

-- 6. Enregistrement d'un modèle avec toutes ses lignes, en une seule fois
create or replace function public.save_quote_template(p jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare v_id uuid := nullif(p->>'id', '')::uuid;
begin
  if not public.has_perm('catalog.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'Ajoutez au moins une prestation'; end if;
  if v_id is null then
    insert into public.quote_templates (establishment_id, name, activity, sort_order)
    values ((p->>'establishment_id')::uuid, p->>'name', (p->>'activity')::public.revenue_activity, (select coalesce(max(sort_order), 0) + 1 from public.quote_templates)) returning id into v_id;
  end if;
  update public.quote_templates set name = p->>'name', activity = (p->>'activity')::public.revenue_activity, active = coalesce((p->>'active')::boolean, true),
         intro_text = nullif(trim(p->>'intro_text'), ''), commercial_terms = nullif(trim(p->>'commercial_terms'), ''), cancellation_terms = nullif(trim(p->>'cancellation_terms'), ''),
         payment_terms = nullif(trim(p->>'payment_terms'), ''), deposit_pct = (p->>'deposit_pct')::numeric, validity_days = (p->>'validity_days')::int,
         photo_paths = array(select jsonb_array_elements_text(coalesce(p->'photo_paths', '[]')))
   where id = v_id;
  if not found then raise exception 'Modèle introuvable'; end if;
  delete from public.quote_template_items where template_id = v_id;
  insert into public.quote_template_items (template_id, section, label, description, nature, per_person, quantity, unit, unit_price_ht, vat_rate, sort_order)
  select v_id, nullif(trim(i->>'section'), ''), i->>'label', nullif(trim(i->>'description'), ''), (i->>'nature')::public.revenue_nature, coalesce((i->>'per_person')::boolean, false),
         (i->>'quantity')::numeric, case when (i->>'per_person')::boolean then 'personne' end, (i->>'unit_price_ht')::numeric, (i->>'vat_rate')::numeric, n
    from jsonb_array_elements(p->'items') with ordinality x(i, n);
  return v_id;
end $$;
revoke execute on function public.save_quote_template(jsonb) from public, anon;
grant execute on function public.save_quote_template(jsonb) to authenticated;
