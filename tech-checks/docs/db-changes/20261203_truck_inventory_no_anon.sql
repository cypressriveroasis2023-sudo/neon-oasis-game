-- Tech Check (goqrnolcvqnirjmzaeyk), applied 3 Dec 2026 ~21:20 UTC (James: "go" on closing the security gaps).
-- Migration name: truck_inventory_no_anon_v1.
-- Three Service truck-inventory functions could be called by the anon (signed-out) role. Two are SECURITY DEFINER
-- and already refuse anyone who is not a signed-in Service tech (require_role / auth.uid()), so this closes the door
-- rather than a live hole. Signed-in techs call them as `authenticated`, which keeps execute.
revoke execute on function public.service_save_my_truck_inventory_v3(jsonb, jsonb, integer, integer, integer, integer) from anon, public;
revoke execute on function public.submit_my_service_truck_inventory_check_v3(jsonb, jsonb, integer, integer, integer, integer) from anon, public;
revoke execute on function public.service_truck_stock_complete_v1(uuid) from anon, public;
grant execute on function public.service_save_my_truck_inventory_v3(jsonb, jsonb, integer, integer, integer, integer) to authenticated, service_role;
grant execute on function public.submit_my_service_truck_inventory_check_v3(jsonb, jsonb, integer, integer, integer, integer) to authenticated, service_role;
grant execute on function public.service_truck_stock_complete_v1(uuid) to authenticated, service_role;

-- Not changed here: Supabase Auth "leaked password protection" is off on both projects. It is a dashboard switch
-- (Authentication > Sign In / Providers > Email > Prevent use of leaked passwords) and cannot be set from SQL.

-- Rollback:
-- grant execute on function public.service_save_my_truck_inventory_v3(jsonb, jsonb, integer, integer, integer, integer) to anon;
-- grant execute on function public.submit_my_service_truck_inventory_check_v3(jsonb, jsonb, integer, integer, integer, integer) to anon;
-- grant execute on function public.service_truck_stock_complete_v1(uuid) to anon;
