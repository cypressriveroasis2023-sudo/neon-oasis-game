/** A readiness code such as not_started reads as plain words: Not started. Ready stays Ready. */
export const readinessWords=(status:unknown)=>{const text=String(status??'').replace(/_/g,' ').trim();return text?text[0].toUpperCase()+text.slice(1).toLowerCase():'No readiness record';};
