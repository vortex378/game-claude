/** Small DOM helpers. */
export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
};
export const show = (id: string, on: boolean): void => { $(id).hidden = !on; };
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const money = (n: number): string => '$' + n.toLocaleString('en-US');
export const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const IS_PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && innerWidth < 900);
