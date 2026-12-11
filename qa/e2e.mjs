// End-to-end flows through the real UI: palette, compare, keyboard chords, watchlist, filters, offline.
import { BASE, launch, wait } from './lib.mjs';

const base = BASE;
const b = await launch();
const p = await b.newPage();
const errs = [];
let fails = 0;
p.on('pageerror', (e) => errs.push(String(e)));
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.setViewport({ width: 1280, height: 900 });
const ok = (name, cond, extra = '') => {
  if (!cond) fails++;
  console.log(cond ? 'PASS' : 'FAIL', name, extra);
};
const path = () => new URL(p.url()).pathname + new URL(p.url()).search;

await p.goto(base, { waitUntil: 'networkidle0' }); await p.waitForSelector('#bento .tile');
// palette -> compare
await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control');
await p.waitForSelector('dialog.palette[open] input');
await p.keyboard.type('compare'); await wait(150); await p.keyboard.press('Enter'); await wait(900);
ok('palette navigates to compare', path().startsWith('/swell/compare/'), path());
// compare defaults + URL
await p.waitForSelector('#cmp'); await wait(600);
ok('default 3 picks in URL', /t=[^,]+,[^,]+,[^,&]+$/.test(path()), path());
const picks = () => p.$$eval('#picks li', l => l.length);
ok('3 chips', (await picks()) === 3);
// add a 4th via select, then limit
const opt = await p.$eval('#add option[value]:not([value=""])', o => o.value);
await p.select('#add', opt); await wait(700);
ok('4 chips after add', (await picks()) === 4);
ok('select disabled at limit', await p.$eval('#add', s => s.disabled));
ok('URL has 4 ids', path().split('=')[1].split(',').length === 4, path());
// remove one
await p.click('#picks li button'); await wait(500);
ok('3 chips after remove', (await picks()) === 3);
// aligned toggle sets own-peak
await p.click('[data-x=peak]'); await wait(500);
ok('aligned pressed', await p.$eval('[data-x=peak]', b => b.getAttribute('aria-pressed') === 'true'));
ok('own-peak pressed with aligned', await p.$eval('[data-y=own]', b => b.getAttribute('aria-pressed') === 'true'));
// keyboard readout
await p.focus('#cmp'); await p.keyboard.press('ArrowLeft'); await wait(200);
const readout = await p.$eval('#readout', e => e.textContent);
ok('keyboard readout', /peak|days/.test(readout), readout.slice(0, 80));
// permalink survives reload
const url = p.url(); await p.goto(url, { waitUntil: 'networkidle0' }); await p.waitForSelector('#picks li');
ok('permalink reload keeps picks', (await picks()) === 3 && path() === new URL(url).pathname + new URL(url).search);
// chord g d
await p.goto(base, { waitUntil: 'networkidle0' }); await p.waitForSelector('#bento .tile');
await p.keyboard.press('g'); await p.keyboard.press('d'); await wait(900);
ok('g d goes to digest', path() === '/swell/digest/', path());
ok('digest has sections', (await p.$$eval('.section h2', h => h.length)) >= 4);
// detail: similar + watch
await p.goto(base + 't/winter-solstice/', { waitUntil: 'networkidle0' }); await p.waitForSelector('canvas[data-ana]', { timeout: 15000 });
ok('4 similar cards', (await p.$$eval('canvas[data-ana]', c => c.length)) === 4);
ok('no unknown outcomes', !(await p.$eval('#sim', e => e.textContent)).includes('unfolding'));
await p.click('#watch'); ok('watch pressed', await p.$eval('#watch', b => b.getAttribute('aria-pressed') === 'true'));
await p.goto(base, { waitUntil: 'networkidle0' }); await p.waitForSelector('#bento .tile');
ok('watching option appears', (await p.$$eval('#cat option[value=watch]', c => c.length)) === 1);
await p.select('#cat', 'watch'); await wait(500);
ok('watch filter lists 1 trend', (await p.$eval('#count', e => e.textContent)) === '1');
await p.select('#cat', 'all'); await p.click('[data-pick=rising]'); await wait(300); const nRising = await p.$eval('#count', e => Number(e.textContent)); ok('stage tab filters the list', nRising > 0 && (await p.$eval('[data-pick=rising]', b => b.getAttribute('aria-pressed')==='true')));
ok('swell dims the other stages', (await p.$$eval('#swell .band.dim', e => e.length)) === 3);
// offline
await p.goto(base, { waitUntil: 'networkidle0' }); await p.evaluate(() => navigator.serviceWorker.ready); await wait(2500);
await p.setOfflineMode(true);
for (const r of ['compare/?t=christmas,spotify', 'digest/', 'ledger/']) {
  await p.goto(base + r, { waitUntil: 'load' }); await wait(2200);
  ok('offline ' + r, (await p.$eval('h1', h => h.textContent.length)) > 3);
}
console.log('console errors:', JSON.stringify(errs.slice(0, 5)));
await b.close();
process.exit(fails || errs.length ? 1 : 0);


