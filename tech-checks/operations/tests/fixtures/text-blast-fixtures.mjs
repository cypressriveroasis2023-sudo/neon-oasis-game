// Text customers test answers: made-up sites, people and numbers (555 exchanges).
export const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const H = c => c.repeat(64);
export const TEMPLATES = [
  {key: 'holiday', label: 'Holiday', text: 'Cameras Onsite: our office is closed [DATES] for the holiday. Monitoring at {site} is not affected.'},
  {key: 'unit_down', label: 'Unit down', text: 'Cameras Onsite: a camera unit at {site} is offline. We are working on it and will update you.'},
  {key: 'tech_on_way', label: 'Tech on the way', text: 'Cameras Onsite: a technician is on the way to {site} today.'},
  {key: 'custom', label: 'My own words', text: ''}];
export const setup = (over = {}) => ({ok: true,
  dialpad: {ready: true, numbers: [{number: '+17135550100', label: '(713) 555-0100 (office)'}, {number: '+18325550101', label: '(832) 555-0101 (a person\u2019s line)'}]},
  sites: [{id: U(1), name: 'Sample Landing'}, {id: U(2), name: 'Sample Tower'}, {id: U(3), name: 'Test Yard'}, {id: U(4), name: 'Empty Lot'}],
  templates: TEMPLATES,
  optouts: [{hash: H('b'), last4: '0102', label: 'Ray Example \u00b7 Sample Landing', reason: 'Asked to be taken off', by: 'Synthetic Owner', at: '2026-12-20T16:00:00Z'}],
  recent: {today: 3, cap: 300, sends: [{id: U(90), at: '2026-12-22T15:00:00Z', by: 'Synthetic Owner', template: 'tech_on_way', sent: 3, failed: 0, unknown: 0, sites: 2}]},
  quiet: false, limits: {texts: 40}, test: {last4: '0199'}, ...over});
export const people = () => ({
  [U(1)]: [{name: 'Ana Synthetic', phone: '(713) 555-0101', last4: '0101', hash: H('a'), off: false}, {name: 'Ray Example', phone: '(713) 555-0102', last4: '0102', hash: H('b'), off: true},
    {name: 'Front Desk', phone: '', last4: '', hash: '', off: false}],
  [U(2)]: [{name: 'Ana Synthetic', phone: '(713) 555-0101', last4: '0101', hash: H('a'), off: false}, {name: 'Dee Sample', phone: '(832) 555-0104', last4: '0104', hash: H('d'), off: false}],
  [U(4)]: []});
