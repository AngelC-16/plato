import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ChatMsg, Fav, Meal, Weight } from './types';

interface PlatoDB extends DBSchema {
  meals: { key: string; value: Meal; indexes: { 'by-date': string } };
  weights: { key: string; value: Weight };
  favs: { key: string; value: Fav };
  mensajes: { key: string; value: ChatMsg; indexes: { 'by-date': string } };
}

let dbp: Promise<IDBPDatabase<PlatoDB>> | null = null;
function db() {
  dbp ??= openDB<PlatoDB>('plato', 2, {
    upgrade(d, oldVersion) {
      if (oldVersion < 1) {
        d.createObjectStore('meals', { keyPath: 'id' }).createIndex('by-date', 'date');
        d.createObjectStore('weights', { keyPath: 'date' });
        d.createObjectStore('favs', { keyPath: 'id' });
      }
      if (oldVersion < 2) {
        d.createObjectStore('mensajes', { keyPath: 'id' }).createIndex('by-date', 'date');
      }
    },
  });
  return dbp;
}

export async function putMeal(m: Meal) {
  await (await db()).put('meals', m);
}
export async function delMeal(id: string) {
  await (await db()).delete('meals', id);
}
export async function getMeal(id: string) {
  return (await db()).get('meals', id);
}
export async function mealsByDate(date: string): Promise<Meal[]> {
  const l = await (await db()).getAllFromIndex('meals', 'by-date', date);
  return l.sort((a, b) => a.ts - b.ts);
}
export async function mealsRange(from: string, to: string): Promise<Meal[]> {
  return (await db()).getAllFromIndex('meals', 'by-date', IDBKeyRange.bound(from, to));
}

export async function putWeight(w: Weight) {
  await (await db()).put('weights', w);
}
export async function delWeight(date: string) {
  await (await db()).delete('weights', date);
}
export async function allWeights(): Promise<Weight[]> {
  return (await (await db()).getAll('weights')).sort((a, b) => a.date.localeCompare(b.date));
}

export async function putFav(f: Fav) {
  await (await db()).put('favs', f);
}
export async function delFav(id: string) {
  await (await db()).delete('favs', id);
}
export async function allFavs(): Promise<Fav[]> {
  return (await db()).getAll('favs');
}

export async function putMsg(m: ChatMsg) {
  await (await db()).put('mensajes', m);
}
export async function msgsByDate(date: string): Promise<ChatMsg[]> {
  const l = await (await db()).getAllFromIndex('mensajes', 'by-date', date);
  return l.sort((a, b) => a.ts - b.ts);
}
/** Día más reciente con mensajes anterior a `date` (YYYY-MM-DD), o null. */
export async function prevMsgDate(date: string): Promise<string | null> {
  const idx = (await db()).transaction('mensajes').store.index('by-date');
  const cur = await idx.openKeyCursor(IDBKeyRange.upperBound(date, true), 'prev');
  return cur ? (cur.key as string) : null;
}

export interface Backup {
  app: 'plato';
  version: 1;
  exportedAt: string;
  meals: Meal[];
  weights: Weight[];
  favs: Fav[];
  mensajes?: ChatMsg[];
  settings: unknown;
  dayTypes: unknown;
}

export async function exportData(): Promise<Omit<Backup, 'settings' | 'dayTypes'>> {
  const d = await db();
  return {
    app: 'plato',
    version: 1,
    exportedAt: new Date().toISOString(),
    meals: await d.getAll('meals'),
    weights: await d.getAll('weights'),
    favs: await d.getAll('favs'),
    mensajes: await d.getAll('mensajes'),
  };
}

export async function importData(b: Backup): Promise<void> {
  if (!b || b.app !== 'plato' || !Array.isArray(b.meals) || !Array.isArray(b.weights)) {
    throw new Error('El archivo no es una copia de seguridad de Plato.');
  }
  const d = await db();
  const tx = d.transaction(['meals', 'weights', 'favs', 'mensajes'], 'readwrite');
  await Promise.all([tx.objectStore('meals').clear(), tx.objectStore('weights').clear(), tx.objectStore('favs').clear(), tx.objectStore('mensajes').clear()]);
  for (const m of b.meals) tx.objectStore('meals').put(m);
  for (const w of b.weights) tx.objectStore('weights').put(w);
  for (const f of b.favs ?? []) tx.objectStore('favs').put(f);
  for (const m of b.mensajes ?? []) tx.objectStore('mensajes').put(m);
  await tx.done;
}
