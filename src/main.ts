import './styles/app.css';
import { start } from './app/router.ts';
import { mountShell } from './app/shell.ts';

void start();
void mountShell();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}));
}
