import {useState} from 'react';
import {managerHost} from './managerBridge';
import {openViewAs, VIEW_AS_WORD, type ViewAsRole} from './viewAsDoor';
import './viewAsSwitch.css';

/**
 * Me · IT · Service, at the top of the manager's Tech Check (phone and desk).
 * IT and Service open the real tech screens over this page; "Back to me" there returns here.
 * Shown only inside the signed-in Tech Check app that offers the manager view (the Owner).
 */
export default function ViewAsSwitch() {
  const [busy, setBusy] = useState<ViewAsRole | null>(null);
  const [note, setNote] = useState('');
  if (!managerHost()) return null;
  const open = (role: ViewAsRole) => {
    if (busy) return;
    setBusy(role); setNote('');
    void openViewAs(role).then(ok => {
      setBusy(null);
      if (!ok) setNote('The ' + VIEW_AS_WORD[role] + ' view did not open. Close Tech Check, open it again, and try once more.');
    });
  };
  return <div className="cos-view-as-switch" role="group" aria-label="View Tech Check as">
    <span className="cos-view-as-switch-label">View as</span>
    <div className="cos-view-as-switch-pills">
      <button type="button" aria-pressed="true">Me</button>
      {(['it', 'service'] as const).map(role => <button type="button" key={role} aria-pressed="false" aria-busy={busy === role} onClick={() => open(role)}>{VIEW_AS_WORD[role]}</button>)}
    </div>
    <small>IT and Service show the real tech screens. Sign in there once with the test login.</small>
    {note && <p role="alert">{note}</p>}
  </div>;
}
