-- 1600 – Durcissement des droits sur les fichiers et les finances
-- 1) Fichiers privés : le droit de lecture ne donne plus le droit de supprimer ou de remplacer un fichier.
do $do$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    execute $p$drop policy if exists "gah_si_rw" on storage.objects$p$;
    execute $p$create policy "gah_si_r" on storage.objects for select to authenticated using (bucket_id = 'supplier-invoices' and (public.has_perm('finance.read')))$p$;
    execute $p$create policy "gah_si_i" on storage.objects for insert to authenticated with check (bucket_id = 'supplier-invoices' and (public.has_perm('finance.write')))$p$;
    execute $p$create policy "gah_si_u" on storage.objects for update to authenticated using (bucket_id = 'supplier-invoices' and (public.has_perm('finance.write'))) with check (bucket_id = 'supplier-invoices' and (public.has_perm('finance.write')))$p$;
    execute $p$create policy "gah_si_d" on storage.objects for delete to authenticated using (bucket_id = 'supplier-invoices' and (public.has_perm('finance.write')))$p$;
    execute $p$drop policy if exists "gah_evdoc_rw" on storage.objects$p$;
    execute $p$create policy "gah_evdoc_r" on storage.objects for select to authenticated using (bucket_id = 'event-documents' and (public.has_perm('events.read')))$p$;
    execute $p$create policy "gah_evdoc_i" on storage.objects for insert to authenticated with check (bucket_id = 'event-documents' and (public.has_perm('events.write')))$p$;
    execute $p$create policy "gah_evdoc_u" on storage.objects for update to authenticated using (bucket_id = 'event-documents' and (public.has_perm('events.write'))) with check (bucket_id = 'event-documents' and (public.has_perm('events.write')))$p$;
    execute $p$create policy "gah_evdoc_d" on storage.objects for delete to authenticated using (bucket_id = 'event-documents' and (public.has_perm('events.write')))$p$;
    execute $p$drop policy if exists "gah_photos_rw" on storage.objects$p$;
    execute $p$create policy "gah_photos_r" on storage.objects for select to authenticated using (bucket_id = 'operations-photos' and (public.has_perm('housekeeping.read') or public.has_perm('maintenance.read')))$p$;
    execute $p$create policy "gah_photos_i" on storage.objects for insert to authenticated with check (bucket_id = 'operations-photos' and (public.has_perm('housekeeping.write') or public.has_perm('maintenance.write')))$p$;
    execute $p$create policy "gah_photos_u" on storage.objects for update to authenticated using (bucket_id = 'operations-photos' and (public.has_perm('housekeeping.write') or public.has_perm('maintenance.write'))) with check (bucket_id = 'operations-photos' and (public.has_perm('housekeeping.write') or public.has_perm('maintenance.write')))$p$;
    execute $p$create policy "gah_photos_d" on storage.objects for delete to authenticated using (bucket_id = 'operations-photos' and (public.has_perm('housekeeping.write') or public.has_perm('maintenance.write')))$p$;
  end if;
end
$do$;

-- 2) Recherche de doublons réservée aux personnes ayant accès aux finances.
create or replace function public.supplier_invoice_duplicates(p_id uuid)
returns table (id uuid, invoice_number text, invoice_date date, amount_ttc numeric, reason text)
language sql stable security definer set search_path = public as $$
  select s2.id, s2.invoice_number, s2.invoice_date, s2.amount_ttc,
         case when s2.file_sha256 = s1.file_sha256 then 'fichier identique'
              when s2.invoice_number = s1.invoice_number then 'même numéro'
              else 'même montant et même date' end
    from public.supplier_invoices s1
    join public.supplier_invoices s2 on s2.id <> s1.id and s2.establishment_id = s1.establishment_id and s2.status <> 'rejete'
   where s1.id = p_id
     and (auth.uid() is null or public.has_perm('finance.read') or public.has_perm('finance.write'))
     and (s2.file_sha256 = s1.file_sha256
          or (s2.supplier_id = s1.supplier_id and s2.invoice_number = s1.invoice_number)
          or (s2.supplier_id = s1.supplier_id and s2.amount_ttc = s1.amount_ttc and s2.invoice_date = s1.invoice_date))
$$;
