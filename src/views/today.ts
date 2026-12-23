import { mealsByDate } from '../db';
import { getDayType, goalsFor, setDayType } from '../settings';
import { allWeights } from '../db';
import { resetDraft } from './meal';
import { TIPOS, type DayType, type Meal } from '../types';
import { bindSeg, dateKey, esc, fmtDay, fmtTime, mealName, r0, segHtml, totals } from '../util';

export function ringHtml(kcal: number, goal: number): string {
  const R = 54;
  const C = 2 * Math.PI * R;
  const pct = goal > 0 ? Math.min(1, kcal / goal) : 0;
  const over = kcal > goal;
  const left = goal - kcal;
  return `<div class="ring"><svg viewBox="0 0 130 130">
    <circle cx="65" cy="65" r="${R}" fill="none" stroke="var(--surface2)" stroke-width="12"/>
    <circle cx="65" cy="65" r="${R}" fill="none" stroke="${over ? 'var(--fat)' : 'var(--kcal)'}" stroke-width="12" stroke-linecap="round"
      stroke-dasharray="${(C * pct).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 65 65)"/></svg>
    <div class="ring-text"><b>${r0(kcal)}</b><span>de ${r0(goal)} kcal</span><em class="${over ? 'warn' : ''}">${
      over ? `+${r0(-left)} sobre` : `${r0(left)} restantes`
    }</em></div></div>`;
}

export function macroBars(t: { p: number; c: number; f: number }, g: { p: number; c: number; f: number }): string {
  const row = (label: string, v: number, goal: number, cls: string) => `
    <div class="macro"><div class="macro-top"><span>${label}</span><span><b>${r0(v)}</b> / ${r0(goal)} g</span></div>
    <div class="bar"><i class="${cls}" style="width:${goal > 0 ? Math.min(100, (v / goal) * 100) : 0}%"></i></div></div>`;
  return row('Proteína', t.p, g.p, 'protein') + row('Carbohidratos', t.c, g.c, 'carbs') + row('Grasa', t.f, g.f, 'fat');
}

export function mealListHtml(meals: Meal[]): string {
  if (!meals.length) return '<p class="empty">Aún no hay comidas. Toca la cámara para registrar la primera.</p>';
  return `<ul class="meals">${meals
    .map((m) => {
      const t = totals(m.items);
      const tipo = TIPOS.find((x) => x.id === m.tipo)?.label ?? m.tipo;
      return `<li><a class="meal" href="#editar/${m.id}">
        ${m.thumb ? `<img src="${m.thumb}" alt="">` : '<span class="noimg">🍽</span>'}
        <span class="meal-main"><small>${tipo} · ${fmtTime(m.ts)}${m.fav ? ' · ★' : ''}</small><strong>${esc(mealName(m.items))}</strong>
        <small>P ${r0(t.p)} · C ${r0(t.c)} · G ${r0(t.f)}</small></span>
        <span class="meal-kcal"><b>${r0(t.kcal)}</b><small>kcal</small></span></a></li>`;
    })
    .join('')}</ul>`;
}

export async function renderToday(root: HTMLElement): Promise<void> {
  const date = dateKey();
  const meals = await mealsByDate(date);
  const t = totals(meals.flatMap((m) => m.items));
  const g = goalsFor(date);
  const ws = await allWeights();
  const lastW = ws[ws.length - 1];
  root.innerHTML = `<div class="screen">
    <h1 class="title">${esc(fmtDay(date))}</h1>
    ${segHtml('daytype', [{ id: 'entreno', label: 'Hoy entreno' }, { id: 'descanso', label: 'Hoy descanso' }], getDayType(date))}
    <div class="card">${ringHtml(t.kcal, g.kcal)}<div class="macros">${macroBars(t, g)}</div></div>
    <a class="meal" href="#peso"><span class="noimg">⚖</span><span class="meal-main"><strong>Peso</strong><small>${lastW ? `Último: ${lastW.kg} kg` : 'Aún sin registros'}</small></span><span class="meal-kcal"><small>Ver ›</small></span></a>
    <h2>Comidas</h2>${mealListHtml(meals)}
    <a class="btn ghost" href="#nueva" id="manual-link">Añadir a mano</a></div>`;
  root.querySelector('#manual-link')!.addEventListener('click', () => resetDraft());
  bindSeg(root, 'daytype', (v) => {
    setDayType(date, v as DayType);
    void renderToday(root);
  });
}
