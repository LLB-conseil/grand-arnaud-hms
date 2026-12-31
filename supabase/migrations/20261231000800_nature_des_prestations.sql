-- Prestations des dossiers : chaque ligne garde sa nature (repas, boissons, location…), comme dans les devis.
-- Sans elle, les repas d'un séminaire étaient comptés en « Séminaires » et jamais en « Restauration ».
alter table public.event_services add column if not exists nature public.revenue_nature;

create or replace function public.trg_event_service_nature() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.nature is null then
    new.nature := coalesce(
      (select cc.revenue_nature::public.revenue_nature from public.catalog_items ci join public.catalog_categories cc on cc.id = ci.category_id where ci.id = new.item_id),
      (select q.nature from public.quote_items q join public.quotes d on d.id = q.quote_id where d.event_id = new.event_id and lower(trim(q.label)) = lower(trim(new.label)) order by d.version desc limit 1));
  end if;
  return new;
end $$;
revoke execute on function public.trg_event_service_nature() from public, anon, authenticated;
drop trigger if exists trg_event_service_nature on public.event_services;
create trigger trg_event_service_nature before insert or update of item_id, label, nature on public.event_services for each row execute function public.trg_event_service_nature();

-- Lignes existantes : nature reprise du catalogue, sinon du devis du même dossier
update public.event_services set nature = null where nature is null;

do $mig$ declare s text; n text; begin
  s := pg_get_functiondef('public.portfolio_lines(integer,uuid)'::regprocedure);
  if position('s.nature' in s) = 0 then
    n := replace(s, 'coalesce(cc.revenue_nature, ''prestation'')),', 'coalesce(s.nature::text, cc.revenue_nature, ''prestation'')),');
    if n = s then raise exception 'portfolio_lines : prestations, texte inattendu'; end if;
    s := n;
    -- option sans prestation saisie : le dernier devis envoyé, réparti selon ses lignes
    n := regexp_replace(s, 'select date_trunc\(''month'', e\.start_at\)::date, public\.rev_axis\(coalesce\(et\.activity, ''autre''\), ''prestation''\), ''option'', q\.total_ht(.*?)join lateral \(select q\.total_ht from public\.quotes q where q\.event_id = e\.id and q\.status in \(''envoye'', ''accepte''\)\s+order by q\.version desc limit 1\) q on true',
      'select date_trunc(''month'', e.start_at)::date, public.rev_axis(coalesce(et.activity, ''autre''), qi.nature::text), ''option'', qi.line_ht\1join lateral (select q.id from public.quotes q where q.event_id = e.id and q.status in (''envoye'', ''accepte'')
                     order by q.version desc limit 1) q on true join public.quote_items qi on qi.quote_id = q.id');
    if n = s then raise exception 'portfolio_lines : devis, texte inattendu'; end if;
    execute n;
  end if;
  s := pg_get_functiondef('public.activity_margins(integer,uuid)'::regprocedure);
  if position('s.nature' in s) = 0 then
    n := replace(s, 'coalesce(cc.revenue_nature, ''prestation'')),', 'coalesce(s.nature::text, cc.revenue_nature, ''prestation'')),');
    if n = s then raise exception 'activity_margins : texte inattendu'; end if;
    execute n;
  end if;
  s := pg_get_functiondef('public.create_quote_from_event(uuid,text)'::regprocedure);
  if position('s.nature' in s) = 0 then
    n := replace(s, 'coalesce(cc.revenue_nature, ''prestation'')::public.revenue_nature', 'coalesce(s.nature::text, cc.revenue_nature, ''prestation'')::public.revenue_nature');
    if n = s then raise exception 'create_quote_from_event : texte inattendu'; end if;
    execute n;
  end if;
  s := pg_get_functiondef('public.create_quote_from_template(uuid,uuid,integer)'::regprocedure);
  if position('vat_rate, notes, sort_order, nature)' in s) = 0 then
    n := replace(replace(s, '(event_id, label, quantity, unit_price_ht, vat_rate, notes, sort_order)', '(event_id, label, quantity, unit_price_ht, vat_rate, notes, sort_order, nature)'),
      'i.vat_rate, i.description, i.sort_order
      from public.quote_template_items', 'i.vat_rate, i.description, i.sort_order, i.nature
      from public.quote_template_items');
    if n = s or position('i.sort_order, i.nature' in n) = 0 then raise exception 'create_quote_from_template : texte inattendu'; end if;
    execute n;
  end if;
end $mig$;
