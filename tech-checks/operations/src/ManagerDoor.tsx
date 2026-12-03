import type {ReactNode} from 'react';
import {managerHost, requestBoardView} from './managerBridge';
import {workspaceHash} from './workspaceNavigation';

/**
 * Tech Check in the side menu opens the Tech Check page and stays there.
 *
 * Until 3 Dec 2026 this door sent the owner on to the board's Manager tab by itself. After the board was rebuilt it no
 * longer opened on Manager, so the owner saw Tech Check flash and land on the Fleet board
 * (James: "when i click tech check tab it comes up and then goes back to the fleet board").
 * The manager view is now a button at the top of the page; pressing it opens the board on its Manager tab.
 */
export function openManagerView(): void {
  requestBoardView('manager');
  window.location.hash = workspaceHash({workspace: 'Fleet Dashboard', jobId: '', detail: false});
}

/** Shown only where the signed-in Tech Check app around this frame offers the manager view (the owner). */
export function ManagerViewButton() {
  if (!managerHost()) return null;
  return <button type='button' className='cos-manager-door-open' onClick={openManagerView}>
    <b>Open the manager view</b><span>Truck inspections, what each truck carries, and today's IT / Service handoffs</span>
  </button>;
}

export default function ManagerDoor({children}: {children: ReactNode}) {
  return <>{children}</>;
}
