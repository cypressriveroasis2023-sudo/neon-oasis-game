import {useEffect, useState, useSyncExternalStore, type ReactNode} from 'react';
import ManagerPhone from './ManagerPhone';
import ViewAsSwitch from './ViewAsSwitch';
import {MANAGER_PHONE_MEDIA, managerHello, managerHost, requestBoardView} from './managerBridge';
import {workspaceHash} from './workspaceNavigation';

/**
 * Tech Check in the side menu opens the Tech Check page and stays there.
 *
 * Until 3 Dec 2026 this door sent the owner on to the board's Manager tab by itself. After the board was rebuilt it no
 * longer opened on Manager, so the owner saw Tech Check flash and land on the Fleet board
 * (James: "when i click tech check tab it comes up and then goes back to the fleet board").
 * The manager view is now a button at the top of the page; pressing it opens the board on its Manager tab.
 */
export function openManagerView(section?: string): void {
  requestBoardView(section ? 'manager/' + section : 'manager');
  window.location.hash = workspaceHash({workspace: 'Fleet Dashboard', jobId: '', detail: false});
}

/** Shown only where the signed-in Tech Check app around this frame offers the manager view (the owner). */
export function ManagerViewButton() {
  if (!managerHost()) return null;
  return <><ViewAsSwitch/><button type='button' className='cos-manager-door-open' onClick={() => openManagerView()}>
    <b>Open the manager view</b><span>Truck inspections, what each truck carries, and today's IT / Service handoffs</span>
  </button></>;
}

const phoneMedia = MANAGER_PHONE_MEDIA;
const subscribePhone = (changed: () => void) => {
  const media = window.matchMedia(phoneMedia);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
};

export default function ManagerDoor({children}: {children: ReactNode}) {
  const phone = useSyncExternalStore(subscribePhone, () => window.matchMedia(phoneMedia).matches, () => false);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    if (!phone || !managerHost()) return;
    let current = true;
    managerHello().then(() => { if (current) setAllowed(true); }, () => { if (current) setAllowed(false); });
    return () => { current = false; };
  }, [phone]);
  if (phone && managerHost() && allowed === null) return <p role="status">Opening Tech Check…</p>;
  if (phone && allowed) return <ManagerPhone openDetail={openManagerView}/>;
  return <>{children}</>;
}
