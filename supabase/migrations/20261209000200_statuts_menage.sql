-- Ménage : statut de chambre modifiable à tout moment (checklist, carte chambre, tableau de bord),
-- avec historique daté et signé. Propreté (hk_status) et occupation (occupied) restent deux informations distinctes.
--   a_nettoyer = À nettoyer · en_cours = En nettoyage · nettoyee = Contrôle nécessaire
--   prete / controlee = Propre · bloquee = Hors service

create table if not exists public.room_status_history (
  id          bigint generated always as identity primary key,
  room_id     uuid not null references public.rooms(id) on delete cascade,
  from_status public.hk_status,
  to_status   public.hk_status not null,
  source      text not null default 'automatique' check (source in ('manuel', 'tache', 'maintenance', 'automatique')),
  note        text,
  changed_by  uuid references auth.users(id),
  changed_at  timestamptz not null default now()
);
create index if not exists room_status_history_room_idx on public.room_status_history (room_id, changed_at desc);
alter table public.room_status_history enable row level security;
drop policy if exists room_status_history_select on public.room_status_history;
create policy room_status_history_select on public.room_status_history for select to authenticated
  using ((select public.has_perm('housekeeping.read')) or (select public.has_perm('reservations.read')));
grant select on public.room_status_history to authenticated;

-- Tout changement de propreté est historisé, quelle qu'en soit l'origine
create or replace function public.trg_room_status_history()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.hk_status is distinct from old.hk_status then
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    insert into public.room_status_history (room_id, from_status, to_status, source, note, changed_by)
    values (new.room_id, old.hk_status, new.hk_status,
            coalesce(nullif(current_setting('gah.hk_source', true), ''), case when auth.uid() is null then 'automatique' else 'manuel' end),
            nullif(current_setting('gah.hk_note', true), ''), auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists trg_room_status_history on public.room_status;
create trigger trg_room_status_history before update of hk_status on public.room_status
  for each row execute function public.trg_room_status_history();

-- Les changements venant d'une tâche de ménage sont étiquetés « tâche »
create or replace function public.trg_hk_task_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'en_cours' then new.started_at := coalesce(new.started_at, now()); end if;
  if new.status = 'fait' then new.done_at := coalesce(new.done_at, now()); end if;
  if new.status = 'controle' then new.checked_at := coalesce(new.checked_at, now()); new.checked_by := coalesce(new.checked_by, auth.uid()); end if;
  if coalesce(current_setting('gah.hk_source', true), '') <> 'manuel' then
    perform set_config('gah.hk_source', 'tache', true);
    update public.room_status set
      hk_status = case new.status when 'a_faire' then 'a_nettoyer' when 'en_cours' then 'en_cours'
                                  when 'fait' then 'nettoyee' when 'controle' then 'prete' else hk_status end,
      assigned_to = coalesce(new.assigned_to, assigned_to),
      updated_at = now(), updated_by = auth.uid()
    where room_id = new.room_id and hk_status <> 'bloquee';
    perform set_config('gah.hk_source', '', true);
  end if;
  return new;
end $$;

-- Changement manuel : prioritaire sur l'automatique, y compris pour sortir du « hors service »
create or replace function public.set_room_status(p_room uuid, p_status public.hk_status, p_note text default null, p_date date default current_date)
returns void language plpgsql security definer set search_path = public as $$
declare v_task uuid; v_task_status public.task_status;
begin
  if not (public.has_perm('housekeeping.write') or public.has_perm('reservations.write')) then
    raise exception 'Droit insuffisant pour modifier le statut d''une chambre';
  end if;
  if not exists (select 1 from public.room_status where room_id = p_room) then raise exception 'Chambre inconnue'; end if;
  perform set_config('gah.hk_source', 'manuel', true);
  perform set_config('gah.hk_note', coalesce(trim(p_note), ''), true);
  update public.room_status set hk_status = p_status, updated_by = auth.uid(), updated_at = now() where room_id = p_room;
  -- La tâche du jour suit le statut choisi, pour que l'écran ménage reste cohérent
  v_task_status := case p_status when 'a_nettoyer' then 'a_faire' when 'en_cours' then 'en_cours' when 'nettoyee' then 'fait'
                                 when 'controlee' then 'controle' when 'prete' then 'controle' else null end;
  if v_task_status is not null then
    select id into v_task from public.housekeeping_tasks where room_id = p_room and task_date = p_date and status <> 'annule' order by priority limit 1;
    if v_task is not null then update public.housekeeping_tasks set status = v_task_status where id = v_task and status <> v_task_status; end if;
  end if;
  perform set_config('gah.hk_source', '', true);
  perform set_config('gah.hk_note', '', true);
end $$;
revoke execute on function public.set_room_status(uuid, public.hk_status, text, date) from public, anon;
grant execute on function public.set_room_status(uuid, public.hk_status, text, date) to authenticated;

-- Historique lisible (noms des personnes, sans donnée client)
create or replace function public.room_status_log(p_room uuid, p_limit int default 20)
returns table (changed_at timestamptz, from_status public.hk_status, to_status public.hk_status, source text, note text, who text)
language sql stable security definer set search_path = public as $$
  select h.changed_at, h.from_status, h.to_status, h.source, h.note, coalesce(p.full_name, case when h.changed_by is null then 'Automatique' end)
    from public.room_status_history h left join public.profiles p on p.id = h.changed_by
   where h.room_id = p_room and (public.has_perm('housekeeping.read') or public.has_perm('reservations.read'))
   order by h.changed_at desc limit least(greatest(p_limit, 1), 200)
$$;
revoke execute on function public.room_status_log(uuid, int) from public, anon;
grant execute on function public.room_status_log(uuid, int) to authenticated;

-- Blocage / déblocage par la maintenance : historisé comme tel
create or replace function public.trg_ticket_sync_allocation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('gah.hk_source', 'maintenance', true);
  if new.blocks_room and new.status <> 'termine' then
    insert into public.room_allocations (room_id, period, kind, maintenance_ticket_id, reason)
    values (new.room_id, daterange(new.block_from, new.block_to, '[)'), 'hors_service', new.id, new.title)
    on conflict (maintenance_ticket_id) where maintenance_ticket_id is not null
    do update set room_id = excluded.room_id, period = excluded.period, reason = excluded.reason;
    update public.room_status set hk_status = 'bloquee', updated_at = now()
     where room_id = new.room_id and current_date >= new.block_from and current_date < new.block_to;
  else
    delete from public.room_allocations where maintenance_ticket_id = new.id;
    if tg_op = 'UPDATE' and old.blocks_room then
      update public.room_status set hk_status = 'a_nettoyer', updated_at = now()
       where room_id = old.room_id and hk_status = 'bloquee';
    end if;
  end if;
  perform set_config('gah.hk_source', '', true);
  return new;
exception when exclusion_violation then
  raise exception 'Impossible de bloquer la chambre : une réservation existe sur la période. Déplacez-la d''abord.'
    using errcode = 'P0001', hint = 'CONFLIT_CHAMBRE';
end $$;

revoke execute on function public.trg_room_status_history() from public, anon, authenticated;
revoke execute on function public.trg_hk_task_status() from public, anon, authenticated;
revoke execute on function public.trg_ticket_sync_allocation() from public, anon, authenticated;
