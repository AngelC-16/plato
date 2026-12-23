// Lógica pura del chat (sin DOM ni IndexedDB): validar y aplicar las acciones que devuelve la IA.
import { TIPOS, type AppliedAction, type ChatAction, type Item, type Meal, type Tipo } from './types';
import { defaultTipo, mealName, r0, r1, totals, uid } from './util';

/** Almacén mínimo que necesita aplicar acciones (db.ts lo cumple; en pruebas se usa uno en memoria). */
export interface MealStore {
  get(id: string): Promise<Meal | undefined>;
  put(m: Meal): Promise<void>;
  del(id: string): Promise<void>;
}

export interface ApplyEnv {
  store: MealStore;
  now: number;
  /** Miniatura de la foto adjunta al mensaje actual, si la hay. */
  thumb?: string;
  /** Texto del usuario, se guarda como descripción de la comida creada. */
  desc?: string;
  newId?: () => string;
}

/** 1240 -> "1.240" (es-CO no agrupa los miles de 4 cifras). */
export function fmtN(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

const TIPO_IDS = TIPOS.map((t) => t.id as string);
export const isTipo = (v: unknown): v is Tipo => typeof v === 'string' && TIPO_IDS.includes(v);
const tipoLabel = (t: Tipo) => TIPOS.find((x) => x.id === t)?.label ?? t;

function numStrict(v: unknown): number | null {
  const x = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v.replace(',', '.')) : NaN;
  return Number.isFinite(x) && x >= 0 ? x : null;
}

/** Valida los alimentos de una acción. Devuelve null si algo no es válido (número negativo/no finito, sin nombre...). */
export function validateItems(raw: unknown): Item[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const out: Item[] = [];
  for (const i of raw as Record<string, unknown>[]) {
    if (!i || typeof i.nombre !== 'string' || !i.nombre.trim()) return null;
    const g = numStrict(i.gramos);
    const k = numStrict(i.kcal);
    const p = numStrict(i.proteina_g);
    const c = numStrict(i.carbos_g);
    const f = numStrict(i.grasa_g);
    if (g === null || k === null || p === null || c === null || f === null) return null;
    out.push({ nombre: i.nombre.trim(), gramos: r1(g), kcal: r0(k), proteina_g: r1(p), carbos_g: r1(c), grasa_g: r1(f) });
  }
  return out;
}

export function validDateKey(v: unknown, today: string): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d && v <= today;
}

function dateOfTs(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function summary(tipo: Tipo, items: Item[]): string {
  const t = totals(items);
  return `${tipoLabel(tipo)} · ${fmtN(t.kcal)} kcal (P ${r0(t.p)} · C ${r0(t.c)} · G ${r0(t.f)})`;
}

const fail = (msg: string): AppliedAction => ({ kind: 'error', resumen: msg });

/** Aplica las acciones en orden. Una acción que falla no detiene las demás: queda como tarjeta de error. */
export async function applyActions(acts: ChatAction[], env: ApplyEnv): Promise<AppliedAction[]> {
  const out: AppliedAction[] = [];
  const today = dateOfTs(env.now);
  const newId = env.newId ?? uid;
  for (const a of acts) {
    try {
      if (a.tipo === 'crear') {
        const items = validateItems(a.items);
        if (!items) {
          out.push(fail('No pude registrar la comida: los alimentos o sus números no eran válidos.'));
          continue;
        }
        const date = validDateKey(a.fecha, today) ? a.fecha : today;
        const ts = date === today ? env.now : new Date(`${date}T12:00:00`).getTime();
        const tipo = isTipo(a.tipo_comida) ? a.tipo_comida : defaultTipo();
        const meal: Meal = { id: newId(), ts, date, tipo, items, thumb: env.thumb, desc: env.desc?.trim() || undefined };
        await env.store.put(meal);
        out.push({ kind: 'crear', mealId: meal.id, resumen: summary(tipo, items) });
      } else if (a.tipo === 'actualizar') {
        const prev = typeof a.meal_id === 'string' ? await env.store.get(a.meal_id) : undefined;
        if (!prev) {
          out.push(fail('No encontré la comida que había que corregir.'));
          continue;
        }
        const items = validateItems(a.items);
        if (!items) {
          out.push(fail('No pude actualizar la comida: los alimentos o sus números no eran válidos.'));
          continue;
        }
        const tipo = isTipo(a.tipo_comida) ? a.tipo_comida : prev.tipo;
        const date = validDateKey(a.fecha, today) ? a.fecha : prev.date;
        const ts = date === prev.date ? prev.ts : new Date(`${date}T12:00:00`).getTime();
        const next: Meal = { ...prev, items, tipo, date, ts, thumb: prev.thumb ?? env.thumb };
        await env.store.put(next);
        out.push({
          kind: 'actualizar',
          mealId: prev.id,
          resumen: summary(tipo, items),
          kcalAntes: r0(totals(prev.items).kcal),
          prev,
        });
      } else if (a.tipo === 'borrar') {
        const prev = typeof a.meal_id === 'string' ? await env.store.get(a.meal_id) : undefined;
        if (!prev) {
          out.push(fail('No encontré la comida que había que borrar.'));
          continue;
        }
        await env.store.del(prev.id);
        out.push({ kind: 'borrar', mealId: prev.id, resumen: `${mealName(prev.items)} · ${fmtN(totals(prev.items).kcal)} kcal`, prev });
      } else {
        out.push(fail('La IA pidió una acción desconocida.'));
      }
    } catch (e) {
      out.push(fail(`No se pudo aplicar una acción: ${(e as Error).message || 'error de almacenamiento'}`));
    }
  }
  return out;
}

/** Revierte una acción aplicada. Devuelve false si no hay nada que revertir. */
export async function undoAction(a: AppliedAction, store: MealStore): Promise<boolean> {
  if (a.undone || a.kind === 'error' || !a.mealId) return false;
  if (a.kind === 'crear') await store.del(a.mealId);
  else if (a.prev) await store.put(a.prev);
  else return false;
  return true;
}

export function remaining(goals: { kcal: number; p: number }, t: { kcal: number; p: number }) {
  return { kcal: goals.kcal - t.kcal, p: goals.p - t.p };
}

export function remainingText(r: { kcal: number; p: number }): string {
  const k = r.kcal >= 0 ? `Te quedan ${fmtN(r.kcal)} kcal` : `Te pasaste ${fmtN(-r.kcal)} kcal`;
  const p = r.p >= 0 ? `P ${fmtN(r.p)} g` : `P +${fmtN(-r.p)} g de más`;
  return `${k} · ${p}`;
}
