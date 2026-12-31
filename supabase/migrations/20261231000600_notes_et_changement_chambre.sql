-- Séjours individuels : plusieurs notes par séjour, transfert de frais, changement de chambre en cours de séjour.
-- Convention : folio_id vide = note principale, réglée par le client du séjour (tout l'existant reste donc valable).

create table if not exists public.reservation_folios (
  id             uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  position       int not null check (position between 2 and 9),
  name           text not null check (length(trim(name)) between 1 and 80),
  guest_id       uuid references public.guests(id),
  company_id     uuid references public.companies(id),
  created_at     timestamptz not null default now(),
  unique (reservation_id, position),
  check (guest_id is null or company_id is null)
);
alter table public.reservation_folios enable row level security;
revoke all on public.reservation_folios from anon, authenticated;
grant select on public.reservation_folios to authenticated;
drop policy if exists reservation_folios_select on public.reservation_folios;
create policy reservation_folios_select on public.reservation_folios for select to authenticated using ((select public.has_perm('billing.read')));

alter table public.reservation_charges add column if not exists folio_id uuid references public.reservation_folios(id);
alter table public.reservation_charges add column if not exists transferred_from uuid references public.reservations(id) on delete set null;
alter table public.reservation_room_nights add column if not exists folio_id uuid references public.reservation_folios(id);
alter table public.reservation_room_nights add column if not exists invoiced_in uuid references public.invoices(id);
alter table public.payments add column if not exists folio_id uuid references public.reservation_folios(id);
alter table public.invoices add column if not exists folio_id uuid references public.reservation_folios(id);
alter table public.reservation_rooms add column if not exists moved_at timestamptz;      -- changement de chambre effectué
alter table public.reservation_rooms add column if not exists move_reason text;
create index if not exists reservation_charges_folio_idx on public.reservation_charges (folio_id) where folio_id is not null;
create index if not exists rr_nights_folio_idx on public.reservation_room_nights (folio_id) where folio_id is not null;
create index if not exists rr_nights_invoiced_idx on public.reservation_room_nights (invoiced_in) where invoiced_in is not null;
create index if not exists payments_folio_idx on public.payments (folio_id) where folio_id is not null;
create index if not exists invoices_folio_idx on public.invoices (folio_id) where folio_id is not null;

-- Nuits déjà facturées par le passé
update public.reservation_room_nights n set invoiced_in = i.id
  from public.reservation_rooms rr join public.invoices i on i.reservation_id = rr.reservation_id and i.kind = 'facture'
 where rr.id = n.reservation_room_id and n.invoiced_in is null and public.invoice_alive(i.id);

-- ---------- Garde-fous ----------
create or replace function public.trg_folio_same_reservation() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.folio_id is not null and not exists (select 1 from public.reservation_folios where id = new.folio_id and reservation_id = new.reservation_id) then
    raise exception 'Cette note appartient à un autre séjour';
  end if;
  return new;
end $$;
drop trigger if exists trg_charges_folio on public.reservation_charges;
create trigger trg_charges_folio before insert or update of folio_id, reservation_id on public.reservation_charges for each row when (new.folio_id is not null) execute function public.trg_folio_same_reservation();
drop trigger if exists trg_payments_folio on public.payments;
create trigger trg_payments_folio before insert or update of folio_id, reservation_id on public.payments for each row when (new.folio_id is not null) execute function public.trg_folio_same_reservation();

-- Une nuit facturée ne change plus ; une nuit ajoutée suit la note des autres nuits de la chambre
create or replace function public.trg_nights_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare v_n int; v_f uuid;
begin
  if tg_op = 'INSERT' then
    if new.folio_id is null then
      select count(distinct coalesce(folio_id, '00000000-0000-0000-0000-000000000000')), max(folio_id::text)::uuid into v_n, v_f
        from public.reservation_room_nights where reservation_room_id = new.reservation_room_id;
      if v_n = 1 then new.folio_id := v_f; end if;
    end if;
    return new;
  end if;
  if old.invoiced_in is not null and current_setting('app.sejour', true) is distinct from 'on' then
    raise exception 'La nuit du % est déjà facturée : faites un avoir avant de changer les dates, le prix ou la note.', to_char(old.stay_date, 'DD/MM/YYYY') using errcode = 'P0001', hint = 'DOCUMENT_FIGE';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists trg_nights_guard on public.reservation_room_nights;
create trigger trg_nights_guard before insert or update or delete on public.reservation_room_nights for each row execute function public.trg_nights_guard();

create or replace function public.trg_charges_frozen() returns trigger language plpgsql set search_path = public as $$
begin
  if old.invoiced_in is not null and current_setting('app.sejour', true) is distinct from 'on' then
    raise exception 'Cet extra figure déjà sur une facture : il ne peut plus être modifié. Faites un avoir si besoin.' using errcode = 'P0001', hint = 'DOCUMENT_FIGE';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- Avoir émis : les nuits et extras de la facture annulée redeviennent facturables
create or replace function public.release_invoiced_lines(p_invoice uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.sejour', 'on', true);
  update public.reservation_charges set invoiced_in = null where invoiced_in = p_invoice;
  update public.reservation_room_nights set invoiced_in = null where invoiced_in = p_invoice;
  perform set_config('app.sejour', '', true);
end $$;
create or replace function public.trg_credit_note_release() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.release_invoiced_lines(new.credited_invoice_id); return null; end $$;
drop trigger if exists trg_credit_note_release on public.invoices;
create trigger trg_credit_note_release after update of status on public.invoices for each row
  when (new.kind = 'avoir' and new.status = 'emise' and old.status <> 'emise' and new.reservation_id is not null) execute function public.trg_credit_note_release();

-- Changer un encaissement de note reste possible après la clôture : le montant et la date ne bougent pas
do $mig$ declare s text; n text; begin
  s := pg_get_functiondef('public.trg_payments_day_closed()'::regprocedure);
  if position('folio_id' in s) = 0 then
    n := replace(s, 'array[''reconciled'', ''reconciled_at'', ''invoice_id'']', 'array[''reconciled'', ''reconciled_at'', ''invoice_id'', ''folio_id'']');
    if n = s then raise exception 'trg_payments_day_closed : texte inattendu'; end if;
    execute n;
  end if;
  -- Séjour terminé : l'alerte porte sur ce qui reste vraiment à facturer
  s := pg_get_functiondef('public.day_close_checks(date,uuid)'::regprocedure);
  if position('reservation_room_nights' in s) = 0 then
    n := replace(s, 'and not exists (select 1 from public.invoices i where i.reservation_id = r.id and i.kind = ''facture'')',
      'and (exists (select 1 from public.reservation_rooms x join public.reservation_room_nights y on y.reservation_room_id = x.id where x.reservation_id = r.id and y.invoiced_in is null and y.rate_ttc > 0)
          or exists (select 1 from public.reservation_charges c where c.reservation_id = r.id and c.invoiced_in is null))');
    n := replace(n, 'Séjour terminé sans facture', 'Séjour terminé, pas entièrement facturé');
    if n = s then raise exception 'day_close_checks : texte inattendu'; end if;
    execute n;
  end if;
  s := pg_get_functiondef('public.duplicate_reservation(uuid,date,date)'::regprocedure);
  if position('departure_date = x.arrival_date' in s) = 0 then
    n := replace(s, 'select * from public.reservation_rooms where reservation_id = p_id loop',
      'select * from public.reservation_rooms x where x.reservation_id = p_id
      and not exists (select 1 from public.reservation_rooms y where y.reservation_id = p_id and y.departure_date = x.arrival_date) loop');
    if n = s then raise exception 'duplicate_reservation : texte inattendu'; end if;
    execute n;
  end if;
end $mig$;

-- ---------- Notes ----------
create or replace function public.save_folio(p_res uuid, p_id uuid, p_name text, p_payer jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare r public.reservations; v_id uuid := p_id; v_guest uuid; v_company uuid; v_kind text := coalesce(p_payer->>'kind', 'client');
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  select * into r from public.reservations where id = p_res for update;
  if not found then raise exception 'Réservation introuvable'; end if;
  if length(trim(coalesce(p_name, ''))) = 0 then raise exception 'Donnez un nom à la note'; end if;
  if v_kind = 'societe' then
    v_company := nullif(p_payer->>'company_id', '')::uuid;
    if v_company is null then
      if length(trim(coalesce(p_payer->>'name', ''))) = 0 then raise exception 'Indiquez la société qui règle'; end if;
      select id into v_company from public.companies where establishment_id = r.establishment_id and lower(name) = lower(trim(p_payer->>'name')) limit 1;
      if v_company is null then insert into public.companies (establishment_id, name, siret, billing_email) values (r.establishment_id, trim(p_payer->>'name'), nullif(trim(p_payer->>'siret'), ''), nullif(trim(p_payer->>'email'), '')) returning id into v_company; end if;
    elsif not exists (select 1 from public.companies where id = v_company and establishment_id = r.establishment_id) then raise exception 'Société introuvable'; end if;
  elsif v_kind = 'personne' then
    v_guest := nullif(p_payer->>'guest_id', '')::uuid;
    if v_guest is null then
      if length(trim(coalesce(p_payer->>'last_name', ''))) = 0 then raise exception 'Indiquez le nom de la personne qui règle'; end if;
      insert into public.guests (establishment_id, first_name, last_name, email) values (r.establishment_id, nullif(trim(p_payer->>'first_name'), ''), trim(p_payer->>'last_name'), nullif(trim(p_payer->>'email'), '')) returning id into v_guest;
    end if;
  end if;
  if v_id is null then
    insert into public.reservation_folios (reservation_id, position, name, guest_id, company_id)
    values (p_res, (select min(g) from generate_series(2, 9) g where not exists (select 1 from public.reservation_folios where reservation_id = p_res and position = g)), trim(p_name), v_guest, v_company) returning id into v_id;
  else
    if exists (select 1 from public.invoices i where i.folio_id = v_id and public.invoice_alive(i.id) and i.kind = 'facture') then raise exception 'Cette note est déjà facturée : son payeur ne change plus'; end if;
    update public.reservation_folios set name = trim(p_name), guest_id = v_guest, company_id = v_company where id = v_id and reservation_id = p_res;
    if not found then raise exception 'Note introuvable'; end if;
  end if;
  return v_id;
exception when not_null_violation then raise exception 'Neuf notes au maximum par séjour';
end $$;

create or replace function public.delete_folio(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  if exists (select 1 from public.reservation_charges where folio_id = p_id) or exists (select 1 from public.reservation_room_nights where folio_id = p_id)
     or exists (select 1 from public.payments where folio_id = p_id) or exists (select 1 from public.invoices where folio_id = p_id) then
    raise exception 'Cette note n''est pas vide : remettez d''abord ses lignes sur une autre note';
  end if;
  delete from public.reservation_folios where id = p_id;
end $$;

-- Déplacer des lignes vers une autre note du séjour, ou des extras vers un autre séjour
create or replace function public.move_account_lines(p_res uuid, p_lines jsonb, p_folio uuid default null, p_target uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare l jsonb; n int := 0; k int; t public.reservations;
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  perform 1 from public.reservations where id = p_res for update;
  if jsonb_array_length(coalesce(p_lines, '[]')) = 0 then raise exception 'Choisissez au moins une ligne'; end if;
  if p_folio is not null and not exists (select 1 from public.reservation_folios where id = p_folio and reservation_id = coalesce(p_target, p_res)) then raise exception 'Note introuvable'; end if;
  if p_target is not null then
    if p_target = p_res then raise exception 'Choisissez un autre séjour'; end if;
    select * into t from public.reservations where id = p_target for update;
    if not found or t.status in ('annulee', 'no_show', 'demande') then raise exception 'Le séjour choisi ne peut pas recevoir de frais'; end if;
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if l->>'t' = 'extra' then
      if p_target is null then
        update public.reservation_charges set folio_id = p_folio where id = (l->>'id')::uuid and reservation_id = p_res and invoiced_in is null;
      else
        if exists (select 1 from public.reservation_charges where id = (l->>'id')::uuid and nature = 'taxe_sejour') then raise exception 'La taxe de séjour reste sur le séjour concerné'; end if;
        update public.reservation_charges set reservation_id = p_target, folio_id = p_folio, transferred_from = coalesce(transferred_from, p_res) where id = (l->>'id')::uuid and reservation_id = p_res and invoiced_in is null;
      end if;
    elsif p_target is not null then
      raise exception 'Seuls les extras se transfèrent vers un autre séjour';
    elsif l->>'t' = 'nuit' then
      update public.reservation_room_nights x set folio_id = p_folio from public.reservation_rooms rr
       where rr.id = x.reservation_room_id and rr.reservation_id = p_res and x.reservation_room_id = (l->>'id')::uuid and x.stay_date = (l->>'date')::date and x.invoiced_in is null;
    elsif l->>'t' = 'reglement' then
      update public.payments set folio_id = p_folio where id = (l->>'id')::uuid and reservation_id = p_res and invoice_id is null;
    else raise exception 'Ligne inconnue'; end if;
    get diagnostics k = row_count;
    if k = 0 then raise exception 'Une ligne choisie est déjà facturée ou a changé : rouvrez le séjour'; end if;
    n := n + k;
  end loop;
  return n;
end $$;

-- Partager un extra en parts égales (dîner à deux, par exemple)
create or replace function public.split_charge(p_id uuid, p_parts int) returns void language plpgsql security definer set search_path = public as $$
declare c public.reservation_charges; v_total numeric; v_part numeric;
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  if p_parts not between 2 and 10 then raise exception 'Partage de 2 à 10 parts'; end if;
  select * into c from public.reservation_charges where id = p_id for update;
  if not found then raise exception 'Extra introuvable'; end if;
  if c.invoiced_in is not null then raise exception 'Cet extra est déjà facturé'; end if;
  if c.nature = 'taxe_sejour' then raise exception 'La taxe de séjour ne se partage pas'; end if;
  v_total := round(c.quantity * c.unit_price_ttc, 2); v_part := trunc(v_total / p_parts, 2);
  if v_part <= 0 then raise exception 'Montant trop petit pour être partagé'; end if;
  insert into public.reservation_charges (reservation_id, item_id, charge_date, label, nature, quantity, unit_price_ttc, vat_rate, created_by, folio_id, transferred_from)
  select c.reservation_id, c.item_id, c.charge_date, c.label || ' (part ' || g || '/' || p_parts || ')', c.nature, 1, v_part, c.vat_rate, auth.uid(), c.folio_id, c.transferred_from from generate_series(2, p_parts) g;
  update public.reservation_charges set label = c.label || ' (part 1/' || p_parts || ')', quantity = 1, unit_price_ttc = v_total - v_part * (p_parts - 1) where id = c.id;
end $$;

-- Compte du séjour : tout ce que l'écran affiche, en une lecture
create or replace function public.reservation_account(p_res uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('billing.read') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  return jsonb_build_object(
    'folios', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'position', f.position, 'name', f.name, 'guest_id', f.guest_id, 'company_id', f.company_id,
        'payer', coalesce(c.name, nullif(concat_ws(' ', g.first_name, g.last_name), ''))) order by f.position), '[]')
      from public.reservation_folios f left join public.guests g on g.id = f.guest_id left join public.companies c on c.id = f.company_id where f.reservation_id = p_res),
    'lines', (select coalesce(jsonb_agg(x order by x->>'date', x->>'o', x->>'label'), '[]') from (
        select jsonb_build_object('t', 'nuit', 'o', 0, 'id', n.reservation_room_id, 'date', n.stay_date, 'label', 'Nuit' || coalesce(' – ' || coalesce(ro.name, ro.number), ''), 'total', n.rate_ttc, 'folio_id', n.folio_id, 'invoiced_in', n.invoiced_in) x
          from public.reservation_rooms rr join public.reservation_room_nights n on n.reservation_room_id = rr.id left join public.rooms ro on ro.id = rr.room_id where rr.reservation_id = p_res
        union all
        select jsonb_build_object('t', 'extra', 'o', 1, 'id', c.id, 'date', c.charge_date, 'label', c.label, 'nature', c.nature, 'quantity', c.quantity, 'total', round(c.quantity * c.unit_price_ttc, 2), 'folio_id', c.folio_id, 'invoiced_in', c.invoiced_in, 'from', (select number from public.reservations where id = c.transferred_from))
          from public.reservation_charges c where c.reservation_id = p_res) y),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('t', 'reglement', 'id', p.id, 'date', p.received_on, 'method', m.name, 'reference', p.reference, 'total', p.amount, 'folio_id', p.folio_id, 'linked', p.invoice_id is not null) order by p.received_on, p.created_at), '[]')
      from public.payments p left join public.payment_methods m on m.id = p.method_id where p.reservation_id = p_res),
    'invoices', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'kind', i.kind, 'status', i.status, 'total', i.total_ttc, 'folio_id', i.folio_id, 'alive', public.invoice_alive(i.id)) order by i.created_at), '[]')
      from public.invoices i where i.reservation_id = p_res));
end $$;

-- ---------- Facture d'une note ----------
drop function if exists public.create_invoice_from_reservation(uuid);
create or replace function public.create_invoice_from_reservation(p_res uuid, p_folio uuid default null) returns uuid language plpgsql security definer set search_path = public as $$
declare r public.reservations; f public.reservation_folios; v_inv uuid;
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant'; end if;
  select * into r from public.reservations where id = p_res for update;
  if not found then raise exception 'Réservation introuvable'; end if;
  if p_folio is not null then
    select * into f from public.reservation_folios where id = p_folio and reservation_id = p_res;
    if not found then raise exception 'Note introuvable'; end if;
  end if;
  if not exists (select 1 from public.reservation_rooms rr join public.reservation_room_nights n on n.reservation_room_id = rr.id where rr.reservation_id = p_res and n.invoiced_in is null and n.folio_id is not distinct from p_folio)
     and not exists (select 1 from public.reservation_charges c where c.reservation_id = p_res and c.invoiced_in is null and c.folio_id is not distinct from p_folio) then
    raise exception 'Rien à facturer sur cette note';
  end if;
  insert into public.invoices (establishment_id, kind, activity, reservation_id, folio_id, guest_id, company_id, due_date)
  values (r.establishment_id, 'facture', 'hebergement', r.id, p_folio, case when f.company_id is null then coalesce(f.guest_id, r.guest_id) end, f.company_id, r.departure_date) returning id into v_inv;

  -- une ligne par suite de nuits consécutives au même prix
  insert into public.invoice_items (invoice_id, label, nature, service_date, quantity, unit_price_ht, vat_rate, line_ttc, sort_order)
  select v_inv, 'Hébergement – ' || g.type_name || coalesce(' – ' || g.room_label, '') || ' – ' || g.nights || case when g.nights > 1 then ' nuits' else ' nuit' end
           || ' du ' || to_char(g.first_night, 'DD/MM/YYYY') || ' au ' || to_char(g.last_night + 1, 'DD/MM/YYYY'),
         'hebergement', g.first_night, g.nights, round(g.rate_ttc / (1 + g.vat_rate / 100), 4), g.vat_rate, g.rate_ttc * g.nights, 0
    from (select type_name, room_label, rate_ttc, vat_rate, count(*) as nights, min(stay_date) as first_night, max(stay_date) as last_night
            from (select rr.id, rt.name as type_name, coalesce(ro.name, ro.number) as room_label, n.rate_ttc, n.vat_rate, n.stay_date,
                         n.stay_date - (row_number() over (partition by rr.id, n.rate_ttc, n.vat_rate order by n.stay_date))::int as grp
                    from public.reservation_rooms rr join public.reservation_room_nights n on n.reservation_room_id = rr.id
                    join public.room_types rt on rt.id = rr.room_type_id left join public.rooms ro on ro.id = rr.room_id
                   where rr.reservation_id = p_res and n.invoiced_in is null and n.folio_id is not distinct from p_folio) z
           group by id, type_name, room_label, rate_ttc, vat_rate, grp) g
   order by g.first_night;
  insert into public.invoice_items (invoice_id, label, nature, service_date, quantity, unit_price_ht, vat_rate, line_ttc, sort_order)
  select v_inv, c.label, c.nature, c.charge_date, c.quantity, round(c.unit_price_ttc / (1 + c.vat_rate / 100), 4), c.vat_rate, round(c.quantity * c.unit_price_ttc, 2), 1
    from public.reservation_charges c where c.reservation_id = p_res and c.invoiced_in is null and c.folio_id is not distinct from p_folio;
  update public.reservation_charges set invoiced_in = v_inv where reservation_id = p_res and invoiced_in is null and folio_id is not distinct from p_folio;
  update public.reservation_room_nights n set invoiced_in = v_inv from public.reservation_rooms rr
   where rr.id = n.reservation_room_id and rr.reservation_id = p_res and n.invoiced_in is null and n.folio_id is not distinct from p_folio;
  return v_inv;
end $$;

-- Brouillon créé par erreur : on l'annule, ses lignes redeviennent libres
create or replace function public.discard_draft_invoice(p_invoice uuid) returns void language plpgsql security definer set search_path = public as $$
declare i public.invoices;
begin
  if not public.has_perm('billing.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  select * into i from public.invoices where id = p_invoice for update;
  if not found or i.status <> 'brouillon' or i.reservation_id is null then raise exception 'Seul un brouillon de séjour peut être annulé'; end if;
  perform public.release_invoiced_lines(p_invoice);
  update public.payments set invoice_id = null where invoice_id = p_invoice;
  delete from public.invoices where id = p_invoice;
end $$;

-- Règlement d'une facture de séjour : seulement les encaissements de la même note
do $mig$ declare s text; n text; begin
  s := pg_get_viewdef('public.v_invoice_status'::regclass);
  if position('folio_id' in s) = 0 then
    n := replace(s, '(p.reservation_id = i.reservation_id)', '((p.reservation_id = i.reservation_id) AND (NOT (p.folio_id IS DISTINCT FROM i.folio_id)))');
    if n = s then raise exception 'v_invoice_status : texte inattendu'; end if;
    execute 'create or replace view public.v_invoice_status with (security_invoker = ' || coalesce((select option_value from pg_options_to_table((select reloptions from pg_class where oid = 'public.v_invoice_status'::regclass)) where option_name = 'security_invoker'), 'true') || ') as ' || n;
  end if;
end $mig$;

-- ---------- Changement de chambre ----------
-- Chambres réellement occupées par le séjour : dernier changement effectué
create or replace function public.current_segments(p_res uuid) returns setof public.reservation_rooms language sql stable security definer set search_path = public as $$
  with a as (select * from public.reservation_rooms x where x.reservation_id = p_res
              and (x.moved_at is not null or not exists (select 1 from public.reservation_rooms y where y.reservation_id = p_res and y.departure_date = x.arrival_date)))
  select a.* from a where not exists (select 1 from a b where b.arrival_date = a.departure_date)
$$;

create or replace function public.apply_room_move(p_old uuid, p_new uuid, p_res uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_old is not null then
    update public.room_status set occupied = false where room_id = p_old;
    insert into public.housekeeping_tasks (room_id, task_date, kind, priority, source_reservation_id) values (p_old, current_date, 'depart',
      case when exists (select 1 from public.reservation_rooms x join public.reservations y on y.id = x.reservation_id where x.room_id = p_old and x.arrival_date = current_date and y.status in ('option', 'confirmee')) then 1 else 2 end, p_res) on conflict do nothing;
  end if;
  update public.room_status set occupied = true where room_id = p_new;
end $$;

create or replace function public.change_room(p_res uuid, p_from date, p_room uuid, p_rate numeric default null, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.reservations; s public.reservation_rooms; ro public.rooms; v_new uuid; v_now boolean; v_keep jsonb; v_today date := (now() at time zone 'Europe/Paris')::date;
begin
  if not public.has_perm('reservations.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  select * into r from public.reservations where id = p_res for update;
  if not found then raise exception 'Réservation introuvable'; end if;
  if r.status not in ('option', 'confirmee', 'en_sejour') then raise exception 'Le changement de chambre concerne un séjour confirmé ou en cours'; end if;
  if p_from < v_today then raise exception 'Choisissez une date à partir d''aujourd''hui'; end if;
  select * into s from public.reservation_rooms where reservation_id = p_res and arrival_date <= p_from and departure_date > p_from order by arrival_date desc limit 1;
  if not found then raise exception 'Cette date n''est pas dans le séjour'; end if;
  if s.room_id is null then raise exception 'Attribuez d''abord une chambre au séjour'; end if;
  select * into ro from public.rooms where id = p_room and active and sellable;
  if not found then raise exception 'Chambre indisponible'; end if;
  if ro.id = s.room_id then raise exception 'Le client est déjà dans cette chambre'; end if;
  if p_rate is not null and p_rate < 0 then raise exception 'Prix invalide'; end if;
  v_now := r.status = 'en_sejour' and p_from = v_today;

  if p_from = s.arrival_date then          -- changement dès le début de la période : on remplace la chambre
    update public.reservation_rooms set room_id = ro.id, room_type_id = ro.room_type_id, move_reason = nullif(trim(p_reason), ''),
           nightly_rate_ttc = coalesce(p_rate, nightly_rate_ttc), moved_at = case when v_now then now() else moved_at end where id = s.id;
    if v_now then perform public.apply_room_move(s.room_id, ro.id, p_res); end if;
    return jsonb_build_object('id', s.id, 'now', v_now);
  end if;

  -- nuits à venir : prix, note et facturation conservés
  select jsonb_agg(to_jsonb(n)) into v_keep from public.reservation_room_nights n where n.reservation_room_id = s.id and n.stay_date >= p_from;
  if p_rate is not null and exists (select 1 from public.reservation_room_nights n where n.reservation_room_id = s.id and n.stay_date >= p_from and n.invoiced_in is not null) then
    raise exception 'Des nuits sont déjà facturées : gardez le même prix, ou faites d''abord un avoir';
  end if;
  perform set_config('app.sejour', 'on', true);
  update public.reservation_rooms set departure_date = p_from where id = s.id;
  insert into public.reservation_rooms (reservation_id, room_type_id, room_id, arrival_date, departure_date, adults, children, nightly_rate_ttc, vat_rate, occupant_name, move_reason, moved_at, created_at)
  values (p_res, ro.room_type_id, ro.id, p_from, s.departure_date, s.adults, s.children, coalesce(p_rate, s.nightly_rate_ttc), s.vat_rate, s.occupant_name, nullif(trim(p_reason), ''), case when v_now then now() end, clock_timestamp())
  returning id into v_new;
  update public.reservation_room_nights n set rate_ttc = case when p_rate is null then (k->>'rate_ttc')::numeric else n.rate_ttc end, vat_rate = (k->>'vat_rate')::numeric, folio_id = (k->>'folio_id')::uuid, invoiced_in = (k->>'invoiced_in')::uuid
    from jsonb_array_elements(v_keep) k where n.reservation_room_id = v_new and n.stay_date = (k->>'stay_date')::date;
  perform set_config('app.sejour', '', true);
  perform public.sync_tourist_tax(p_res);
  if v_now then perform public.apply_room_move(s.room_id, ro.id, p_res); end if;
  return jsonb_build_object('id', v_new, 'now', v_now);
end $$;

-- Changement prévu à l'avance : « C'est fait » le jour venu
create or replace function public.confirm_room_move(p_rr uuid) returns void language plpgsql security definer set search_path = public as $$
declare s public.reservation_rooms; p public.reservation_rooms;
begin
  if not public.has_perm('reservations.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  select * into s from public.reservation_rooms where id = p_rr for update;
  select * into p from public.reservation_rooms where reservation_id = s.reservation_id and departure_date = s.arrival_date limit 1;
  if s.id is null or p.id is null or s.moved_at is not null then raise exception 'Ce changement de chambre n''est plus à faire'; end if;
  if s.arrival_date > (now() at time zone 'Europe/Paris')::date then raise exception 'Ce changement est prévu le %', to_char(s.arrival_date, 'DD/MM/YYYY'); end if;
  if (select status from public.reservations where id = s.reservation_id) <> 'en_sejour' then raise exception 'Le client n''est pas en séjour'; end if;
  update public.reservation_rooms set moved_at = now() where id = s.id;
  perform public.apply_room_move(p.room_id, s.room_id, s.reservation_id);
end $$;

create or replace function public.cancel_room_move(p_rr uuid) returns void language plpgsql security definer set search_path = public as $$
declare s public.reservation_rooms; p public.reservation_rooms; v_keep jsonb;
begin
  if not public.has_perm('reservations.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  select * into s from public.reservation_rooms where id = p_rr for update;
  select * into p from public.reservation_rooms where reservation_id = s.reservation_id and departure_date = s.arrival_date limit 1;
  if s.id is null or p.id is null then raise exception 'Aucun changement à annuler'; end if;
  if s.moved_at is not null then raise exception 'Le client a déjà changé de chambre : faites un nouveau changement'; end if;
  select jsonb_agg(to_jsonb(n)) into v_keep from public.reservation_room_nights n where n.reservation_room_id = s.id;
  perform set_config('app.sejour', 'on', true);
  delete from public.reservation_rooms where id = s.id;
  update public.reservation_rooms set departure_date = s.departure_date where id = p.id;
  update public.reservation_room_nights n set folio_id = (k->>'folio_id')::uuid, invoiced_in = (k->>'invoiced_in')::uuid, rate_ttc = case when k->>'invoiced_in' is not null then (k->>'rate_ttc')::numeric else n.rate_ttc end
    from jsonb_array_elements(v_keep) k where n.reservation_room_id = p.id and n.stay_date = (k->>'stay_date')::date;
  perform set_config('app.sejour', '', true);
  perform public.sync_tourist_tax(s.reservation_id);
end $$;

-- Arrivée et départ : seulement la chambre réellement occupée
create or replace function public.trg_checkout_creates_hk() returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status = 'terminee' and old.status = 'en_sejour' then
    for r in select room_id from public.current_segments(new.id) where room_id is not null loop
      insert into public.housekeeping_tasks (room_id, task_date, kind, priority, source_reservation_id)
      values (r.room_id, current_date, 'depart',
              case when exists (select 1 from public.reservation_rooms x join public.reservations y on y.id = x.reservation_id
                                 where x.room_id = r.room_id and x.arrival_date = current_date and y.status in ('option','confirmee')) then 1 else 2 end, new.id)
      on conflict do nothing;
      update public.room_status set occupied = false where room_id = r.room_id;
    end loop;
  elsif new.status = 'en_sejour' and old.status <> 'en_sejour' then
    update public.room_status set occupied = true where room_id in (select room_id from public.current_segments(new.id) where room_id is not null);
  end if;
  return new;
end $$;

-- Enregistrement d'une réservation qui comporte un changement de chambre : les périodes ne sont pas écrasées
do $mig$ declare s text; n text; begin
  s := pg_get_functiondef('public.save_reservation(jsonb)'::regprocedure);
  if position('app_segments' in s) = 0 then
    n := replace(s, '    else
      update public.reservation_rooms set
        room_type_id =', '    elsif exists (select 1 from public.reservation_rooms a join public.reservation_rooms b on b.reservation_id = a.reservation_id and b.arrival_date = a.departure_date where a.reservation_id = v_id) then
      /* app_segments */
      if (p->>''arrival_date'')::date >= (select min(departure_date) from public.reservation_rooms where reservation_id = v_id)
         or (p->>''departure_date'')::date <= (select max(arrival_date) from public.reservation_rooms where reservation_id = v_id) then
        raise exception ''Ces dates suppriment un changement de chambre : annulez-le d''''abord'';
      end if;
      update public.reservation_rooms x set
        arrival_date = case when x.arrival_date = (select min(arrival_date) from public.reservation_rooms where reservation_id = v_id) then (p->>''arrival_date'')::date else x.arrival_date end,
        departure_date = case when x.departure_date = (select max(departure_date) from public.reservation_rooms where reservation_id = v_id) then (p->>''departure_date'')::date else x.departure_date end,
        adults = coalesce((p->>''adults'')::int, 1), children = coalesce((p->>''children'')::int, 0)
      where x.reservation_id = v_id;
    else
      update public.reservation_rooms set
        room_type_id =');
    if n = s then raise exception 'save_reservation : texte inattendu'; end if;
    execute n;
  end if;
end $mig$;

do $$ declare f text; begin
  foreach f in array array['trg_folio_same_reservation()', 'trg_nights_guard()', 'release_invoiced_lines(uuid)', 'trg_credit_note_release()', 'current_segments(uuid)', 'apply_room_move(uuid,uuid,uuid)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['save_folio(uuid,uuid,text,jsonb)', 'delete_folio(uuid)', 'move_account_lines(uuid,jsonb,uuid,uuid)', 'split_charge(uuid,int)', 'reservation_account(uuid)', 'create_invoice_from_reservation(uuid,uuid)', 'discard_draft_invoice(uuid)', 'change_room(uuid,date,uuid,numeric,text)', 'confirm_room_move(uuid)', 'cancel_room_move(uuid)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
