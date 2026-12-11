// No page may scroll sideways at 1280, 390 or 320 px wide.
import { BASE, launch, ROUTES, wait } from './lib.mjs';

const b = await launch();
let bad = 0;
for (const w of [1280, 390, 320]) for (const r of ROUTES) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: 800 });
  await p.goto(BASE + r, { waitUntil: 'networkidle0' });
  await wait(800);
  const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (o > 0) {
    bad++;
    console.log('OVERFLOW', w, r || '/', `${o}px`);
  }
  await p.close();
}
console.log(bad ? `${bad} overflowing pages` : 'no overflow');
await b.close();
process.exit(bad ? 1 : 0);
