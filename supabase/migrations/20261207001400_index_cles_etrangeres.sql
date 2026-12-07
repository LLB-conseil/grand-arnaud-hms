-- Migration 0014 : un index pour chaque clé étrangère qui n'en a pas (performances à mesure que l'historique grossit)
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname,
           (select string_agg(quote_ident(a.attname), ', ' order by k.ord)
              from unnest(c.conkey) with ordinality k(attnum, ord)
              join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols
      from pg_constraint c
      join pg_namespace n on n.oid = (select relnamespace from pg_class where oid = c.conrelid)
     where c.contype = 'f' and n.nspname = 'public'
       and not exists (
         select 1 from pg_index i
          where i.indrelid = c.conrelid
            and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] = c.conkey)
  loop
    execute format('create index if not exists %I on %s (%s)', left('ix_' || r.conname, 63), r.tbl, r.cols);
  end loop;
end $$;

-- profils : une seule politique de lecture et une seule de modification (au lieu de deux cumulées)
drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_update_self on public.profiles;
drop policy if exists profiles_admin on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.has_perm('staff.basic')) or (select public.has_perm('users.admin')));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.has_perm('users.admin')))
  with check ((select public.has_perm('users.admin'))
              or (id = (select auth.uid()) and active = (select p.active from public.profiles p where p.id = (select auth.uid()))));
create policy profiles_insert on public.profiles for insert to authenticated with check ((select public.has_perm('users.admin')));
create policy profiles_delete on public.profiles for delete to authenticated using ((select public.has_perm('users.admin')));
