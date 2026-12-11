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
    const who = await p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth - (innerWidth - document.documentElement.clientWidth) + 0.5).slice(0, 4).map((e) => `${e.tagName}.${e.className} right=${Math.round(e.getBoundingClientRect().right)} "${(e.textContent || '').trim().slice(0, 40)}"`));
    console.log('OVERFLOW', w, r || '/', `${o}px`, JSON.stringify(who));
  }
  await p.close();
}
console.log(bad ? `${bad} overflowing pages` : 'no overflow');
await b.close();
process.exit(bad ? 1 : 0);
