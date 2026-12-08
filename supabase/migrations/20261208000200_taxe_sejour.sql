-- 2200 – Taxe de séjour automatique (M7)
-- Une ligne « Taxe de séjour » est tenue à jour sur chaque séjour. Deux modes :
--  · fixe : adultes × nuits × tarif (hébergement classé, chambres d'hôtes) ;
--  · pourcentage (hébergement non classé) : par nuit et par adulte, taux × (prix HT de la nuit ÷ nombre
--    d'occupants, enfants compris), dans la limite du plafond. Taux et plafond saisis taxes additionnelles comprises.
-- Les mineurs sont exonérés. Montant hors champ de la TVA (taux 0). Désactivée tant que le
-- tarif n'est pas confirmé par l'établissement (Paramètres › Automatisations et IA).

insert into public.automation_settings (establishment_id, code, label, enabled, params)
select id, 'taxe_sejour', 'Taxe de séjour automatique', false, '{"mode": "pourcentage", "taux": 5.76, "plafond": 4.32, "tarif": 4.32}'::jsonb
  from public.establishments
on conflict (establishment_id, code) do nothing;

create or replace function public.sync_tourist_tax(p_res uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record; v_mode text; v_rate numeric; v_pct numeric; v_cap numeric; v_nights int; v_occ int;
        v_total numeric; v_qty numeric; v_unit numeric; v_label text;
begin
  select * into r from public.reservations where id = p_res;
  if not found then return; end if;
  if not public.automation_enabled(r.establishment_id, 'taxe_sejour') then return; end if;
  v_mode := coalesce((select params->>'mode' from public.automation_settings where establishment_id = r.establishment_id and code = 'taxe_sejour'), 'fixe');
  v_rate := public.automation_param(r.establishment_id, 'taxe_sejour', 'tarif', 0);
  v_pct  := public.automation_param(r.establishment_id, 'taxe_sejour', 'taux', 0);
  v_cap  := public.automation_param(r.establishment_id, 'taxe_sejour', 'plafond', 0);
  v_nights := greatest(r.departure_date - r.arrival_date, 0);
  v_occ := greatest(coalesce(r.adults, 0) + coalesce(r.children, 0), 1);

  if v_mode = 'pourcentage' then
    -- par nuit : min(taux × prix HT ÷ occupants, plafond), arrondi au centime, × adultes
    select coalesce(sum(least(round(v_pct / 100 * (n.rate_ttc / (1 + n.vat_rate / 100)) / v_occ, 2), v_cap)), 0) * coalesce(r.adults, 0)
      into v_total
      from public.reservation_rooms rr join public.reservation_room_nights n on n.reservation_room_id = rr.id
     where rr.reservation_id = p_res;
  else
    v_total := coalesce(r.adults, 0) * v_nights * v_rate;
  end if;

  if r.status in ('annulee', 'no_show', 'demande') or coalesce(v_total, 0) <= 0 then
    delete from public.reservation_charges where reservation_id = p_res and nature = 'taxe_sejour' and invoiced_in is null;
    return;
  end if;
  if exists (select 1 from public.reservation_charges where reservation_id = p_res and nature = 'taxe_sejour' and invoiced_in is not null) then
    return;
  end if;

  v_qty := coalesce(r.adults, 0) * v_nights;
  -- quantité × prix unitaire doit retomber exactement sur le total : sinon une seule ligne forfaitaire
  if v_qty > 0 and round(v_total / v_qty, 2) * v_qty = v_total then v_unit := round(v_total / v_qty, 2);
  else v_unit := v_total; v_qty := 1; end if;
  v_label := 'Taxe de séjour – ' || r.adults || ' adulte' || case when r.adults > 1 then 's' else '' end
             || ' × ' || v_nights || ' nuit' || case when v_nights > 1 then 's' else '' end
             || case when v_qty > 1 then ' × ' || replace(to_char(v_unit, 'FM990.00'), '.', ',') || ' €' else '' end;
  update public.reservation_charges
     set label = v_label, quantity = v_qty, unit_price_ttc = v_unit, vat_rate = 0, charge_date = r.departure_date
   where reservation_id = p_res and nature = 'taxe_sejour' and invoiced_in is null;
  if not found then
    insert into public.reservation_charges (reservation_id, charge_date, label, nature, quantity, unit_price_ttc, vat_rate)
    values (p_res, r.departure_date, v_label, 'taxe_sejour', v_qty, v_unit, 0);
  end if;
end $$;
revoke execute on function public.sync_tourist_tax(uuid) from public, anon, authenticated;

create or replace function public.trg_reservations_tourist_tax()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.sync_tourist_tax(new.id);
  return null;
end $$;
drop trigger if exists trg_reservations_zz_tourist_tax on public.reservations;
create trigger trg_reservations_zz_tourist_tax after insert or update of adults, arrival_date, departure_date, status on public.reservations
  for each row execute function public.trg_reservations_tourist_tax();

-- Changement du prix des nuits (mode pourcentage) : recalcul
create or replace function public.trg_rr_tourist_tax()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.sync_tourist_tax(coalesce(new.reservation_id, old.reservation_id));
  return null;
end $$;
drop trigger if exists trg_rr_zz_tourist_tax on public.reservation_rooms;
create trigger trg_rr_zz_tourist_tax after insert or update or delete on public.reservation_rooms
  for each row execute function public.trg_rr_tourist_tax();

-- Activation ou changement de tarif : mise à jour des séjours en cours et à venir
create or replace function public.trg_tourist_tax_settings()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.code <> 'taxe_sejour' then return null; end if;
  for r in select id from public.reservations
            where establishment_id = new.establishment_id and departure_date >= current_date
              and status in ('option', 'confirmee', 'en_sejour') loop
    perform public.sync_tourist_tax(r.id);
  end loop;
  return null;
end $$;
drop trigger if exists trg_automation_tourist_tax on public.automation_settings;
create trigger trg_automation_tourist_tax after update on public.automation_settings
  for each row when (new.code = 'taxe_sejour') execute function public.trg_tourist_tax_settings();

-- Un extra déjà repris sur une facture ne peut plus être modifié ni supprimé
create or replace function public.trg_charges_frozen()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.invoiced_in is not null then
    raise exception 'Cet extra figure déjà sur une facture : il ne peut plus être modifié. Faites un avoir si besoin.'
      using errcode = 'P0001', hint = 'DOCUMENT_FIGE';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists trg_charges_frozen on public.reservation_charges;
create trigger trg_charges_frozen before update or delete on public.reservation_charges
  for each row execute function public.trg_charges_frozen();
