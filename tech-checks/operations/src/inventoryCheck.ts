import {inventoryProof} from '../../supabase/functions/cos-fix-list/inventoryProof.ts';
import {readMhelpInventoryAuthority} from './mhelpInventoryAuthority';

type Row = Record<string, any>;
const sha = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);

export function inventoryReview(row: Row): string {
  const b = row.binding;
  if (b?.placementHeld) return 'Check placement';
  if (b?.state === 'held') return b.reason === 'identity_conflict' ? 'Conflicting unit records' : 'Check possible duplicate';
  if (b?.state !== 'unlinked' || !b.reason || b.reason === 'no_reviewed_inventory_binding') return '';
  if (/type.changed/i.test(b.reason)) return 'Check equipment type';
  if (/label/i.test(b.reason)) return 'Check unit name';
  if (/installation/i.test(b.reason)) return 'Check installation';
  return 'Check identity and site';
}

/** Compare the raw receipt, before any authorized display overrides. A new board
 * timestamp alone does not prove the mHelp read or any of its contents. */
export async function verifyInventory(receipt: Row, before: number, value: any, now: number) {
  const at = Date.parse(receipt?.checkedAt);
  if (receipt?.contract !== 'COS_INVENTORY_CHECK_V1' || !sha(receipt.sourceSha256) || !sha(receipt.digest) ||
      !Number.isFinite(at) || at <= before || at > now + 60000 || now - at > 10 * 60000 ||
      ![receipt.total,receipt.field,receipt.shop].every(n => Number.isSafeInteger(n) && n >= 0) ||
      receipt.total < 1 || receipt.total !== receipt.field + receipt.shop)
    throw Error('No new mHelp reading was confirmed.');
  if (!value || !(Date.parse(value.lastApiReadAt) >= at)) return null;
  const inventory = readMhelpInventoryAuthority(value, now);
  if (!inventory?.live || inventory.stale || inventory.sourceSha256 !== receipt.sourceSha256 ||
      inventory.total !== receipt.total || inventory.field !== receipt.field || inventory.shop !== receipt.shop)
    throw Error('The board and the new mHelp list differ. Check again.');
  const proof = await inventoryProof(value.records, 'board');
  if (proof.digest !== receipt.digest) throw Error('An A#, name, placement, site or equipment flag differs. Check again.');
  return inventory;
}

export async function forceInventory(io: {
  current: () => boolean; read: () => any; request: () => Promise<Row>; rebuild: () => Promise<unknown>;
  say: (s: string) => void; wait: (n: number) => Promise<void>; now: () => number;
}) {
  const assertCurrent = () => { if (!io.current()) throw Error('Reopen Fleet to verify the current account.'); };
  assertCurrent();
  const before = Date.parse(io.read()?.lastApiReadAt) || 0;
  io.say('Reading mHelp…');
  const receipt = await io.request();
  assertCurrent();
  await verifyInventory(receipt, before, null, io.now());
  io.say('Checking the saved board against mHelp…');
  // One retry if we joined a board publish already in progress. Never repeat the vendor call.
  for (let i = 0; i < 90; i++) {
    assertCurrent();
    if (i === 0 || i === 45) await io.rebuild();
    assertCurrent();
    const value = io.read();
    const result = await verifyInventory(receipt, before, value, io.now());
    assertCurrent();
    if (result && io.read() === value) return result;
    await io.wait(1000);
  }
  throw Error('mHelp replied, but the new inventory did not reach this board. Check again.');
}
