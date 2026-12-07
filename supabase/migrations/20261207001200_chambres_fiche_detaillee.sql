-- Migration 0012 : fiche chambre détaillée (surface, vue, literie, salle de bain, lien site)
alter table public.rooms
  add column surface_m2 numeric(6,2) check (surface_m2 > 0),
  add column view_label text,
  add column bed_description text,
  add column bathroom_type text check (bathroom_type in ('privative','partagee')),
  add column bathroom_notes text,
  add column shared_bathroom_with uuid references public.rooms(id),
  add column website_url text;
create trigger trg_rooms_audit after insert or update or delete on public.rooms for each row execute function public.audit_row();
create trigger trg_room_types_audit after insert or update or delete on public.room_types for each row execute function public.audit_row();
