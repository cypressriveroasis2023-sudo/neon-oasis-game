-- Operator supplies the SHA-256 of the originally reviewed manifest file as manifest_hash.
begin;
set local lock_timeout='3s';
lock table public.equipment_master in exclusive mode;
select set_config('review.rollback_hash', :'manifest_hash', true);
do $rollback$
declare r app_private.checkout_exception_release;
begin
 select * into strict r from app_private.checkout_exception_release where singleton for update;
 if r.manifest->>'fileHash' is distinct from current_setting('review.rollback_hash')
 or r.installed_guard is distinct from pg_get_functiondef('app_private.techcheck_transfer_custody_hold_v1(text)'::regprocedure)
 or r.rolled_back_at is not null then raise exception 'Release or installed guard changed';end if;
 execute r.original_guard;
 update app_private.checkout_exception_release set rolled_back_at=clock_timestamp(),rolled_back_by=session_user where singleton;
end$rollback$;
commit;
