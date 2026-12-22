-- Read-only preview. Exact product IDs only, never name-only matching.
-- mHelp field list is placement authority; links and camera rows provide IDs.
-- This is identity-candidate evidence, NOT approval to write device settings.
WITH approved AS (
  SELECT DISTINCT unit_key
  FROM public.holiday_schedule_choices
  WHERE holiday_label='christmas_newyear_2026'
    AND choice IN ('closed_christmas','closed_both_holidays','closed_whole_break')
), candidates AS (
  SELECT a.unit_key,l.mhelp_product_id AS pid
  FROM approved a JOIN app_private.cos_mhelp_unit_link l
    ON upper(trim(l.unit_key))=upper(trim(a.unit_key))
  WHERE nullif(l.mhelp_product_id,'') IS NOT NULL
  UNION
  SELECT a.unit_key,d.mhelp_product_id
  FROM approved a JOIN public.camera_devices d
    ON upper(trim(d.unit_key))=upper(trim(a.unit_key))
    AND d.activation_state='active' AND d.monitoring_enabled
    AND NOT coalesce(d.do_not_use,false)
  WHERE nullif(d.mhelp_product_id,'') IS NOT NULL
), product_usage AS (
  SELECT pid,count(DISTINCT unit_key) AS units FROM candidates GROUP BY pid
), evidence AS (
  SELECT a.unit_key,count(DISTINCT c.pid) AS product_count,
    count(DISTINCT c.pid) FILTER (
      WHERE f.placement='FIELD' AND f.lifecycle='UNFLAGGED'
        AND coalesce(f.hold_reason,'')=''
        AND f.placement_observed_at > now()-interval '24 hours'
        AND pu.units=1
    ) AS unheld_field_count,
    string_agg(DISTINCT c.pid,',') AS candidate_products,
    string_agg(DISTINCT nullif(f.hold_reason,''),'; ') AS source_holds
  FROM approved a
  LEFT JOIN candidates c USING(unit_key)
  LEFT JOIN product_usage pu USING(pid)
  LEFT JOIN app_private.cos_mhelp_field_list f ON f.mhelp_product_id=c.pid
  GROUP BY a.unit_key
)
SELECT *, CASE
  WHEN product_count=0 THEN 'HOLD_NO_EXACT_ID'
  WHEN product_count<>1 THEN 'HOLD_MULTIPLE_IDS'
  WHEN unheld_field_count<>1 THEN 'HOLD_FIELD_IDENTITY'
  ELSE 'IDENTITY_CANDIDATE_ONLY'
END AS readiness
FROM evidence ORDER BY readiness,unit_key;
