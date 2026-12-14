-- LIVE repair record, CamerasOnSite goqrnolcvqnirjmzaeyk, 2026-12-14.
-- Task: investigate missing Blazer Clay incident footage. Site: Hartwood at Windstone.
--
-- 18:30:21.460734Z: camera_devices id 395 / Product ID 1982800 /
-- serial 210235X27VF218000254 / SPOTTER 236 restored from deactivated to active.
-- Previous activation_source: eyeforce_deactivation_20261130.
-- New activation_source: verified_field_repair_20261214.
-- Only activation_state, activation_source, activated_at, updated_at changed.
-- Guarded by exact registry/product/serial/unit identity, old activation/source,
-- current mHelp FIELD site with no hold, and current VCC/Watchful endpoint agreement.
-- Audit 104 retains before/after activation metadata; no IP/port/credential/schedule change.
-- Live COS readback: unit returned to Footage picker; all four channels listed recordings;
-- four incident-view clips from cameras 1, 3 and 4 were retrieved and preserved.
--
-- Follow-up: the new audit action was not recognized by the endpoint-claims completeness
-- gate and watchdog. The 18:43 watchdog logged unknown_audit_action_blocks_endpoint_claims.
-- This was an unintended consequence of the audit entry. It was corrected with the atomic,
-- MD5-guarded migration below at approximately 18:47Z. No audit history was erased/relabelled.
-- Both allow-lists recognize only this additional action. The endpoint-claims function also
-- validates its exact metadata shape: deactivated -> active; immutable identity; no other fields.
-- All other unknown audit actions still invalidate endpoint-history completeness.
-- Grants, role checks, security-definer settings, endpoints and schedules are unchanged.
--
-- Migration: cos_verified_field_activation_audit_compatibility
-- Before -> after function definition MD5:
-- cos_tracker_endpoint_claims_v1:
-- 9e94854b0414cc763374c40764aa4f32 -> 9c8ee31958ed3b5f321da9708179f45a
-- cos_sweep_watchdog_check_v1:
-- 23708107b2d467fed82418a6704cf31f -> 3faba2ed9d3d1668964e0ec92867075a
-- Immediate readback: unknown_audit_actions = []; 18/45 readings fresh, awaiting normal refresh.
-- The signed-in Owner used the existing COS Refresh control to request the normal check.
-- Recovery verified at approximately 18:49Z: watchdog status ok, reasons [], unknown actions [],
-- 37/45 eligible readings fresh; newest reading 18:48:53.910Z. This matches the prior 37-fresh
-- watchdog baseline. Existing Refresh request was logged started at 18:48:09.419266Z.
--
-- Rollback: if the activation restoration is proven wrong, use audit 104 before_state to restore
-- those four activation fields only, guarded by exact product/serial and the current repair source.
-- Retain the audit record. Do not remove this action's allow-list support while audit 104 exists:
-- doing so reintroduces the global hold. The compatibility change requires no rollback for an
-- activation reversal. To revert the function definitions themselves, first move the retained
-- activation audit into a supported, truthfully equivalent audit schema and verify completeness;
-- never delete or falsify history simply to clear the guard.
--
-- This is the exact already-applied compatibility migration; re-running its old-MD5 guards refuses.
DO $repair$
declare d text; needle text;
begin
 select pg_get_functiondef('public.cos_tracker_endpoint_claims_v1()'::regprocedure) into d;
 if md5(d) <> '9e94854b0414cc763374c40764aa4f32' then raise exception 'Endpoint claims changed; review before applying'; end if;
 needle := '''ADD_ROUTER_LINK'',''rename_device'')';
 if length(d)-length(replace(d,needle,'')) <> length(needle) then raise exception 'Endpoint allow-list anchor count changed'; end if;
 d := replace(d, needle, '''ADD_ROUTER_LINK'',''rename_device'',''restore_verified_field_camera'')');
 needle := '   or (action in(''MOVE_TO_ROOT'',''MOVE_TO_FIELD'')';
 if length(d)-length(replace(d,needle,'')) <> length(needle) then raise exception 'Endpoint validation anchor count changed'; end if;
 d := replace(d, needle, $guard$   or (action='restore_verified_field_camera' and (
      jsonb_typeof(before_state) is distinct from 'object'
      or coalesce(before_state->>'id','')!~'^[1-9][0-9]*$'
      or nullif(before_state->>'unit_key','') is null
      or nullif(before_state->>'device_serial','') is null
      or coalesce(before_state->>'mhelp_product_id','')!~'^[0-9]+$'
      or before_state->>'activation_state' is distinct from 'deactivated'
      or after_state->>'activation_state' is distinct from 'active'
      or (before_state-array['activation_state','activation_source','activated_at','updated_at'])
         is distinct from (after_state-array['activation_state','activation_source','activated_at','updated_at'])
      or (before_state-array['id','unit_key','device_serial','mhelp_product_id','activation_state','activation_source','activated_at','updated_at']) <> '{}'::jsonb
      or (after_state-array['id','unit_key','device_serial','mhelp_product_id','activation_state','activation_source','activated_at','updated_at']) <> '{}'::jsonb
   ))
$guard$ || needle);
 execute d;

 select pg_get_functiondef('public.cos_sweep_watchdog_check_v1()'::regprocedure) into d;
 if md5(d) <> '23708107b2d467fed82418a6704cf31f' then raise exception 'Watchdog changed; review before applying'; end if;
 needle := '''ADD_ROUTER_LINK'',''rename_device'')';
 if length(d)-length(replace(d,needle,'')) <> length(needle) then raise exception 'Watchdog allow-list anchor count changed'; end if;
 d := replace(d, needle, '''ADD_ROUTER_LINK'',''rename_device'',''restore_verified_field_camera'')');
 execute d;
end $repair$;

