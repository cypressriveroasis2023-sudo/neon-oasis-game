import './watchfulStatusCard.css';
import React, {useEffect, useState} from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ViewErrorBoundary from './ViewErrorBoundary';
import MhelpLocationImport from './MhelpLocationImport';
import SimCancelChecklist from './SimCancelChecklist';
import {preloadBoard} from './FleetBoard';
import {startLoadProbe} from './loadTiming';
import './index.css';
import './shell.css';
import './companyTheme.css';
import './cameraHealthOverview.css';
import './visionAreas.css';
import './mhelpTicketPrivateSample.css';
// Times this open on the device itself (More > Load timing). It reads the browser's own timing records and a clock, nothing else.
startLoadProbe();
// The approved company workspace is dark, including technician assignment mode.
document.documentElement.dataset.theme = 'dark';
// James, 3 Dec 2026: COS always opens on the Fleet board. Camera Health is the board's Cameras tab, and the app keeps the
// last screen in the address, so reopening or reloading after a visit to Camera Health would open on it. Only a page
// load is moved; tapping Camera Health in the menu still opens it, and a link to one unit (?unit=) is kept.
if (/^#camera-health$/.test(location.hash)) history.replaceState(history.state, '', '#fleet-dashboard');
// James, 18 Dec 2026 ("this whole app is super slow now"): the board's code and the saved-board reader were fetched only
// after the session check had answered, so the board and its reads each waited a round trip behind it (measured on the
// live app: about 0.3 s and 0.15 s on a desk, more on a phone). Start both fetches now, while the session check is in
// flight. Code only: nothing is read or shown until the session is verified, exactly as before. Only where the board is
// what opens: inside the Tech Check page, not the technician queue, on a device that has shown the board.
if (window.parent !== window && new URLSearchParams(location.search).get('mode') !== 'production-assignments') {
  preloadBoard();
  void import('./durableFleetClient').catch(() => {});
}
function DevTicketSitePicker() {
  const [node, setNode] = useState<React.ReactNode>(null);
  useEffect(() => {
    void import('./TicketSitePicker').then(({TicketSitePickerPreview}) => setNode(<TicketSitePickerPreview />));
  }, []);
  return node;
}
const root = document.getElementById('root');
if (!root) throw new Error('Operations root is missing.');
ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <ViewErrorBoundary fallback={(retry, reference) => (
      <main className="cos-fleet-message" role="alert">
        <h1>Couldn’t display COS Operations</h1>
        <p>Try opening the workspace again.</p>
        <small>Display reference {reference}</small>
        <button type="button" onClick={retry}>Reopen workspace</button>
      </main>
    )}>
      {new URLSearchParams(location.search).get('locationImport') === '1' ? <MhelpLocationImport /> : new URLSearchParams(location.search).get('simCancelPreview') === '1' ? <SimCancelChecklist /> : import.meta.env.DEV && new URLSearchParams(location.search).get('ticketSitePicker') === '1' ? <DevTicketSitePicker /> : <App />}
    </ViewErrorBoundary>
  </React.StrictMode>
);
