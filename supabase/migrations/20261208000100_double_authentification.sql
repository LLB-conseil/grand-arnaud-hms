-- 2100 – Double authentification (E7)
-- Quand une personne a activé la double authentification, ses droits ne s'appliquent
-- qu'après saisie du code (session « aal2 ») : un mot de passe volé ne suffit plus,
-- même en appelant la base directement sans passer par l'application.

create or replace function public.mfa_ok()
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return true; end if;
  if coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2' then return true; end if;
  return not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified');
end $$;
grant execute on function public.mfa_ok() to authenticated;

create or replace function public.has_perm(p_code text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  with me as (select auth.uid() as uid)
  select public.mfa_ok() and coalesce(
    (select o.granted from public.user_permission_overrides o, me
      where o.user_id = me.uid and o.permission = p_code),
    exists (
      select 1 from public.user_roles ur
      join public.profiles p on p.id = ur.user_id and p.active
      left join public.role_permissions rp on rp.role = ur.role
      , me
      where ur.user_id = me.uid
        and (ur.role = 'admin' or rp.permission = p_code)
    ),
    false)
$$;

-- Qui a activé la double authentification (affiché dans Paramètres › Utilisateurs)
create or replace function public.mfa_status()
returns table (user_id uuid, enabled boolean)
language sql stable security definer set search_path = public as $$
  select p.id, exists (select 1 from auth.mfa_factors f where f.user_id = p.id and f.status::text = 'verified')
    from public.profiles p
   where public.has_perm('users.admin') or p.id = auth.uid()
$$;
revoke execute on function public.mfa_status() from public, anon;
grant execute on function public.mfa_status() to authenticated;

create or replace function public.has_role(p_role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select public.mfa_ok() and exists (select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
                 where ur.user_id = auth.uid() and ur.role = p_role and p.active)
$$;
