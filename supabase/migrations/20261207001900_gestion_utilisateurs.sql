-- 1900 – Gestion des utilisateurs depuis l'application
-- Garde-fous : on ne se désactive pas soi-même, et il reste toujours au moins un administrateur actif.

create or replace function public.guard_last_admin()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_left int;
begin
  if tg_table_name = 'profiles' then
    if not (old.active and not new.active) then return new; end if;
    if new.id = auth.uid() then raise exception 'Vous ne pouvez pas désactiver votre propre compte'; end if;
    v_user := new.id;
  else
    if old.role <> 'admin' then return old; end if;
    v_user := old.user_id;
  end if;
  if exists (select 1 from public.user_roles where user_id = v_user and role = 'admin') then
    select count(*) into v_left from public.user_roles ur join public.profiles p on p.id = ur.user_id
     where ur.role = 'admin' and p.active and ur.user_id <> v_user;
    if v_left = 0 then raise exception 'Il doit rester au moins un administrateur actif'; end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists trg_profiles_last_admin on public.profiles;
create trigger trg_profiles_last_admin before update of active on public.profiles
  for each row execute function public.guard_last_admin();
drop trigger if exists trg_user_roles_last_admin on public.user_roles;
create trigger trg_user_roles_last_admin before delete on public.user_roles
  for each row execute function public.guard_last_admin();

-- Correction : la règle de modification de sa propre fiche relisait la table profiles dans sa
-- condition, ce qui provoquait une boucle (« infinite recursion detected in policy »).
create or replace function public.my_profile_active()
returns boolean language sql stable security definer set search_path = public as $$
  select active from public.profiles where id = auth.uid()
$$;
revoke execute on function public.my_profile_active() from public, anon;
grant execute on function public.my_profile_active() to authenticated;

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.has_perm('users.admin')))
  with check ((select public.has_perm('users.admin')) or (id = (select auth.uid()) and active = (select public.my_profile_active())));
