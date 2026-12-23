import { mealsByDate, mealsRange } from '../db';
import { kcalChart, type KcalPoint } from '../charts';
import { goalsFor } from '../settings';
import { addDays, bindSeg, dateKey, esc, fmtDay, r0, segHtml, totals } from '../util';
import { macroBars, mealListHtml, ringHtml } from './today';

let current = dateKey();
let range = 7;

export async function renderHistory(root: HTMLElement): Promise<void> {
  const today = dateKey();
  if (current > today) current = today;
  const meals = await mealsByDate(current);
  const t = totals(meals.flatMap((m) => m.items));
  const g = goalsFor(current);

  const from = addDays(today, -(range - 1));
  const all = await mealsRange(from, today);
  const byDay = new Map<string, number>();
  for (const m of all) byDay.set(m.date, (byDay.get(m.date) ?? 0) + totals(m.items).kcal);
  const pts: KcalPoint[] = [];
  for (let i = 0; i < range; i++) {
    const d = addDays(from, i);
    pts.push({ date: d, kcal: byDay.get(d) ?? 0, goal: goalsFor(d).kcal });
  }
  const withData = pts.filter((p) => p.kcal > 0);
  const avg = withData.length ? withData.reduce((a, p) => a + p.kcal, 0) / withData.length : 0;

  root.innerHTML = `<div class="screen">
    <h1 class="title">Historial</h1>
    <div class="datenav">
      <button class="icon-btn" id="prev" aria-label="Día anterior">‹</button>
      <label class="datepick"><span>${esc(fmtDay(current))}</span><input type="date" id="pick" value="${current}" max="${today}"></label>
      <button class="icon-btn" id="next" aria-label="Día siguiente" ${current >= today ? 'disabled' : ''}>›</button>
    </div>
    <div class="card">${ringHtml(t.kcal, g.kcal)}<div class="macros">${macroBars(t, g)}</div></div>
    <h2>Comidas del día</h2>${mealListHtml(meals)}
    <h2>Últimos ${range} días</h2>
    ${segHtml('range', [{ id: '7', label: '7 días' }, { id: '30', label: '30 días' }], String(range))}
    <div class="card">${kcalChart(pts)}
      <p class="legend"><span class="dot" style="background:var(--kcal)"></span>kcal <span class="dot" style="background:var(--fat)"></span>sobre la meta <span class="dash"></span>meta</p>
      <p class="muted">${withData.length ? `Promedio de ${withData.length} día(s) con registro: <b>${r0(avg)}</b> kcal` : 'Sin registros en este periodo.'}</p>
    </div></div>`;

  const go = (d: string) => {
    current = d;
    void renderHistory(root);
  };
  root.querySelector('#prev')!.addEventListener('click', () => go(addDays(current, -1)));
  root.querySelector('#next')!.addEventListener('click', () => current < today && go(addDays(current, 1)));
  root.querySelector<HTMLInputElement>('#pick')!.addEventListener('change', (e) => {
    const v = (e.target as HTMLInputElement).value;
    if (v) go(v > today ? today : v);
  });
  bindSeg(root, 'range', (v) => {
    range = Number(v);
    void renderHistory(root);
  });
}
