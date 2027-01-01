// James 1 Jan 2027 (screen recording, phone photos): a swipe moved the Tech Check page behind COS instead of COS, and
// navy showed behind the pages. While the Owner's COS app is up the outer page cannot move and all of it is black.
import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8');
const css = ['styles.css', 'operations-host.css', 'company-host-theme.css'].map(read).join('\n');
const page1 = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style>
<body class="cos-operations-host"><div id="sessionLoading" class="visionLaunch"><div class="visionLaunchOrb"><img class="visionLaunchLogo" alt=""></div><div class="visionLaunchWord cosLaunchWord">COS</div><span class="visionLaunchStatus">Signing in</span></div>
<div id="appView" class="wrap"><div id="view-owner"><div id="cosOperationsMount"><iframe id="cosOperationsFrame" title="COS Operations" srcdoc="<body style='margin:0;background:#000'><div style='height:4000px'>COS</div></body>"></iframe></div></div></div>
<div style="height:1200px">older page content that used to make this page taller than the screen</div></body>`;
test('the page behind COS is black and cannot move; COS itself scrolls', async ({page}) => {
  await page.setContent(page1);
  const seen = await page.evaluate(() => { const c = e => getComputedStyle(e); const f = document.getElementById('cosOperationsFrame'); window.scrollTo(0, 300);
    return {html: c(document.documentElement).backgroundColor, body: c(document.body).backgroundColor, frame: c(f).backgroundColor, owner: c(document.getElementById('view-owner')).backgroundColor,
      over: c(document.documentElement).overflowY, place: c(document.body).position, bounce: c(document.documentElement).overscrollBehaviorY, y: window.scrollY,
      launch: c(document.getElementById('sessionLoading')).backgroundColor, word: c(document.querySelector('.cosLaunchWord')).display, frameH: Math.round(f.getBoundingClientRect().height), vh: innerHeight}; });
  for (const key of ['html', 'body', 'frame', 'owner', 'launch']) expect(seen[key], key).toBe('rgb(0, 0, 0)');
  expect(seen.over).toBe('hidden'); expect(seen.place).toBe('fixed'); expect(seen.bounce).toBe('none'); expect(seen.y).toBe(0); expect(seen.word).toBe('none');
  expect(seen.frameH).toBe(seen.vh);
  await page.locator('#sessionLoading').evaluate(e => e.remove());
  const frame = page.frames()[1]; const box = page.viewportSize();
  await page.mouse.move(box.width / 2, box.height / 2); await page.mouse.wheel(0, 600);
  await expect.poll(() => frame.evaluate(() => window.scrollY)).toBe(600);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('an IT sign-in: the Tech Check page cannot scroll behind its full-screen COS', async ({page}) => {
  await page.setContent(`<!doctype html><html class="tech-scroll-enabled"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style>
<body class="tech-scroll-enabled cos-it-board-full"><div id="appView" class="wrap"><div id="view-it"><div id="cosITDailyHost"><section class="cos-it-board-loading" style="position:fixed;inset:0"><iframe id="cosITDailyFrame" srcdoc="<body style='margin:0'><div style='height:3000px'>COS</div></body>"></iframe></section></div><div style="height:2400px">tiles</div></div></div></body></html>`);
  const seen = await page.evaluate(() => { const c = e => getComputedStyle(e); window.scrollTo(0, 400);
    return {html: c(document.documentElement).backgroundColor, over: c(document.documentElement).overflowY, place: c(document.body).position, y: window.scrollY, frame: c(document.getElementById('cosITDailyFrame')).backgroundColor}; });
  expect(seen).toEqual({html: 'rgb(0, 0, 0)', over: 'hidden', place: 'fixed', y: 0, frame: 'rgb(0, 0, 0)'});
});
