import './watchfulStatusCard.css';
import React, {useEffect, useState} from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ViewErrorBoundary from './ViewErrorBoundary';
import MhelpLocationImport from './MhelpLocationImport';
import SimCancelChecklist from './SimCancelChecklist';
import './index.css';
import './shell.css';
import './companyTheme.css';
import './cameraHealthOverview.css';
import './visionAreas.css';
import './mhelpTicketPrivateSample.css';
// The approved company workspace is dark, including technician assignment mode.
document.documentElement.dataset.theme = 'dark';
// James, 3 Dec 2026: COS always opens on the Fleet board. Camera Health is the board's Cameras tab, and the app keeps the
// last screen in the address, so reopening or reloading after a visit to Camera Health would open on it. Only a page
// load is moved; tapping Camera Health in the menu still opens it, and a link to one unit (?unit=) is kept.
if (/^#camera-health$/.test(location.hash)) history.replaceState(history.state, '', '#fleet-dashboard');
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
