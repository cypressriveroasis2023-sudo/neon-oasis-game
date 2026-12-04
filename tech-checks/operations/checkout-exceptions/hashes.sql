select jsonb_object_agg(signature,encode(sha256(convert_to(pg_get_functiondef(signature::regprocedure),'UTF8')),'hex')) hashes
from unnest(array['app_private.techcheck_transfer_custody_hold_v1(text)',
 'app_private.techcheck_transfer_context_core_v1()','public.techcheck_transfer_context_v1()',
 'public.submit_techcheck_transfer_v2(uuid,uuid,text,integer,uuid,jsonb,jsonb,jsonb,jsonb,text,text)',
 'app_private.submit_techcheck_transfer_v2(uuid,uuid,text,integer,uuid,jsonb,jsonb,jsonb,jsonb,text,text)']) signature
