import { pickedSite, siteList } from './picked.ts';
function assertEquals(a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw Error('Expected ' + JSON.stringify(b) + ' but saw ' + JSON.stringify(a));
}

Deno.test('A picked site and unit come from the owner form lines; the newest note wins.', () => {
  const email = 'Site: Inteplast\nCOS site: Rosenberger Construction · 7255 Neuhaus St\nCOS unit: SOLARSPOTTER 007\nLook for: grader';
  assertEquals(pickedSite([email]), { site: 'Rosenberger Construction · 7255 Neuhaus St', unit: 'SOLARSPOTTER 007' });
  assertEquals(pickedSite([email, 'COS site: Other Co · 1 Main St']), { site: 'Other Co · 1 Main St', unit: '' });
  assertEquals(pickedSite(['Site: Inteplast Warehouse']), null);
  assertEquals(pickedSite(['  cos site:  A Co · 9 Elm Rd  ']), { site: 'A Co · 9 Elm Rd', unit: '' });
});

Deno.test('The site list has one entry per location with its units.', () => {
  const rows = [
    { unit: 'SS 2', customer: 'B Co', address: '2 Oak St' },
    { unit: 'SS 1', customer: 'B Co', address: '2 Oak St' },
    { unit: 'SS 1', customer: 'B Co', address: '2 Oak St' },
    { unit: 'R 9', customer: 'A Co', address: '1 Elm Rd' },
    { unit: '', customer: 'C', address: 'x' },
  ];
  assertEquals(siteList(rows), [
    { site: 'A Co · 1 Elm Rd', units: ['R 9'] },
    { site: 'B Co · 2 Oak St', units: ['SS 1', 'SS 2'] },
  ]);
});
