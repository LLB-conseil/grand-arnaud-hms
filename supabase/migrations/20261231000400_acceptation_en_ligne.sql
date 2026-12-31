-- Acceptation d'un devis en ligne par le client, avec un lien personnel.
-- Le lien contient un jeton aléatoire ; la base n'en garde que l'empreinte. Aucune table n'est ouverte au public :
-- la page du client passe uniquement par la fonction serveur « quote-public ».

create table if not exists public.quote_links (
  token_hash text primary key check (length(token_hash) = 64),
  quote_id   uuid not null references public.quotes(id) on delete cascade,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists quote_links_quote_idx on public.quote_links (quote_id);
create table if not exists public.quote_acceptances (
  quote_id     uuid primary key references public.quotes(id) on delete restrict,
  signer_name  text not null check (length(trim(signer_name)) between 3 and 120),
  signer_role  text check (length(signer_role) <= 120),
  accepted_at  timestamptz not null default now(),
  ip           text,
  user_agent   text,
  total_ttc    numeric(12,2) not null,
  pdf_sha256   text                       -- empreinte du PDF accepté, conservé dans « generated-documents »
);
alter table public.quote_links enable row level security;        -- aucune règle : illisible depuis l'application
alter table public.quote_acceptances enable row level security;
revoke all on public.quote_links, public.quote_acceptances from anon, authenticated;
grant select on public.quote_acceptances to authenticated;
drop policy if exists quote_acceptances_select on public.quote_acceptances;
create policy quote_acceptances_select on public.quote_acceptances for select to authenticated using ((select public.has_perm('quotes.read')));

-- La logique d'acceptation est partagée entre l'équipe (accept_quote) et le client (accept_quote_online)
do $mig$
declare s text; n text;
begin
  if to_regprocedure('public.accept_quote_apply(uuid,text,text)') is null then
    s := pg_get_functiondef('public.accept_quote(uuid,text,text)'::regprocedure);
    n := replace(s, 'FUNCTION public.accept_quote(', 'FUNCTION public.accept_quote_apply(');
    n := replace(n, 'if not public.has_perm(''quotes.write'') then raise exception ''Droit insuffisant''; end if;', '');
    if position('has_perm' in n) > 0 or n = s then raise exception 'accept_quote : texte inattendu'; end if;
    execute n;
  end if;
end $mig$;
revoke execute on function public.accept_quote_apply(uuid, text, text) from public, anon, authenticated;
create or replace function public.accept_quote(p_quote uuid, p_signature_provider text default null, p_signature_ref text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('quotes.write') then raise exception 'Droit insuffisant'; end if;
  perform public.accept_quote_apply(p_quote, p_signature_provider, p_signature_ref);
end $$;

-- Nouveau lien pour un devis envoyé (le jeton n'est rendu qu'une fois)
create or replace function public.create_quote_link(p_quote uuid)
returns text language plpgsql security definer set search_path = public as $$
declare q record; v text;
begin
  if not public.has_perm('quotes.write') then raise exception 'Droit insuffisant' using errcode = '42501'; end if;
  select status, origin into q from public.quotes where id = p_quote;
  if not found then raise exception 'Devis introuvable'; end if;
  if q.origin = 'labevent' then raise exception 'Ce devis se gère dans LabEvent'; end if;
  if q.status <> 'envoye' then raise exception 'Le lien se crée sur un devis envoyé'; end if;
  v := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.quote_links (token_hash, quote_id) values (encode(sha256(convert_to(v, 'UTF8')), 'hex'), p_quote);
  return v;
end $$;
revoke execute on function public.create_quote_link(uuid) from public, anon;
grant execute on function public.create_quote_link(uuid) to authenticated;

-- Acceptation par le client : appelée seulement par la fonction serveur
create or replace function public.accept_quote_online(p_token_hash text, p_name text, p_role text, p_ip text, p_user_agent text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q public.quotes; v_ref text; v_err text;
begin
  select x.* into q from public.quotes x join public.quote_links l on l.quote_id = x.id where l.token_hash = p_token_hash and l.revoked_at is null for update of x;
  if not found then return jsonb_build_object('ok', false, 'reason', 'inconnu'); end if;
  if q.status = 'accepte' then return jsonb_build_object('ok', false, 'reason', 'deja_accepte'); end if;
  if q.status <> 'envoye' then return jsonb_build_object('ok', false, 'reason', 'indisponible'); end if;
  if q.valid_until < (now() at time zone 'Europe/Paris')::date then return jsonb_build_object('ok', false, 'reason', 'expire'); end if;
  if length(trim(coalesce(p_name, ''))) < 3 then return jsonb_build_object('ok', false, 'reason', 'nom'); end if;
  if q.event_id is not null and exists (select 1 from public.events where id = q.event_id and status in ('perdu', 'annule', 'termine')) then
    return jsonb_build_object('ok', false, 'reason', 'indisponible');
  end if;
  v_ref := to_char(now() at time zone 'Europe/Paris', 'YYYYMMDDHH24MISS') || '-' || left(p_token_hash, 8);
  begin
    perform public.accept_quote_apply(q.id, 'en_ligne', v_ref);
    insert into public.quote_acceptances (quote_id, signer_name, signer_role, ip, user_agent, total_ttc)
    values (q.id, trim(p_name), nullif(trim(coalesce(p_role, '')), ''), left(p_ip, 64), left(p_user_agent, 300), q.total_ttc);
  exception when others then
    v_err := sqlerrm;   -- le plus souvent : la salle a été prise entre-temps. Rien n'est enregistré, l'équipe est prévenue.
  end;
  if v_err is not null then
    perform public.notify(q.establishment_id, 'commercial', 'devis_acceptation', 'urgent', 'Devis ' || q.number || ' : le client veut accepter, mais c''est bloqué',
                          trim(p_name) || ' – ' || left(v_err, 300), 'quotes', q.id, 'acceptation_bloquee:' || q.id || ':' || current_date);
    return jsonb_build_object('ok', false, 'reason', 'conflit');
  end if;
  perform public.notify(q.establishment_id, 'commercial', 'devis_acceptation', 'info', 'Devis ' || q.number || ' accepté en ligne',
                        trim(p_name) || ' – ' || coalesce(q.title, ''), 'quotes', q.id, 'acceptation:' || q.id);
  return jsonb_build_object('ok', true, 'quote_id', q.id, 'ref', v_ref);
end $$;
revoke execute on function public.accept_quote_online(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.accept_quote_online(text, text, text, text, text) to service_role;
