let timer = 0;

/** A short confirmation at the bottom of the screen. The element lives in index.html as a polite live region. */
export function toast(message: string): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(timer);
  timer = window.setTimeout(() => el.classList.remove('show'), 2400);
}
