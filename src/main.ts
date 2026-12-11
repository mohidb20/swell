import './styles/app.css';
import './styles/premotio.css';
import { start } from './app/router.ts';
import { mountShell } from './app/shell.ts';

void start();
void mountShell();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // An open tab never re-checks on its own, so it would keep showing an old deploy: look again whenever the
  // tab is shown, and reload once when a new worker takes over (not on the first install, which has no previous one).
  const had = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (had && !reloaded) {
      reloaded = true;
      location.reload();
    }
  });
  addEventListener('load', () =>
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((reg) => document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void reg.update().catch(() => {})))
      .catch(() => {}),
  );
}
