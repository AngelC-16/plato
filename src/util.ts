import type { Item, Tipo } from './types';

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;',
  );
}

export function dateKey(d: Date = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function parseKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(key: string, n: number): string {
  const d = parseKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

export function fmtDay(key: string): string {
  const today = dateKey();
  if (key === today) return 'Hoy';
  if (key === addDays(today, -1)) return 'Ayer';
  return parseKey(key).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'short' });
}

export function fmtShort(key: string): string {
  return parseKey(key).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });
}

export function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
}

export const r0 = (n: number) => Math.round(n);
export const r1 = (n: number) => Math.round(n * 10) / 10;

export function num(v: string): number {
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function totals(items: Item[]) {
  return items.reduce(
    (a, i) => ({
      kcal: a.kcal + i.kcal,
      p: a.p + i.proteina_g,
      c: a.c + i.carbos_g,
      f: a.f + i.grasa_g,
    }),
    { kcal: 0, p: 0, c: 0, f: 0 },
  );
}

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function defaultTipo(): Tipo {
  const h = new Date().getHours();
  if (h < 10) return 'desayuno';
  if (h < 16) return 'almuerzo';
  if (h < 21) return 'cena';
  return 'snack';
}

export function mealName(items: Item[]): string {
  const s = items.map((i) => i.nombre).join(', ');
  return s.length > 70 ? s.slice(0, 67) + '…' : s || 'Comida';
}

let toastTimer = 0;
export function toast(msg: string): void {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), 2600);
}

export function segHtml(name: string, opts: { id: string; label: string }[], value: string): string {
  return `<div class="seg" data-seg="${name}">${opts
    .map((o) => `<button type="button" data-v="${o.id}" class="${o.id === value ? 'on' : ''}">${esc(o.label)}</button>`)
    .join('')}</div>`;
}

export function bindSeg(root: HTMLElement, name: string, onChange: (v: string) => void): void {
  const seg = root.querySelector<HTMLElement>(`[data-seg="${name}"]`);
  seg?.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-v]');
    if (!b) return;
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    onChange(b.dataset.v!);
  });
}
