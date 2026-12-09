const PRODUCT = /^[1-9][0-9]{0,14}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseUnitWorkUpdate(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const b = value as Record<string, unknown>;
  const {requestId, productId, kind, status, workDate, note} = b;
  if (Object.keys(b).length !== 6 ||
      typeof requestId !== 'string' || !UUID.test(requestId) ||
      typeof productId !== 'string' || !PRODUCT.test(productId) ||
      !['pickup','delivery','service','customer_email'].includes(String(kind)) ||
      (status !== 'planned' && status !== 'done') || (kind === 'customer_email' && status !== 'done') ||
      typeof workDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(workDate) ||
      typeof note !== 'string' || note.length > 300 || /[\u0000-\u001f\u007f]/.test(note)) return null;
  const parsed = new Date(workDate + 'T12:00:00Z');
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0,10) !== workDate) return null;
  return {requestId,productId,kind:String(kind),status,workDate,note:note.trim()};
}
