-- Portefeuille commercial et complément à conquérir calculés en temps réel (remplacent la copie Excel du 18/11/2026,
-- conservée en archive dans budget_details). Règles :
--   réalisé    = factures émises nettes des avoirs (HT, date de facture) ; les factures d'acompte ne comptent pas
--   confirmé   = réservations confirmées / en séjour / terminées et événements confirmés / en cours / terminés,
--                pas encore facturés (nuitées par date de séjour, extras, prestations par date de service)
--   option     = demandes et options (réservations, événements) ; pour un événement sans prestation : dernier devis envoyé
--   objectif   = budget validé de l'année (version « budget »)
--   complément = objectif − (réalisé + confirmé)
-- Une prestation facturée quitte « confirmé » pour « réalisé » : jamais comptée deux fois. Les arrhes et acomptes
-- encaissés sont de la trésorerie : affichés à part, jamais ajoutés au chiffre d'affaires.

-- Axe d'analyse (6 activités du compte d'exploitation)
create or replace function public.rev_axis(p_activity text, p_nature text)
returns text language sql immutable as $$
  select case
    when p_nature = 'taxe_sejour' then null
    when p_nature = 'petit_dejeuner' then 'petit_dejeuner'
    when p_nature in ('restauration', 'boissons') then 'restauration'
    when p_activity = 'seminaire' then 'seminaires'
    when p_activity in ('mariage', 'evenement_prive') then 'mariages'
    when p_nature = 'hebergement' then 'hebergement'
    else 'annexes' end
$$;

create or replace function public.budget_axis(p_code text)
returns text language sql immutable as $$
  select case p_code when 'ca_hebergement' then 'hebergement' when 'ca_petit_dejeuner' then 'petit_dejeuner'
    when 'ca_restauration' then 'restauration' when 'ca_boissons' then 'restauration' when 'ca_seminaires' then 'seminaires'
    when 'ca_mariages' then 'mariages' when 'ca_annexes' then 'annexes' else null end
$$;

-- Une facture émise et non annulée par avoir
create or replace function public.invoice_alive(p_invoice uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.invoices a where a.credited_invoice_id = p_invoice and a.kind = 'avoir' and a.status = 'emise')
$$;

create or replace function public.portfolio_lines(p_year int, p_est uuid default null)
returns table (month date, axis text, stage text, amount_ht numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_est uuid := coalesce(p_est, (select pr.default_establishment_id from public.profiles pr where pr.id = auth.uid()),
                               (select e.id from public.establishments e order by e.created_at limit 1));
        d1 date := make_date(p_year, 1, 1); d2 date := make_date(p_year + 1, 1, 1);
begin
  if auth.uid() is not null and not (public.has_perm('finance.read') or public.has_perm('reports.read') or public.has_perm('revenue.read')) then
    raise exception 'Droit insuffisant';
  end if;
  return query
  with res_invoiced as (
    select distinct i.reservation_id from public.invoices i
     where i.reservation_id is not null and i.status = 'emise' and i.kind in ('facture', 'finale', 'intermediaire') and public.invoice_alive(i.id)),
  evt_invoiced as (
    select distinct i.event_id from public.invoices i
     where i.event_id is not null and i.status = 'emise' and i.kind in ('facture', 'finale') and public.invoice_alive(i.id)),
  raw as (
    -- Réalisé
    select v.month, public.rev_axis(v.activity::text, v.nature::text) axis, 'realise'::text stage, v.amount_ht
      from public.v_revenue_invoiced_net v where v.establishment_id = v_est and v.month >= d1 and v.month < d2
    union all
    -- Nuitées non facturées
    select date_trunc('month', n.stay_date)::date, 'hebergement',
           case when r.status in ('confirmee', 'en_sejour', 'terminee') then 'confirme' else 'option' end, n.rate_ht
      from public.reservation_room_nights n
      join public.reservation_rooms rr on rr.id = n.reservation_room_id
      join public.reservations r on r.id = rr.reservation_id
     where r.establishment_id = v_est and n.stay_date >= d1 and n.stay_date < d2
       and r.status in ('demande', 'option', 'confirmee', 'en_sejour', 'terminee')
       and r.id not in (select reservation_id from res_invoiced)
    union all
    -- Extras non facturés
    select date_trunc('month', c.charge_date)::date, public.rev_axis('hebergement', c.nature::text),
           case when r.status in ('confirmee', 'en_sejour', 'terminee') then 'confirme' else 'option' end,
           round(c.quantity * c.unit_price_ttc / (1 + c.vat_rate / 100), 2)
      from public.reservation_charges c join public.reservations r on r.id = c.reservation_id
     where r.establishment_id = v_est and c.charge_date >= d1 and c.charge_date < d2 and c.invoiced_in is null
       and r.status in ('demande', 'option', 'confirmee', 'en_sejour', 'terminee')
       and r.id not in (select reservation_id from res_invoiced)
    union all
    -- Prestations des événements non facturés
    select date_trunc('month', coalesce(s.service_date, e.start_at::date))::date,
           public.rev_axis(coalesce(et.activity, 'autre'), coalesce(cc.revenue_nature, 'prestation')),
           case when e.status in ('confirme', 'en_cours', 'termine') then 'confirme' else 'option' end,
           round(s.quantity * s.unit_price_ht, 2)
      from public.event_services s join public.events e on e.id = s.event_id
      left join public.event_types et on et.id = e.event_type_id
      left join public.catalog_items ci on ci.id = s.item_id
      left join public.catalog_categories cc on cc.id = ci.category_id
     where e.establishment_id = v_est and coalesce(s.service_date, e.start_at::date) >= d1 and coalesce(s.service_date, e.start_at::date) < d2
       and e.status in ('demande', 'option', 'confirme', 'en_cours', 'termine')
       and e.id not in (select event_id from evt_invoiced)
    union all
    -- Événements en demande / option sans prestation détaillée : dernier devis envoyé
    select date_trunc('month', e.start_at)::date, public.rev_axis(coalesce(et.activity, 'autre'), 'prestation'), 'option', q.total_ht
      from public.events e left join public.event_types et on et.id = e.event_type_id
      join lateral (select q.total_ht from public.quotes q where q.event_id = e.id and q.status in ('envoye', 'accepte')
                     order by q.version desc limit 1) q on true
     where e.establishment_id = v_est and e.start_at >= d1 and e.start_at < d2 and e.status in ('demande', 'option')
       and not exists (select 1 from public.event_services s where s.event_id = e.id)
    union all
    -- Objectif budgétaire
    select b.month, public.budget_axis(b.line_code), 'objectif', b.amount_ht
      from public.v_budget_monthly b
     where b.establishment_id = v_est and b.year = p_year and b.version = 'budget' and b.line_kind = 'revenu'
       and public.budget_axis(b.line_code) is not null)
  select raw.month, raw.axis, raw.stage, round(sum(raw.amount_ht), 2)
    from raw where raw.axis is not null group by 1, 2, 3;
end $$;
revoke execute on function public.portfolio_lines(int, uuid) from public, anon;
grant execute on function public.portfolio_lines(int, uuid) to authenticated;

-- Arrhes et acomptes déjà encaissés sur des dossiers pas encore facturés (trésorerie, pour information)
create or replace function public.portfolio_deposits(p_year int)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(p.amount), 0) from public.payments p
   where (public.has_perm('finance.read') or public.has_perm('reports.read') or public.has_perm('revenue.read'))
     and ((p.reservation_id is not null and exists (select 1 from public.reservations r where r.id = p.reservation_id
             and r.status in ('confirmee', 'en_sejour', 'option') and extract(year from r.arrival_date) = p_year)
           and not exists (select 1 from public.invoices i where i.reservation_id = p.reservation_id and i.status = 'emise' and i.kind in ('facture', 'finale') and public.invoice_alive(i.id)))
       or (p.event_id is not null and exists (select 1 from public.events e where e.id = p.event_id
             and e.status in ('confirme', 'en_cours', 'option') and extract(year from e.start_at) = p_year)
           and not exists (select 1 from public.invoices i where i.event_id = p.event_id and i.status = 'emise' and i.kind in ('facture', 'finale') and public.invoice_alive(i.id))))
$$;
revoke execute on function public.portfolio_deposits(int) from public, anon;
grant execute on function public.portfolio_deposits(int) to authenticated;

-- Historique ménage : nom ou e-mail de la personne
create or replace function public.room_status_log(p_room uuid, p_limit int default 20)
returns table (changed_at timestamptz, from_status public.hk_status, to_status public.hk_status, source text, note text, who text)
language sql stable security definer set search_path = public as $$
  select h.changed_at, h.from_status, h.to_status, h.source, h.note,
         coalesce(nullif(p.full_name, ''), p.email, case when h.changed_by is null then 'Automatique' end)
    from public.room_status_history h left join public.profiles p on p.id = h.changed_by
   where h.room_id = p_room and (public.has_perm('housekeeping.read') or public.has_perm('reservations.read'))
   order by h.changed_at desc limit least(greatest(p_limit, 1), 200)
$$;
