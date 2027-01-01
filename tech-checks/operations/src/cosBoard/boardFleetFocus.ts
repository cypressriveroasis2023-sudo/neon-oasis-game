/** Interactive Fleet board and card only; the television board keeps its own sizing and colors. */
export const FLEET_FOCUS_CSS = `
.cosb:not(.tv) {
  --fleet-up:#55f6a5;
  --fleet-red:#ff6879;
  --fleet-yellow:#ffe06b;
  --fleet-unknown:#d4cfc5;
}
.cosb:not(.tv) #kpi {margin-bottom:14px}
.cosb:not(.tv) #kpi .field-total {
  position:relative;display:flex;justify-content:space-between;align-items:center;text-align:left;
  width:100%;min-height:72px;padding:10px 39px 10px 14px;border:1px solid #eee7d3;
  border-radius:12px;color:#fbfaf6;background:linear-gradient(130deg,#3e3828,#141312);
  font:inherit;cursor:pointer
}
.cosb:not(.tv) #kpi .field-total span {display:grid;gap:2px}
.cosb:not(.tv) #kpi .field-total b {font-size:18px;font-weight:840}
.cosb:not(.tv) #kpi .field-total small {color:#eee7d3;font-size:12px;font-weight:670}
.cosb:not(.tv) #kpi .field-total strong {color:#eee7d3;font-size:38px;line-height:1;font-weight:860}
.cosb:not(.tv) .fleet-health-label {margin:10px 1px 6px;color:#eee7d3;font-size:12px;font-weight:750}
.cosb:not(.tv) #kpi .tile,.cosb:not(.tv) #kpi .mini {position:relative;min-height:54px}
.cosb:not(.tv) #kpi .tile {
  --focus-ink:var(--fleet-unknown);
  border:1px solid color-mix(in srgb,var(--focus-ink) 56%,#151513);
  background:linear-gradient(145deg,color-mix(in srgb,var(--focus-ink) 16%,#121110),#11110f 86%);
  box-shadow:inset 0 1px 0 #ffffff12;
}
.cosb:not(.tv) #kpi .tile.t-up {--focus-ink:var(--fleet-up)}
.cosb:not(.tv) #kpi .tile.t-down {--focus-ink:var(--fleet-red)}
.cosb:not(.tv) #kpi .tile.t-issues {--focus-ink:var(--fleet-yellow)}
.cosb:not(.tv) #kpi .tile .num {color:var(--focus-ink);font-weight:850}
.cosb:not(.tv) #kpi .tile .lab {color:#fbfaf6;font-weight:760}
.cosb:not(.tv) #kpi button::after {
  content:"";position:absolute;top:12px;right:12px;width:8px;height:8px;
  border-top:2px solid var(--focus-ink,#d2cec4);border-right:2px solid var(--focus-ink,#d2cec4);transform:rotate(45deg);
}
.cosb:not(.tv) #kpi .mini {padding-right:25px}
.cosb:not(.tv) #kpi .mini::after {width:6px;height:6px}
.cosb:not(.tv) #kpi [aria-pressed="true"] {border-color:var(--focus-ink,#eee7d3);box-shadow:inset 0 0 0 1px var(--focus-ink,#eee7d3)}
.cosb:not(.tv) #kpi button:focus-visible,.cosb:not(.tv) .row:focus-visible,.cosb:not(.tv) #panel .t-ck:focus-visible {
  outline:3px solid #f9f6ef;outline-offset:2px
}
.cosb:not(.tv) #count {color:#f8f5eb;font-weight:780;font-size:15px;scroll-margin-top:84px}
.cosb:not(.tv) #count:focus-visible {outline:2px solid #eee7d3;outline-offset:3px;border-radius:4px}
.cosb:not(.tv) .row.s-up {--c:var(--fleet-up)}
.cosb:not(.tv) .row.s-down {--c:var(--fleet-red)}
.cosb:not(.tv) .row.s-issues {--c:var(--fleet-yellow)}
.cosb:not(.tv) .row.s-unknown {--c:var(--fleet-unknown)}
.cosb:not(.tv) .row .pill {
  color:var(--c,#f8f5eb);font-weight:800;background:color-mix(in srgb,var(--c,#c0baac) 16%,#11100f)
}
.cosb:not(.wide):not(.tv) .row .name {font-size:20px;font-weight:820;line-height:1.13}
.cosb:not(.wide):not(.tv) .row .sub {font-size:15px;line-height:1.35;color:#f1ecdb}
.cosb:not(.wide):not(.tv) .row .side {font-size:20px}
.cosb:not(.tv) #panel .tools {margin:0 0 10px}
.cosb:not(.tv) #panel .t-ck {
  appearance:none;display:grid;gap:3px;width:100%;min-height:61px;text-align:left;
  padding:12px 16px;border:1px solid #eee7d3;border-radius:13px;
  background:linear-gradient(135deg,#eee7d3,#eee7d3);color:#131311;
  box-shadow:inset 0 1px 0 #ffffff8a;font:inherit;cursor:pointer
}
.cosb:not(.tv) #panel .t-ck b {font-size:19px;font-weight:850;line-height:1.15}
.cosb:not(.tv) #panel .t-ck span {font-size:13.5px;font-weight:670;line-height:1.3}
.cosb:not(.tv) #panel .t-ck:disabled {cursor:wait;opacity:.82}
.cosb:not(.tv) #panel .chkb {
  --check-ink:#eee7d3;display:grid;gap:5px;padding:13px 15px;
  border:1px solid color-mix(in srgb,var(--check-ink) 72%,#181716);border-left:4px solid var(--check-ink);
  background:linear-gradient(135deg,color-mix(in srgb,var(--check-ink) 13%,#11100f),#11100f 85%);
  overflow-wrap:anywhere
}
.cosb:not(.tv) #panel .chkb.check-reachable {--check-ink:var(--fleet-up)}
.cosb:not(.tv) #panel .chkb.check-down {--check-ink:var(--fleet-red)}
.cosb:not(.tv) #panel .chkb.check-unconfirmed {--check-ink:var(--fleet-yellow)}
.cosb:not(.tv) #panel .check-title {color:var(--check-ink);font-weight:840;font-size:17px}
.cosb:not(.tv) #panel .check-detail {color:#f8f5eb;font-size:15px;line-height:1.4;margin:0}
/* Router presentation is deliberately distinct from the POSITIVE camera check. */
.cosb:not(.tv) #panel .router-quick {
  --router-ink:var(--fleet-unknown);
  display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
  margin:0 0 10px;padding:12px 14px;border:1px solid #4d4631;border-radius:13px;background:#161514
}
.cosb:not(.tv) #panel .router-quick > div {display:grid;gap:4px;min-width:0}
.cosb:not(.tv) #panel .router-quick.router-online {--router-ink:var(--fleet-up)}
.cosb:not(.tv) #panel .router-quick.router-offline {--router-ink:var(--fleet-red)}
.cosb:not(.tv) #panel .router-quick-k {font-size:12px;color:#d6d2c8;font-weight:780;letter-spacing:.03em}
.cosb:not(.tv) #panel .router-quick strong {color:var(--router-ink);font-size:17px;font-weight:840}
.cosb:not(.tv) #panel .router-quick small {color:#f1ecdb;font-size:13px}
.cosb:not(.tv) #panel .router-quick-open {
  color:#f9f7f0;background:#3b3626;border:1px solid #eee7d3;border-radius:9px;
  min-height:44px;padding:7px 11px;font:inherit;font-size:13px;font-weight:780;cursor:pointer
}
.cosb:not(.tv) #panel .router-quick-open:focus-visible {outline:3px solid #f9f6ef;outline-offset:2px}
@media (max-width:619px) {
  .cosb:not(.tv) #kpi .tile .num {font-size:clamp(32px,9.2vw,44px)}
  .cosb:not(.tv) #kpi .tile .lab {font-size:15px}
  .cosb:not(.tv) #kpi .tile {min-height:80px;padding-right:25px}
}
`;

export const CAMERA_CARD_PARITY_CSS = `
.cosb #panel .card-shortcuts {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:8px 0 0}
.cosb #panel .card-shortcuts button {min-height:45px;white-space:normal;line-height:1.2;text-align:center;font-weight:750;background:var(--s2);border:1px solid var(--line2);border-radius:10px;padding:10px 13px;font-size:14.5px;color:var(--tx)}
.cosb #panel .card-shortcuts small {display:block;font-size:11px}
.cosb #panel .card-shortcuts button:disabled,.cosb #panel .t-ck:disabled:not([aria-busy="true"]) {background:#1e1d1c;color:#dedbd3;border-color:#675d42;cursor:not-allowed;opacity:1}
.cosb #panel .card-playback {font-size:13px;color:#cfcabf;margin:0 2px 10px}
`;
