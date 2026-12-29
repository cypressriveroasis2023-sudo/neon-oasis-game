// Every source the Needs you list and the manager's first screen read, each through the client its own tool uses. Reads only.
import {listHolidays} from './holidayCal';
import {readCases} from './investigations/client';
import {ManagerError, readManager} from './managerBridge';
import {readFixList} from './fixList';
import {readDesk} from './workDesk';
import {textReplies} from './textBlastDesk';
import {readSchedule} from './mhelpSchedule';
import {boardCount, type NeedSources} from './needsYou';

/** Every read at once; one that fails is null (named on the screen), one this sign-in is not offered is undefined. */
export async function readNeedSources(): Promise<NeedSources> {
  const [holidays, cases, manager, fix, desk, replies, schedule] = await Promise.all([
    listHolidays().then(r => r.ok ? r.data : null, () => null),
    readCases({action: 'list'}).then(list => list, () => null),
    readManager().then(s => s, (e: unknown) => e instanceof ManagerError && e.gone ? undefined : null),
    readFixList().then(r => r.holds ? r.holds.length : null, () => null),
    readDesk().catch(() => null),
    // Text replies: a server without reply reading answers 400 to the question, which means "not offered", not "unread".
    textReplies('replies').then(r => r.ok ? {open: r.data.open} : r.status === 400 || r.status === 404 ? undefined : null, () => null),
    readSchedule().catch(() => null),
  ]);
  return {board: boardCount(), holidays, cases, manager, fixHolds: fix, desk, replies, schedule};
}
