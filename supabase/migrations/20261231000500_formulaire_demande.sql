-- Formulaire public « Votre demande » : chaque envoi crée une demande dans le CRM.
-- Aucune table n'est ouverte au public : la page passe par la fonction serveur « lead-public ».
create table if not exists public.lead_submissions (
  id bigint generated always as identity primary key,
  ip_hash text not null,                 -- empreinte de l'adresse IP, gardée 2 jours, seulement pour limiter les abus
  created_at timestamptz not null default now()
);
create index if not exists lead_submissions_idx on public.lead_submissions (created_at desc, ip_hash);
alter table public.lead_submissions enable row level security;
revoke all on public.lead_submissions from anon, authenticated;

create or replace function public.submit_lead(p jsonb, p_ip_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_est uuid; v_kind text := p->>'kind'; v_type record; v_contact uuid; v_company uuid; v_lead uuid; v_title text; v_new boolean := false;
  v_first text := nullif(trim(p->>'first_name'), ''); v_last text := trim(coalesce(p->>'last_name', '')); v_mail text := lower(trim(coalesce(p->>'email', '')));
  v_phone text := nullif(trim(p->>'phone'), ''); v_soc text := nullif(trim(p->>'company'), ''); v_date date; v_alt date; v_n int; v_today date := (now() at time zone 'Europe/Paris')::date;
begin
  delete from public.lead_submissions where created_at < now() - interval '2 days';
  if (select count(*) from public.lead_submissions where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 5
     or (select count(*) from public.lead_submissions where created_at > now() - interval '1 hour') >= 40 then
    return jsonb_build_object('ok', false, 'reason', 'trop');
  end if;
  begin
    v_date := nullif(p->>'date', '')::date; v_alt := nullif(p->>'date_alt', '')::date; v_n := nullif(p->>'guests', '')::int;
  exception when others then return jsonb_build_object('ok', false, 'reason', 'champs'); end;
  if v_kind is null or v_kind not in ('mariage', 'journee_etude', 'residentiel', 'soiree', 'prive') or length(v_last) not between 1 and 80 or length(coalesce(v_first, '')) > 80
     or v_mail !~ '^[^\s@<>,;"'']+@[^\s@<>,;"'']+\.[^\s@<>,;"'']+$' or length(v_mail) > 254 or length(coalesce(v_phone, '')) > 30 or length(coalesce(v_soc, '')) > 120
     or length(coalesce(p->>'message', '')) > 3000 or v_n not between 1 and 2000
     or v_date not between v_today and v_today + 1500 or v_alt not between v_today and v_today + 1500 then
    return jsonb_build_object('ok', false, 'reason', 'champs');
  end if;
  select id into v_est from public.establishments order by created_at limit 1;
  select id, name, activity into v_type from public.event_types where establishment_id = v_est
     and name = case v_kind when 'mariage' then 'Mariage' when 'journee_etude' then 'Journée d''étude' when 'residentiel' then 'Séminaire résidentiel' when 'soiree' then 'Événement professionnel' else 'Événement privé' end limit 1;
  insert into public.lead_submissions (ip_hash) values (p_ip_hash);

  -- Contact déjà connu (même e-mail) : on le réutilise sans modifier sa fiche
  select id, company_id into v_contact, v_company from public.contacts where establishment_id = v_est and lower(email) = v_mail and anonymized_at is null order by created_at limit 1;
  if v_contact is null then
    v_new := true;
    if v_soc is not null then
      select id into v_company from public.companies where establishment_id = v_est and lower(name) = lower(v_soc) limit 1;
      if v_company is null then insert into public.companies (establishment_id, name) values (v_est, v_soc) returning id into v_company; end if;
    end if;
    insert into public.contacts (establishment_id, category, first_name, last_name, email, phone, company_id, source)
    values (v_est, (case v_kind when 'mariage' then 'prospect_mariage' when 'prive' then 'particulier' else 'prospect_seminaire' end)::public.contact_category, v_first, v_last, v_mail, v_phone, v_company, 'Site internet')
    returning id into v_contact;
  end if;
  -- Même demande renvoyée (page rechargée, double clic) : pas de doublon
  select id into v_lead from public.leads where contact_id = v_contact and event_type_id is not distinct from v_type.id and desired_date is not distinct from v_date and created_at > now() - interval '1 day' limit 1;
  if v_lead is not null then return jsonb_build_object('ok', true); end if;

  v_title := case v_kind when 'mariage' then 'Mariage' when 'journee_etude' then 'Journée d''étude' when 'residentiel' then 'Séminaire résidentiel' when 'soiree' then 'Soirée d''entreprise' else 'Événement privé' end
             || ' – ' || coalesce(v_soc, concat_ws(' ', v_first, v_last));
  insert into public.leads (establishment_id, contact_id, company_id, event_type_id, title, stage, desired_date, desired_date_alt, guests_count, needs, next_action, next_action_at)
  values (v_est, v_contact, v_company, v_type.id, v_title, 'demande_recue', v_date, v_alt, v_n,
          concat_ws(E'\n', 'Demande reçue par le site internet.', case when (p->>'flexible')::boolean then 'Dates souples.' end, case when (p->>'rooms')::boolean then 'Souhaite un hébergement au château.' end,
                    case when not v_new then 'Coordonnées indiquées : ' || concat_ws(', ', concat_ws(' ', v_first, v_last), v_phone, v_soc) end, nullif(trim(p->>'message'), '')),
          'Répondre à la demande du site', v_today) returning id into v_lead;
  perform public.notify(v_est, 'commercial', 'demande_site', 'attention', 'Nouvelle demande : ' || v_title,
                        concat_ws(' · ', case when v_date is not null then 'le ' || to_char(v_date, 'DD/MM/YYYY') end, case when v_n is not null then v_n || ' personnes' end), 'leads', v_lead, 'demande_site:' || v_lead);
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.submit_lead(jsonb, text) from public, anon, authenticated;
grant execute on function public.submit_lead(jsonb, text) to service_role;
