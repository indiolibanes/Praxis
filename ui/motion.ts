// Entrance motion for Praxis. CSS animates whatever sits under .praxis-enter; this file only
// opens and closes that window (so typing in a search never replays it) and counts the figures up.
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const timers = new WeakMap<Element, number>();

export function enter(container: Element) {
  if (still()) return;
  clearTimeout(timers.get(container));
  container.classList.add('praxis-enter');
}
export function settle(container: Element) {
  if (!container.classList.contains('praxis-enter')) return;
  clearTimeout(timers.get(container));
  timers.set(container, setTimeout(() => container.classList.remove('praxis-enter'), 1600));
}
export function countUp(container: Element) {
  if (still() || document.hidden) return;
  for (const figure of container.querySelectorAll('.praxis-balance__value, .praxis-metric dd')) {
    if (!/^[1-9]\d*$/.test(figure.textContent)) continue;
    const total = Number(figure.textContent);
    const start = performance.now();
    figure.textContent = '0';
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / 900));
      figure.textContent = String(Math.round(total * (1 - (1 - progress) ** 3)));
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    // A throttled tab must never be left showing a partial figure.
    setTimeout(() => { figure.textContent = String(total); }, 1100);
  }
}
