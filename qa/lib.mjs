// Shared by the QA scripts. They test a running build: `npm run build && npm run preview`, then `npm run qa`.
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

export const BASE = process.env.BASE ?? 'http://localhost:4173/swell/';
const CANDIDATES = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
export const launch = () => {
  const executablePath = CANDIDATES.find((p) => p && existsSync(p));
  if (!executablePath) throw new Error('No Chrome found. Set CHROME to its path.');
  return puppeteer.launch({ executablePath, headless: 'new', args: ['--no-sandbox'] });
};
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Every page worth checking, including a trend page and a category page. */
export const ROUTES = ['', 'explore/', 'markets/', 'compare/', 'compare/?t=christmas,spotify,inflation,gold', 'digest/', 'ledger/', 'map/', 'calendar/', 'brief/', 'about/', 'c/tech/', 't/winter-solstice/'];
