-- =====================================================================
-- Migration 0010 : tâches planifiées (pg_cron, disponible sur Supabase)
-- Ignorée si pg_cron n'est pas installé.
-- =====================================================================
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    -- 05:30 heure de Paris ≈ 04:30 UTC (hiver) – routine quotidienne
    perform cron.schedule('gah-routine-quotidienne', '30 4 * * *', 'select public.run_all_daily_automations()');
    -- Purge des interactions IA au-delà de 90 jours
    perform cron.schedule('gah-purge-ia', '0 3 * * 0', $c$delete from public.ai_interactions where created_at < now() - interval '90 days'$c$);
  end if;
end $$;
