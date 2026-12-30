// Every source the Needs you list and the manager's first screen read, each through the client its own tool uses. Reads only.
import {listHolidays} from './holidayCal';
import {readCases} from './investigations/client';
import {ManagerError, readManager} from './managerBridge';
import {readFixList} from './fixList';
import {readDesk} from './workDesk';
import {textReplies} from './textBlastDesk';
import {readWatch} from './siteWatch';
import {boardCount, type NeedSources} from './needsYou';
import {readSchedule, type Schedule} from './mhelpSchedule';

/** Every read at once; one that fails is null (named on the screen), one this sign-in is not offered is undefined. */
export async function readNeedSources(): Promise<NeedSources & {schedule?: Schedule | null}> {
  const [holidays, cases, manager, fix, desk, replies, schedule, watch] = await Promise.all([
    listHolidays().then(r => r.ok ? r.data : null, () => null),
    readCases({action: 'list'}).then(list => list, () => null),
    readManager().then(s => s, (e: unknown) => e instanceof ManagerError && e.gone ? undefined : null),
    readFixList().then(r => r.holds ? r.holds.length : null, () => null),
    readDesk().catch(() => null),
    // Text replies: a server without reply reading answers 400 to the question, which means "not offered", not "unread".
    textReplies('replies').then(r => r.ok ? {open: r.data.open} : r.status === 400 || r.status === 404 ? undefined : null, () => null),
    // Today's mHelp jobs, for the Operations board. A schedule that cannot be read is named there, never taken as "no jobs".
    readSchedule().catch(() => null),
    // Sites nobody is watching. A server without the check (404) means "not offered", not "unread".
    readWatch().then(r => r.ok ? r.data : r.status === 404 ? undefined : null, () => null),
  ]);
  return {board: boardCount(), holidays, cases, manager, fixHolds: fix, desk, replies, schedule, watch};
}
