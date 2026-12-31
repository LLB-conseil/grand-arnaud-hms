-- E-mails envoyés aux clients (devis, relances) : trace de chaque envoi. Écrit uniquement par la fonction serveur « send-quote ».
create table if not exists public.email_messages (
  id           uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id),
  kind         text not null check (kind in ('devis', 'relance')),
  quote_id     uuid references public.quotes(id) on delete set null,
  contact_id   uuid references public.contacts(id) on delete set null,
  sender       text not null,
  recipients   text[] not null check (cardinality(recipients) > 0),
  cc           text[] not null default '{}',
  subject      text not null,
  body         text not null,
  status       text not null default 'en_cours' check (status in ('en_cours', 'envoye', 'echec')),
  error        text,
  sent_by      uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index if not exists email_messages_quote_idx on public.email_messages (quote_id, created_at desc);
create index if not exists email_messages_contact_idx on public.email_messages (contact_id);
-- Un seul envoi en cours par devis : protège du double clic
create unique index if not exists email_messages_en_cours_uniq on public.email_messages (quote_id) where status = 'en_cours';

alter table public.email_messages enable row level security;
drop policy if exists email_messages_select on public.email_messages;
create policy email_messages_select on public.email_messages for select to authenticated using ((select public.has_perm('quotes.read')));
revoke all on public.email_messages from anon;
revoke insert, update, delete, truncate on public.email_messages from authenticated;

-- RGPD : quand un contact est anonymisé, le contenu de ses e-mails l'est aussi
create or replace function public.trg_contact_anonymized_emails()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.email_messages set recipients = array['[anonymisé]'], cc = '{}', subject = '[anonymisé]', body = '[anonymisé]' where contact_id = new.id;
  return null;
end $$;
revoke execute on function public.trg_contact_anonymized_emails() from public, anon, authenticated;
drop trigger if exists trg_contact_anonymized_emails on public.contacts;
create trigger trg_contact_anonymized_emails after update of anonymized_at on public.contacts
  for each row when (new.anonymized_at is not null and old.anonymized_at is null) execute function public.trg_contact_anonymized_emails();
