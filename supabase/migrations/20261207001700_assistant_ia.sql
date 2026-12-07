-- 1700 – Phase 6 : assistant IA (désactivé par défaut) et pilotage des automatisations
-- L'IA ne fait que PROPOSER : lecture de facture (à valider), brouillons de réponse et de texte de devis
-- (à relire, jamais envoyés automatiquement). La clé du fournisseur IA est un secret de l'Edge Function,
-- jamais stockée en base ni dans l'application.

insert into public.permissions (code, module, label)
values ('ai.use', 'ia', 'Utiliser l''assistant IA (propositions à valider)')
on conflict (code) do nothing;

insert into public.role_permissions (role, permission)
select r::public.app_role, 'ai.use' from unnest(array['direction', 'commercial', 'finance', 'reception']) r
on conflict do nothing;

-- Interrupteur général de l'IA, désactivé tant que la direction ne l'a pas activé
insert into public.automation_settings (establishment_id, code, label, enabled, params)
select id, 'assistant_ia', 'Assistant IA (lecture des factures, brouillons de réponses et de devis)', false, '{}'::jsonb
  from public.establishments
on conflict (establishment_id, code) do nothing;

-- L'utilisateur courant peut-il utiliser l'IA ?
create or replace function public.ai_available()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_perm('ai.use')
     and exists (select 1 from public.automation_settings s
                 where s.code = 'assistant_ia' and s.enabled
                   and s.establishment_id = coalesce((select default_establishment_id from public.profiles where id = auth.uid()),
                                                     (select id from public.establishments order by created_at limit 1)))
$$;
revoke execute on function public.ai_available() from public, anon;
grant execute on function public.ai_available() to authenticated;

-- Lancer la routine quotidienne à la demande (direction / administrateur)
create or replace function public.run_automations_now()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_est uuid;
begin
  if not public.has_perm('settings.admin') then raise exception 'Droit insuffisant'; end if;
  v_est := coalesce((select default_establishment_id from public.profiles where id = auth.uid()),
                    (select id from public.establishments order by created_at limit 1));
  if v_est is null then raise exception 'Établissement introuvable'; end if;
  return public.run_daily_automations(v_est);
end $$;
revoke execute on function public.run_automations_now() from public, anon;
grant execute on function public.run_automations_now() to authenticated;
