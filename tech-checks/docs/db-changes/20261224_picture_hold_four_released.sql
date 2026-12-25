-- Tech Check, applied by hand 24 Dec 2026 ~19:08 UTC on James's "a and yes" (1:06 PM CT).
-- Four field units taken off the picture / pulse hold list (app_private.cos_pulse_scope.held).
-- They had no mHelp hold; mHelp (FIELD, unflagged), Star4Live (online), one address and one A# link agreed for each.
-- HELIOS 009 (2339016), SPOTTER 263 (1995193), SPOTTER 265 (1995195), SS023.1 (2264694): 15 cameras.
-- Their pictures had not been refreshed since 18 Dec. No cron, audit, function or camera change.
-- Still held (mHelp sync hold_reason; release from the Fix list after a site check):
-- RANGER 029, SOLARSPOTTER 006 / 012 / 034 / 039, SPOTTER 304.
update app_private.cos_pulse_scope
   set held=array(select x from unnest(held) x where x <> all(array['2339016','1995193','1995195','2264694']))
 where held @> array['2339016','1995193','1995195','2264694'];

-- Before: {1713914,2036036,2339016,2301876,2229349,2232677,2275321,2275201,2300352,2264694,1995193,1995195,2242588}
-- After:  {1713914,2036036,2301876,2229349,2232677,2275321,2275201,2300352,2242588}

-- Rollback:
-- update app_private.cos_pulse_scope set held = held || array['2339016','1995193','1995195','2264694'];
