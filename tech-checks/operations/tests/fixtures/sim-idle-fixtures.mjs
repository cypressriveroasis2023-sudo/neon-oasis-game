// Idle SIMs test facts: made-up units, serials and dates only. NOW is Wed 23 Dec 2026, 10:00 AM Central.
export const NOW = Date.parse('2026-12-23T16:00:00Z');
export const WATCH = '2026-11-26T06:07:00.486Z';
export const S = n => 'RF30' + String(n).padStart(11, '0');
const shop = (n, extra = {}) => ({unit: 'SPOTTER ' + n, serial: S(n), model: 'InHand IR300', carrier: 'AT&T', since: WATCH, atLeast: true, placement: 'SHOP', held: false, onMhelp: true, mhelpName: 'Spotter ' + n, site: 'Cameras OnSite', cameras: 1, ...extra});
/** What cos-sim-idle answers for `read`. */
export const answer = (over = {}) => ({
  at: '2026-12-23T16:00:00Z', pullAt: '2026-12-23T15:37:01Z', watchSince: WATCH, mhelpAt: '2026-12-23T15:46:00Z', canKeep: true,
  routers: [
    shop(101),                                                                    // dark the whole watch
    shop(102, {since: '2026-12-03T14:07:00Z', atLeast: false, inhandLast: '2026-11-20T10:00:00Z', carrier: 'T-Mobile'}),   // exact pull
    shop(103, {since: '2026-12-05T09:00:00Z', atLeast: true, inhandLast: '2026-12-05T09:00:00Z', carrier: 'Verizon'}),   // InHand's own last connection wins
    shop(104, {askedAt: '2026-12-10T18:00:00Z'}),                                 // cancel already emailed
    shop(105, {keptAt: '2026-12-20T18:00:00Z', keptBy: 'Synthetic Owner', keptUntil: '2027-03-20T18:00:00Z'}),
    shop(106, {placement: 'FIELD', site: 'Synthetic Yard, 12 Test St', since: '2026-12-01T12:00:00Z', atLeast: false}),
    shop(107, {placement: undefined, held: true}),                                // mHelp record on hold
    {unit: 'SPOTTER 098', serial: S(98), carrier: 'AT&T', since: WATCH, atLeast: true, held: false, onMhelp: false, cameras: 0},   // not on mHelp
  ],
  unlinked: [
    {serial: S(900), name: S(900), model: 'IR300', lastSeen: '2024-09-24T19:24:50Z'},
    {serial: S(901), name: 'Spotter 016', model: 'IR300', lastSeen: '2025-01-03T19:41:29Z'},
    {serial: S(902), name: 'Old spare', keptAt: '2026-12-21T18:00:00Z', keptBy: 'Synthetic Owner', keptUntil: '2027-03-21T18:00:00Z'},
  ],
  other: {mofi: 10, noSerial: 4, watched: 284, online: 162},
  drawer: {inDrawer: 24, onTruck: 4, total: 28, oldest: '2026-11-25T16:04:32Z', carriers: {'Smart SIM 2.0': 24}},
  ...over,
});
