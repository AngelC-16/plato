// Prueba chatTurn() + applyActions() de la app con la API real, usando un almacén de comidas en memoria.
// Lee la clave de .env (variable *KEY*) y NUNCA la imprime.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tsImport } from 'tsx/esm/api';

const env = readFileSync(fileURLToPath(new URL('../.env', import.meta.url)), 'utf8');
let apiKey = '';
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]*KEY[A-Z0-9_]*)\s*=\s*(.*)\s*$/i);
  if (m) apiKey = m[2].replace(/^["']|["']$/g, '');
}
if (!apiKey) throw new Error('No se encontró una variable *KEY* en .env');

const { chatTurn, GeminiError } = await tsImport('../src/gemini.ts', import.meta.url);
const { applyActions, undoAction, validateItems } = await tsImport('../src/chat-logic.ts', import.meta.url);
const model = process.env.MODEL || 'gemini-flash-latest';
const goals = { kcal: 2750, p: 180, c: 330, f: 80 };

const meals = new Map();
const store = {
  get: async (id) => meals.get(id),
  put: async (m) => void meals.set(m.id, m),
  del: async (id) => void meals.delete(id),
};
const kcalOf = (m) => m.items.reduce((a, i) => a + i.kcal, 0);
const history = [];
let failed = 0;
const check = (ok, msg) => {
  console.log(`  [${ok ? 'OK' : 'FALLA'}] ${msg}`);
  if (!ok) failed++;
};

async function turn(texto) {
  const ctx = { now: new Date(), dayType: 'entreno', goals, meals: [...meals.values()], nombre: 'Angel', perfil: process.env.PERFIL || '' };
  let r;
  for (let intento = 1; ; intento++) {
    try {
      r = await chatTurn({ apiKey, model, ctx, history: [...history], current: { texto } });
      break;
    } catch (e) {
      const reintentable = e instanceof GeminiError && ['http', 'timeout', 'red'].includes(e.code);
      console.log(`  intento ${intento} falló: ${e instanceof GeminiError ? `[${e.code}] ${e.message}` : String(e.message).replaceAll(apiKey, '***')}`);
      if (!reintentable || intento >= 4) throw e;
      await new Promise((res) => setTimeout(res, 20_000));
    }
  }
  const applied = await applyActions(r.acciones, { store, now: Date.now(), desc: texto });
  history.push({ rol: 'user', texto }, { rol: 'ia', texto: r.respuesta });
  console.log(`\n> Usuario: ${texto}\n< IA: ${r.respuesta}`);
  console.log('  acciones crudas:', r.acciones.map((a) => `${a.tipo}${a.meal_id ? ' ' + a.meal_id : ''}`).join(', ') || '(ninguna)');
  console.log('  aplicadas:', applied.map((a) => `${a.kind}: ${a.resumen}${a.kcalAntes !== undefined ? ` (antes ${a.kcalAntes})` : ''}`).join(' | ') || '(ninguna)');
  return { r, applied };
}

try {
  // Pruebas offline de validación (sin red).
  check(validateItems([{ nombre: 'x', gramos: 1, kcal: -5, proteina_g: 0, carbos_g: 0, grasa_g: 0 }]) === null, 'validateItems rechaza kcal negativas');
  check(validateItems([{ nombre: 'x', gramos: 1, kcal: 'abc', proteina_g: 0, carbos_g: 0, grasa_g: 0 }]) === null, 'validateItems rechaza NaN');
  check(validateItems([{ nombre: 'x', gramos: Infinity, kcal: 1, proteina_g: 0, carbos_g: 0, grasa_g: 0 }]) === null, 'validateItems rechaza Infinity');
  const bad = await applyActions([{ tipo: 'actualizar', meal_id: 'no-existe', items: [] }, { tipo: 'borrar', meal_id: 'no-existe' }], { store, now: Date.now() });
  check(bad.every((a) => a.kind === 'error'), 'actualizar/borrar con meal_id inexistente -> error');

  console.log('\n=== 1. crear ===');
  const t1 = await turn('almorcé arroz con pollo y ensalada, plato grande');
  const crear = t1.r.acciones.filter((a) => a.tipo === 'crear');
  check(crear.length >= 1, 'devuelve acción crear');
  const created = t1.applied.find((a) => a.kind === 'crear');
  check(!!created && meals.has(created.mealId), 'la comida quedó en el almacén');
  const id = created?.mealId;
  const k1 = id ? kcalOf(meals.get(id)) : 0;

  console.log('\n=== 2. corregir ===');
  const t2 = await turn('era menos arroz, la mitad');
  const upd = t2.r.acciones.filter((a) => a.tipo === 'actualizar');
  check(upd.length === 1 && upd[0].meal_id === id, 'devuelve actualizar con el mismo meal_id');
  check(!t2.r.acciones.some((a) => a.tipo === 'crear'), 'no crea otra comida');
  const k2 = id && meals.get(id) ? kcalOf(meals.get(id)) : 0;
  check(k2 > 0 && k2 < k1, `menos kcal tras corregir (${Math.round(k1)} -> ${Math.round(k2)})`);
  check(meals.size === 1, 'sigue habiendo una sola comida');

  console.log('\n=== deshacer ===');
  const u = t2.applied.find((a) => a.kind === 'actualizar');
  check(!!u && (await undoAction(u, store)) && Math.round(kcalOf(meals.get(id))) === Math.round(k1), 'deshacer restaura las kcal previas');

  console.log('\n=== 3. pregunta ===');
  const t3 = await turn('¿cuánta proteína me falta?');
  check(t3.r.acciones.length === 0, 'sin acciones');
} catch (e) {
  console.log('FALLO:', e instanceof GeminiError ? `[${e.code}] ${e.message}` : String(e?.stack ?? e).replaceAll(apiKey, '***'));
  failed++;
}
console.log(failed ? `\n${failed} comprobación(es) fallaron` : '\nTodo OK');
process.exitCode = failed ? 1 : 0;
