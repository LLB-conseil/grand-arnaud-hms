-- 1500 – Rattachement automatique des encaissements aux factures
-- Un paiement saisi sur une échéance (acompte, solde) est rattaché à la facture de cette échéance,
-- qu'il soit enregistré avant ou après la création de la facture. Sans cela, la facture resterait
-- « à payer » dans v_invoice_balance alors que l'argent est encaissé.

create or replace function public.trg_payments_link()
returns trigger language plpgsql security definer set search_path = public as $$
declare i record;
begin
  if new.invoice_id is null and new.schedule_id is not null then
    select invoice_id into new.invoice_id from public.payment_schedules where id = new.schedule_id;
  end if;
  -- paiement de dossier sans échéance : rattaché à la facture finale du dossier si elle existe
  if new.invoice_id is null and new.schedule_id is null and new.event_id is not null then
    select id into new.invoice_id from public.invoices
     where event_id = new.event_id and kind = 'finale' and status in ('brouillon', 'emise')
     order by created_at desc limit 1;
  end if;
  if new.invoice_id is not null then
    select reservation_id, event_id into i from public.invoices where id = new.invoice_id;
    new.reservation_id := coalesce(new.reservation_id, i.reservation_id);
    new.event_id := coalesce(new.event_id, i.event_id);
  end if;
  return new;
end $$;

-- une échéance reçoit sa facture : les paiements déjà encaissés sur cette échéance la suivent
create or replace function public.trg_schedule_invoice_link()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.payments set invoice_id = new.invoice_id
   where schedule_id = new.id and invoice_id is null;
  return new;
end $$;

drop trigger if exists trg_schedule_invoice_link on public.payment_schedules;
create trigger trg_schedule_invoice_link
  after update of invoice_id on public.payment_schedules
  for each row when (new.invoice_id is not null and old.invoice_id is distinct from new.invoice_id)
  execute function public.trg_schedule_invoice_link();

revoke execute on function public.trg_schedule_invoice_link() from public, anon, authenticated;

-- facture finale : couvre les échéances restantes et les paiements libres du dossier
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
  update public.payment_schedules set invoice_id = v_inv where event_id = p_event and invoice_id is null;
  update public.payments set invoice_id = v_inv where event_id = p_event and invoice_id is null and schedule_id is null;
  return v_inv;
end $$;
