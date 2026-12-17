-- 17 Dec 2026, ~12:40 PM CT, James: "Yes proceed with recommendations".
-- Spotter 263 had no confirmed Watchful site, so Match Watchful could not run on it.
-- Evidence: mHelp places Spotter 263 (A# 1995193) in the FIELD at Division 1 Construction: New Huffman HS CTE,
-- 25400 Willy Ln, Huffman; the last 14 days of Watchful alarms on site 49a04afc-... come from camera "SS263_2".
-- The row already pointed at that site (match 0.86, "(Burn In)" in the label) but was never confirmed.
-- Applied by hand (Tech Check). One row; no camera, Watchful, audit or cron change.
-- Side effect to know: this site now also counts as confirmed for the christmas_newyear_2026 holiday campaign tables.
update holiday_watchful_sites set confirmed = true,
  notes = 'Confirmed 17 Dec 2026 on James''s yes: mHelp places Spotter 263 at New Huffman HS CTE and Watchful alarms on this site come from camera SS263_2.'
where holiday_label='christmas_newyear_2026' and site_label='Division I Const - New Huffman HS CTE (Burn In)'
  and watchful_project_id='49a04afc-72de-477e-bfe8-5b4d6adf58e3' and confirmed = false;

-- Rollback:
-- update holiday_watchful_sites set confirmed = false, notes = null
-- where holiday_label='christmas_newyear_2026' and site_label='Division I Const - New Huffman HS CTE (Burn In)';
