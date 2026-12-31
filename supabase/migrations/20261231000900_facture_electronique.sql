-- Facture électronique : identités contrôlées, mentions figées à l'émission, suivi du dépôt sur la plateforme agréée,
-- relevé des ventes hors facture électronique (particuliers, clients étrangers).

-- Clé de contrôle SIREN / SIRET (La Poste a sa propre règle)
create or replace function public.valid_siret(p text) returns boolean language plpgsql immutable set search_path = public as $$
declare s int := 0; d int; n int := length(p);
begin
  if p !~ '^(\d{9}|\d{14})$' then return false; end if;
  for i in 1..n loop
    d := substr(p, n - i + 1, 1)::int * case when i % 2 = 0 then 2 else 1 end;
    s := s + case when d > 9 then d - 9 else d end;
  end loop;
  if s % 10 = 0 then return n = 9 or public.valid_siret(left(p, 9)); end if;
  return n = 14 and left(p, 9) = '356000000' and (select sum(x::int) from regexp_split_to_table(p, '') x) % 5 = 0;
end $$;
create or replace function public.fr_vat(p_siren text) returns text language sql immutable set search_path = public as $$
  select 'FR' || lpad(((12 + 3 * (left(p_siren, 9)::bigint % 97)) % 97)::text, 2, '0') || left(p_siren, 9)
$$;

-- Société : SIRET nettoyé et vérifié
create or replace function public.trg_company_identity() returns trigger language plpgsql set search_path = public as $$
begin
  new.siret := nullif(regexp_replace(coalesce(new.siret, ''), '[^0-9A-Za-z]', '', 'g'), '');
  new.vat_number := nullif(upper(regexp_replace(coalesce(new.vat_number, ''), '[^0-9A-Za-z]', '', 'g')), '');
  new.country := upper(coalesce(nullif(trim(new.country), ''), 'FR'));
  if new.siret is not null and new.country = 'FR' and not public.valid_siret(new.siret) then
    raise exception 'Ce SIRET n''est pas valide : vérifiez les 14 chiffres (ou les 9 du SIREN)';
  end if;
  return new;
end $$;
drop trigger if exists trg_company_identity on public.companies;
create trigger trg_company_identity before insert or update of siret, vat_number, country on public.companies for each row execute function public.trg_company_identity();

-- Option pour la TVA sur les débits : mention obligatoire si le château l'a choisie
alter table public.establishments add column if not exists vat_on_debits boolean not null default false;

-- Émission : le vendeur doit être identifié, et la facture fige tout ce que la facture électronique demande
do $mig$ declare s text; n text; begin
  s := pg_get_functiondef('public.issue_invoice(uuid)'::regprocedure);
  if position('debits' in s) = 0 then
    n := replace(s, '''ville'', city, ''mentions'', invoice_legal_mentions)', '''ville'', city, ''pays'', coalesce(country, ''FR''), ''debits'', vat_on_debits, ''mentions'', invoice_legal_mentions)');
    if n = s then raise exception 'issue_invoice : vendeur, texte inattendu'; end if; s := n;
    n := replace(s, '(select jsonb_build_object(''nom'', co.name,', '(select jsonb_build_object(''type'', ''societe'', ''nom'', co.name,');
    if n = s then raise exception 'issue_invoice : société, texte inattendu'; end if; s := n;
    n := regexp_replace(s, '(if not exists \(select 1 from public\.invoice_items where invoice_id = p_invoice\) then raise exception ''Facture vide''; end if;)',
      '\1
  if i.kind <> ''proforma'' and exists (select 1 from public.establishments where id = i.establishment_id and (coalesce(legal_name, '''') = '''' or coalesce(siret, '''') = '''')) then
    raise exception ''Complétez la raison sociale et le SIRET du château dans Paramètres › Établissement avant d''''émettre une facture'';
  end if;');
    if n = s then raise exception 'issue_invoice : contrôle, texte inattendu'; end if;
    execute n;
  end if;
end $mig$;

-- Ce qui manque avant d'émettre ou de déposer une facture (rien n'est bloqué ici, l'écran prévient)
create or replace function public.invoice_missing(p_invoice uuid) returns text[] language plpgsql stable security definer set search_path = public as $$
declare i public.invoices; c public.companies; r text[] := '{}'; g record;
begin
  if not public.has_perm('billing.read') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  select * into i from public.invoices where id = p_invoice;
  if not found then raise exception 'Facture introuvable'; end if;
  if i.company_id is not null then
    select * into c from public.companies where id = i.company_id;
    if c.country = 'FR' and c.siret is null then r := r || 'le SIRET de la société'::text; end if;
    if c.country <> 'FR' and c.vat_number is null then r := r || 'le numéro de TVA de la société'::text; end if;
    if coalesce(c.address_line, '') = '' or coalesce(c.postal_code, '') = '' or coalesce(c.city, '') = '' then r := r || 'l''adresse de la société'::text; end if;
  else
    select coalesce(x.address_line, k.address_line) a, coalesce(x.city, k.city) v into g from (select 1) z left join public.guests x on x.id = i.guest_id left join public.contacts k on k.id = i.contact_id;
    if coalesce(g.a, '') = '' or coalesce(g.v, '') = '' then r := r || 'l''adresse du client'::text; end if;
  end if;
  return r;
end $$;

-- Suivi sur la plateforme agréée
alter table public.invoices drop constraint if exists invoices_einvoice_status_chk;
alter table public.invoices add constraint invoices_einvoice_status_chk check (einvoice_status is null or einvoice_status in ('deposee', 'acceptee', 'refusee', 'encaissee')) not valid;
create or replace function public.set_einvoice_status(p_invoice uuid, p_status text, p_platform text default null, p_ref text default null) returns void language plpgsql security definer set search_path = public as $$
declare i public.invoices;
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  select * into i from public.invoices where id = p_invoice for update;
  if not found or i.status <> 'emise' or i.kind = 'proforma' then raise exception 'Seule une facture émise se dépose sur la plateforme'; end if;
  if i.company_id is null then raise exception 'Facture d''un particulier : elle ne passe pas par la plateforme, elle figure dans le relevé des ventes'; end if;
  if p_status is not null and p_status not in ('deposee', 'acceptee', 'refusee', 'encaissee') then raise exception 'Statut inconnu'; end if;
  update public.invoices set einvoice_status = p_status, einvoice_platform = coalesce(nullif(trim(p_platform), ''), einvoice_platform), einvoice_ref = coalesce(nullif(trim(p_ref), ''), einvoice_ref) where id = p_invoice;
end $$;

-- Relevé des ventes hors facture électronique, par jour et par taux ; encaissements correspondants
create or replace function public.ereporting(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_est uuid := coalesce((select pr.default_establishment_id from public.profiles pr where pr.id = auth.uid()), (select e.id from public.establishments e order by e.created_at limit 1));
begin
  if not public.has_perm('billing.read') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  return jsonb_build_object(
    'ventes', (select coalesce(jsonb_agg(z order by z.jour, z.client, z.taux), '[]') from (
      select i.issue_date jour, case when i.company_id is null then 'particulier' else 'etranger' end client, (b->>'rate')::numeric taux, count(distinct i.id) factures, sum((b->>'base_ht')::numeric) ht, sum((b->>'vat')::numeric) tva
        from public.invoices i left join public.companies c on c.id = i.company_id, jsonb_array_elements(i.vat_breakdown) b
       where i.establishment_id = v_est and i.status = 'emise' and i.kind <> 'proforma' and i.issue_date between p_from and p_to and (i.company_id is null or c.country <> 'FR')
       group by 1, 2, 3) z),
    'encaissements', (select coalesce(jsonb_agg(z order by z.jour, z.mode), '[]') from (
      select p.received_on jour, coalesce(m.name, '—') mode, count(*) nombre, sum(p.amount) ttc
        from public.payments p left join public.payment_methods m on m.id = p.method_id
        left join public.reservation_folios f on f.id = p.folio_id left join public.events e on e.id = p.event_id left join public.invoices i on i.id = p.invoice_id
        left join public.companies c on c.id = coalesce(i.company_id, f.company_id, e.company_id)
       where p.establishment_id = v_est and p.received_on between p_from and p_to and (c.id is null or c.country <> 'FR')
       group by 1, 2) z));
end $$;

do $$ declare f text; begin
  foreach f in array array['invoice_missing(uuid)', 'set_einvoice_status(uuid,text,text,text)', 'ereporting(date,date)', 'valid_siret(text)', 'fr_vat(text)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
