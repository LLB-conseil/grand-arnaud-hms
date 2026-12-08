-- 2500 – Historique des prix d'une date (traçabilité des tarifs appliqués), lisible par le Revenue management
create or replace function public.rate_history(p_date date)
returns table (occurred_at timestamptz, actor text, action text, old_price numeric, new_price numeric, source text, rate_plan text)
language sql stable security definer set search_path = public as $$
  select a.occurred_at, coalesce(p.full_name, p.email, 'système'), a.action,
         (a.old_data->>'price_ttc')::numeric, (a.new_data->>'price_ttc')::numeric,
         coalesce(a.new_data->>'source', a.old_data->>'source'),
         (select rp.name from public.rate_plans rp where rp.id = coalesce(a.new_data->>'rate_plan_id', a.old_data->>'rate_plan_id')::uuid)
    from public.audit_logs a left join public.profiles p on p.id = a.actor_id
   where public.has_perm('revenue.read') and a.table_name = 'room_rates'
     and coalesce(a.new_data->>'stay_date', a.old_data->>'stay_date') = p_date::text
   order by a.occurred_at desc
   limit 30
$$;
revoke execute on function public.rate_history(date) from public, anon;
grant execute on function public.rate_history(date) to authenticated;
