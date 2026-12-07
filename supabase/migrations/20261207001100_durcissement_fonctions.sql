-- Migration 0011 : durcissement – les fonctions internes ne sont plus exposées par l'API
-- Fonctions de déclencheur : jamais appelées directement (les déclencheurs ne vérifient pas EXECUTE)
revoke execute on function public.events_before_insert() from authenticated;
revoke execute on function public.handle_new_user() from authenticated;
revoke execute on function public.reservations_before_insert() from authenticated;
revoke execute on function public.rooms_init_status() from authenticated;
revoke execute on function public.trg_checkout_creates_hk() from authenticated;
revoke execute on function public.trg_esb_firm_default() from authenticated;
revoke execute on function public.trg_events_status() from authenticated;
revoke execute on function public.trg_hk_task_status() from authenticated;
revoke execute on function public.trg_invoice_items_guard() from authenticated;
revoke execute on function public.trg_invoice_items_total() from authenticated;
revoke execute on function public.trg_payments_link() from authenticated;
revoke execute on function public.trg_quote_items_guard() from authenticated;
revoke execute on function public.trg_quote_items_total() from authenticated;
revoke execute on function public.trg_quotes_discount() from authenticated;
revoke execute on function public.trg_reservation_rooms_sync() from authenticated;
revoke execute on function public.trg_reservations_after() from authenticated;
revoke execute on function public.trg_reservations_status() from authenticated;
revoke execute on function public.trg_ticket_blocks_room() from authenticated;
revoke execute on function public.trg_ticket_sync_allocation() from authenticated;
revoke execute on function public.trg_leads_stage() from authenticated;
revoke execute on function public.trg_quotes_guard() from authenticated;
revoke execute on function public.trg_invoices_guard() from authenticated;
revoke execute on function public.trg_contracts_guard() from authenticated;
revoke execute on function public.trg_supplier_invoice_guard() from authenticated;
revoke execute on function public.touch_updated_at() from authenticated;
revoke execute on function public.audit_logs_protect() from authenticated;

-- Utilitaires internes (sans contrôle de droits propre)
revoke execute on function public.automation_enabled(uuid, text) from authenticated;
revoke execute on function public.automation_param(uuid, text, text, numeric) from authenticated;
revoke execute on function public.generate_event_tasks(uuid) from authenticated;

-- Lectures qui doivent respecter la RLS de l'utilisateur : passage en SECURITY INVOKER
alter function public.supplier_invoice_duplicates(uuid) security invoker;
alter function public.room_capacity(uuid, date) security invoker;
alter function public.rooms_sold(uuid, date) security invoker;
