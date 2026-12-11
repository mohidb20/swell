// WCAG 2.x A/AA and best-practice violations on every route, in both themes and at desktop and phone width.
import { readFileSync } from 'node:fs';
import { BASE, launch, ROUTES, wait } from './lib.mjs';

const axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const b = await launch();
let total = 0;
for (const route of ROUTES) for (const scheme of ['dark', 'light']) for (const w of [1280, 390]) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: 900 });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  await p.goto(BASE + route, { waitUntil: 'networkidle0' });
  await wait(1800);
  await p.evaluate(axe);
  const r = await p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] })).violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0].target.join(' ').slice(0, 80), msg: v.nodes[0].failureSummary?.split('\n')[1]?.slice(0, 110) })));
  if (r.length) {
    total += r.length;
    console.log(route || '/', scheme, w, JSON.stringify(r));
  }
  await p.close();
}
console.log('violation groups:', total);
await b.close();
process.exit(total ? 1 : 0);
