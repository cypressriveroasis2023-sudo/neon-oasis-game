-- Run only on staging after installing the candidate, before browser QA.
-- This file only calls the pure policy helper; it never moves equipment.
do $test$
begin
 if not app_private.techcheck_checkout_skip_sim_checks_v1('truck_replenishment','{}','camv:010','[]') then
  raise exception 'Stock without SIM should skip SIM checks';
 end if;
 if app_private.techcheck_checkout_skip_sim_checks_v1('truck_replenishment','{}','camv:010','["00123"]') then
  raise exception 'Stock with SIM should retain SIM checks';
 end if;
 begin
  perform app_private.techcheck_checkout_skip_sim_checks_v1('installation','{}','camv:010','["N/A"]');
  raise exception 'Missing installation SIM was allowed';
 exception when raise_exception then
  if sqlerrm <> 'Enter the actual SIM number before sending this unit.' then raise;end if;
 end;
 if app_private.techcheck_checkout_skip_sim_checks_v1('installation','{}','camv:010','["00123"]') then
  raise exception 'Installation SIM checks cannot be skipped';
 end if;
 begin
  perform app_private.techcheck_checkout_skip_sim_checks_v1('installation','{"_checkout_intent":"swap"}','camv:010','[]');
  raise exception 'Swap with no selection was allowed';
 exception when raise_exception then
  if sqlerrm <> 'Choose Yes or No for the swap SIM.' then raise;end if;
 end;
 if not app_private.techcheck_checkout_skip_sim_checks_v1('installation','{"_checkout_intent":"swap","camv:010":{"sim_included":false}}','camv:010','[]') then
  raise exception 'Swap with explicit No should not require a SIM';
 end if;
 begin
  perform app_private.techcheck_checkout_skip_sim_checks_v1('installation','{"_checkout_intent":"swap","camv:010":{"sim_included":true}}','camv:010','[]');
  raise exception 'Swap Yes without SIM was allowed';
 exception when raise_exception then
  if sqlerrm <> 'Enter the actual SIM number before sending this unit.' then raise;end if;
 end;
 if app_private.techcheck_checkout_skip_sim_checks_v1('installation','{"_checkout_intent":"swap","camv:010":{"sim_included":true}}','camv:010','["00123"]') then
  raise exception 'Swap Yes should retain SIM checks';
 end if;
end
$test$;
