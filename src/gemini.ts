import type { Analysis, ChatAction, Confianza, DayType, Goals, Item, Meal, Tipo } from './types';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

export class GeminiError extends Error {
  constructor(
    msg: string,
    public code: 'sin-clave' | 'cuota' | 'red' | 'json' | 'cancelado' | 'http' | 'timeout',
    /** true si conviene reintentar con otro modelo (saturación, cuota, timeout). */
    public retry = false,
  ) {
    super(msg);
  }
}

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          nombre: { type: 'STRING' },
          gramos: { type: 'NUMBER' },
          kcal: { type: 'NUMBER' },
          proteina_g: { type: 'NUMBER' },
          carbos_g: { type: 'NUMBER' },
          grasa_g: { type: 'NUMBER' },
        },
        required: ['nombre', 'gramos', 'kcal', 'proteina_g', 'carbos_g', 'grasa_g'],
        propertyOrdering: ['nombre', 'gramos', 'kcal', 'proteina_g', 'carbos_g', 'grasa_g'],
      },
    },
    confianza: { type: 'STRING', enum: ['alta', 'media', 'baja'] },
    nota: { type: 'STRING' },
  },
  required: ['items', 'confianza', 'nota'],
  propertyOrdering: ['items', 'confianza', 'nota'],
};

export function buildPrompt(desc: string, tipo: Tipo, hasImage: boolean): string {
  return [
    'Eres un nutricionista experto en estimar porciones y calorías de comidas.',
    hasImage
      ? 'Analiza la foto del plato y estima el peso en gramos de cada alimento visible, usando el tamaño del plato, los cubiertos y otras referencias.'
      : 'No hay foto: estima solo a partir de la descripción.',
    desc.trim()
      ? `El usuario describe la comida así: "${desc.trim()}". Si la descripción da cantidades (gramos, unidades, tazas, tamaño del plato), priorízalas sobre lo que estimes de la foto.`
      : 'El usuario no añadió descripción.',
    `Tipo de comida: ${tipo}.`,
    'Usa valores nutricionales de alimentos cocinados típicos de Colombia y Latinoamérica cuando aplique (arroz blanco cocido, frijoles, plátano maduro, arepa, patacones, carne en bistec, pollo guisado, etc.).',
    'Devuelve un item por cada alimento o componente separado, con gramos totales de esa porción y kcal, proteína, carbohidratos y grasa (en gramos) de esa porción completa, no por 100 g.',
    'Los nombres de los alimentos van en español. En "confianza" indica alta, media o baja según qué tan claro es el plato. En "nota" explica en una frase corta los supuestos principales (p. ej. aceite de cocción, tamaño de porción).',
  ].join('\n');
}

export interface AnalyzeParams {
  apiKey: string;
  model: string;
  imageBase64?: string;
  desc: string;
  tipo: Tipo;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** Modelos de respaldo si el elegido está saturado (probados con la clave el 2026-12-23: los lite ~1 s). */
const FALLBACK_MODELS = ['gemini-flash-lite-latest', 'gemini-3.5-flash'];

/** Prueba el modelo elegido y, si está saturado/sin cuota/lento, los de respaldo. */
async function postWithFallback(apiKey: string, model: string, body: unknown, timeoutMs: number, outer?: AbortSignal): Promise<any> {
  const models = [model.trim(), ...FALLBACK_MODELS.filter((m) => m !== model.trim())];
  let last: unknown;
  for (let i = 0; i < models.length; i++) {
    try {
      return await post(apiKey, models[i], body, i === 0 ? Math.min(timeoutMs, 20_000) : Math.min(timeoutMs, 40_000), outer);
    } catch (e) {
      last = e;
      if (!(e instanceof GeminiError) || !e.retry || outer?.aborted) throw e;
    }
  }
  throw last;
}

async function post(apiKey: string, model: string, body: unknown, timeoutMs: number, outer?: AbortSignal): Promise<any> {
  if (!apiKey.trim()) {
    throw new GeminiError('Falta la clave de Gemini. Pégala en Ajustes.', 'sin-clave');
  }
  const ac = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, timeoutMs);
  const onOuter = () => ac.abort();
  outer?.addEventListener('abort', onOuter);
  try {
    let res: Response;
    try {
      res = await fetch(`${BASE}${encodeURIComponent(model.trim())}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
        body: JSON.stringify(body),
        signal: ac.signal,
      });
    } catch (e) {
      if (timedOut) throw new GeminiError(`Gemini tardó más de ${Math.round(timeoutMs / 1000)} segundos en responder. Inténtalo de nuevo.`, 'timeout', true);
      if (outer?.aborted) throw new GeminiError('Análisis cancelado.', 'cancelado');
      throw new GeminiError('No hay conexión con Gemini. Revisa tu internet e inténtalo de nuevo.', 'red');
    }
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.json())?.error?.message ?? '';
      } catch {
        /* sin cuerpo */
      }
      if (res.status === 429) {
        throw new GeminiError('Llegaste al límite de uso de Gemini (cuota). Espera un momento o revisa tu plan.', 'cuota', true);
      }
      if (res.status === 400 && /api key/i.test(detail)) {
        throw new GeminiError('La clave de Gemini no es válida. Revísala en Ajustes.', 'http');
      }
      if (res.status === 401 || res.status === 403) {
        throw new GeminiError('La clave de Gemini no tiene permiso o fue rechazada. Revísala en Ajustes.', 'http');
      }
      if (res.status === 404) {
        throw new GeminiError(`El modelo "${model}" no existe o no está disponible. Cámbialo en Ajustes.`, 'http');
      }
      if (res.status >= 500) {
        throw new GeminiError('Gemini está saturado o con problemas ahora mismo. Inténtalo en un minuto.', 'http', true);
      }
      throw new GeminiError(`Gemini respondió con error ${res.status}${detail ? ': ' + detail.slice(0, 160) : ''}.`, 'http');
    }
    try {
      return await res.json();
    } catch {
      if (timedOut) throw new GeminiError(`Gemini tardó más de ${Math.round(timeoutMs / 1000)} segundos en responder. Inténtalo de nuevo.`, 'timeout');
      throw new GeminiError('La respuesta de Gemini llegó incompleta. Inténtalo de nuevo.', 'red');
    }
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuter);
  }
}

const n = (v: unknown) => {
  const x = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(x) && x >= 0 ? Math.round(x * 10) / 10 : 0;
};

export function parseAnalysis(data: any): Analysis {
  const cand = data?.candidates?.[0];
  if (!cand) {
    const why = data?.promptFeedback?.blockReason;
    throw new GeminiError(
      why ? `Gemini bloqueó la solicitud (${why}). Prueba con otra foto.` : 'Gemini no devolvió ninguna respuesta.',
      'json',
    );
  }
  const text: string = (cand.content?.parts ?? []).map((p: any) => p.text ?? '').join('').trim();
  let obj: any;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new GeminiError('Gemini devolvió una respuesta que no se pudo leer (JSON inválido). Inténtalo de nuevo.', 'json');
  }
  if (!obj || !Array.isArray(obj.items)) {
    throw new GeminiError('Gemini devolvió un formato inesperado. Inténtalo de nuevo.', 'json');
  }
  const items: Item[] = obj.items
    .filter((i: any) => i && typeof i.nombre === 'string' && i.nombre.trim())
    .map((i: any) => ({
      nombre: i.nombre.trim(),
      gramos: n(i.gramos),
      kcal: n(i.kcal),
      proteina_g: n(i.proteina_g),
      carbos_g: n(i.carbos_g),
      grasa_g: n(i.grasa_g),
    }));
  if (!items.length) {
    throw new GeminiError('No se detectaron alimentos. Prueba con otra foto o añade una descripción.', 'json');
  }
  const confianza: Confianza = ['alta', 'media', 'baja'].includes(obj.confianza) ? obj.confianza : 'media';
  return { items, confianza, nota: typeof obj.nota === 'string' ? obj.nota : '' };
}

export async function analyzeMeal(p: AnalyzeParams): Promise<Analysis> {
  const parts: unknown[] = [{ text: buildPrompt(p.desc, p.tipo, !!p.imageBase64) }];
  if (p.imageBase64) parts.push({ inline_data: { mime_type: 'image/jpeg', data: p.imageBase64 } });
  const data = await postWithFallback(
    p.apiKey,
    p.model,
    {
      contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0.2 },
    },
    p.timeoutMs ?? 90_000,
    p.signal,
  );
  return parseAnalysis(data);
}

/** Llamada mínima para comprobar que la clave y el modelo funcionan. */
export async function testKey(apiKey: string, model: string): Promise<void> {
  await post(apiKey, model, { contents: [{ role: 'user', parts: [{ text: 'Responde solo: ok' }] }] }, 60_000);
}

/* ---------- Chat ---------- */

const ITEM_SCHEMA = SCHEMA.properties.items.items;

const CHAT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    respuesta: { type: 'STRING' },
    acciones: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          tipo: { type: 'STRING', enum: ['crear', 'actualizar', 'borrar'] },
          meal_id: { type: 'STRING' },
          tipo_comida: { type: 'STRING', enum: ['desayuno', 'almuerzo', 'cena', 'snack'] },
          fecha: { type: 'STRING' },
          items: { type: 'ARRAY', items: ITEM_SCHEMA },
        },
        required: ['tipo'],
        propertyOrdering: ['tipo', 'meal_id', 'tipo_comida', 'fecha', 'items'],
      },
    },
  },
  required: ['respuesta', 'acciones'],
  propertyOrdering: ['respuesta', 'acciones'],
};

export interface ChatContext {
  now: Date;
  dayType: DayType;
  goals: Goals;
  /** Comidas de hoy, con su id, para que la IA pueda corregirlas. */
  meals: Meal[];
  /** Nombre y perfil que el usuario escribe en Ajustes. */
  nombre?: string;
  perfil?: string;
}

export interface ChatHistoryMsg {
  rol: 'user' | 'ia';
  texto: string;
  /** Miniatura (data URL) de la foto de ese mensaje, si la tenía. */
  thumb?: string;
}

export interface ChatCurrent {
  texto: string;
  imageBase64?: string;
}

const rr = (n: number) => Math.round(n);

export function buildChatSystem(c: ChatContext): string {
  const tot = c.meals.flatMap((m) => m.items).reduce(
    (a, i) => ({ kcal: a.kcal + i.kcal, p: a.p + i.proteina_g, c: a.c + i.carbos_g, f: a.f + i.grasa_g }),
    { kcal: 0, p: 0, c: 0, f: 0 },
  );
  const hhmm = (ts: number) => new Date(ts).toTimeString().slice(0, 5);
  const meals = c.meals.length
    ? c.meals
        .map((m) => {
          const items = m.items
            .map((i) => `${i.nombre} ${rr(i.gramos)} g, ${rr(i.kcal)} kcal, P${rr(i.proteina_g)}/C${rr(i.carbos_g)}/G${rr(i.grasa_g)}`)
            .join('; ');
          const t = m.items.reduce((a, i) => a + i.kcal, 0);
          return `- id=${m.id} | ${m.tipo} | ${hhmm(m.ts)} | total ${rr(t)} kcal | ${items}`;
        })
        .join('\n')
    : '(todavía no hay comidas registradas hoy)';
  const fecha = c.now.toLocaleDateString('es-CO', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const iso = `${c.now.getFullYear()}-${String(c.now.getMonth() + 1).padStart(2, '0')}-${String(c.now.getDate()).padStart(2, '0')}`;
  return [
    `Eres el nutricionista personal de ${c.nombre?.trim() || 'el usuario'}${c.perfil?.trim() ? ` (${c.perfil.trim()})` : ''}. Hablas con él por chat.`,
    'Estimas porciones y calorías a partir de fotos o descripciones, usando alimentos cocinados típicos de Colombia y Latinoamérica (arroz blanco cocido, frijoles, plátano maduro, arepa, patacones, carne en bistec, pollo guisado, huevos, etc.).',
    'Estilo: español, cercano, respuestas cortas (2-4 frases). Da siempre el total estimado en kcal y un desglose breve por alimento. No des sermones.',
    'REGISTRO AUTOMÁTICO: cuando el usuario cuente o muestre lo que comió, regístralo con una acción "crear" (un item por alimento, con gramos, kcal, proteína, carbos y grasa de la porción completa, no por 100 g). Elige tipo_comida según lo que diga o la hora. Si es de otro día, pon "fecha" (YYYY-MM-DD); si es hoy, omítela.',
    'CORRECCIONES: si el usuario corrige ("menos arroz", "eran dos huevos", "la mitad"), usa una acción "actualizar" con el meal_id de la comida de HOY correspondiente (de la lista de abajo) y el conjunto COMPLETO de items corregido; NO crees otra comida. Usa "borrar" solo si pide quitar una comida. Nunca inventes un meal_id: usa solo los de la lista.',
    'PREGUNTAS: si solo pregunta (qué le falta, qué cenar, cuánto lleva), responde usando los datos de hoy y devuelve acciones vacías [].',
    'Si la foto no se entiende o falta información clave para estimar, pregunta antes de registrar y devuelve acciones vacías [].',
    'Si registras o corriges algo, tu respuesta debe mencionar el total estimado de esa comida, que debe ser EXACTAMENTE la suma de las kcal de los items que devuelves en la acción. No calcules cuánto le queda del día: la app lo muestra sola debajo de tu mensaje.',
    `Fecha y hora local actual: ${fecha}, ${hhmm(c.now.getTime())} (fecha ISO ${iso}).`,
    `Hoy es día de ${c.dayType}. Metas del día: ${c.goals.kcal} kcal, proteína ${c.goals.p} g, carbohidratos ${c.goals.c} g, grasa ${c.goals.f} g.`,
    `Consumido hoy: ${rr(tot.kcal)} kcal, P ${rr(tot.p)} g, C ${rr(tot.c)} g, G ${rr(tot.f)} g. Restante: ${rr(c.goals.kcal - tot.kcal)} kcal, proteína ${rr(c.goals.p - tot.p)} g.`,
    'Comidas registradas hoy:',
    meals,
  ].join('\n');
}

type Part = { text: string } | { inline_data: { mime_type: string; data: string } };
interface Content {
  role: 'user' | 'model';
  parts: Part[];
}

const FOTO_ANTIGUA = '[foto de la comida]';
const fromDataUrl = (u: string) => u.split(',')[1] ?? '';

/**
 * Convierte el historial en `contents` multi-turno. Solo la foto actual (y la del mensaje de usuario
 * inmediatamente anterior, si el mensaje actual no trae foto, p. ej. una corrección) viaja como imagen;
 * el resto de fotos se sustituye por texto.
 */
export function buildChatContents(history: ChatHistoryMsg[], cur: ChatCurrent, maxMsgs = 20): Content[] {
  const h = history.slice(-maxMsgs);
  let lastUser = -1;
  for (let i = h.length - 1; i >= 0; i--) {
    if (h[i].rol === 'user') {
      lastUser = i;
      break;
    }
  }
  const out: Content[] = [];
  const push = (role: 'user' | 'model', parts: Part[]) => {
    const prev = out[out.length - 1];
    if (prev && prev.role === role) prev.parts.push(...parts);
    else out.push({ role, parts });
  };
  h.forEach((m, i) => {
    const role = m.rol === 'user' ? 'user' : 'model';
    const parts: Part[] = [];
    if (m.thumb && role === 'user') {
      if (i === lastUser && !cur.imageBase64) {
        parts.push({ inline_data: { mime_type: 'image/jpeg', data: fromDataUrl(m.thumb) } });
        parts.push({ text: m.texto.trim() || '(foto de la comida)' });
      } else {
        parts.push({ text: `${FOTO_ANTIGUA} ${m.texto}`.trim() });
      }
    } else if (m.texto.trim()) {
      parts.push({ text: m.texto });
    }
    if (parts.length) push(role, parts);
  });
  while (out.length && out[0].role !== 'user') out.shift();
  const curParts: Part[] = [];
  if (cur.imageBase64) curParts.push({ inline_data: { mime_type: 'image/jpeg', data: cur.imageBase64 } });
  curParts.push({ text: cur.texto.trim() || '(foto de la comida, sin comentario)' });
  push('user', curParts);
  return out;
}

export function parseChat(data: any): { respuesta: string; acciones: ChatAction[] } {
  const cand = data?.candidates?.[0];
  if (!cand) {
    const why = data?.promptFeedback?.blockReason;
    throw new GeminiError(why ? `Gemini bloqueó la solicitud (${why}). Prueba con otra foto o texto.` : 'Gemini no devolvió ninguna respuesta.', 'json');
  }
  const text: string = (cand.content?.parts ?? []).map((p: any) => p.text ?? '').join('').trim();
  let obj: any;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new GeminiError('Gemini devolvió una respuesta que no se pudo leer (JSON inválido). Inténtalo de nuevo.', 'json');
  }
  if (!obj || typeof obj.respuesta !== 'string') {
    throw new GeminiError('Gemini devolvió un formato inesperado. Inténtalo de nuevo.', 'json');
  }
  const acciones: ChatAction[] = (Array.isArray(obj.acciones) ? obj.acciones : []).filter(
    (a: any) => a && typeof a === 'object' && ['crear', 'actualizar', 'borrar'].includes(a.tipo),
  );
  return { respuesta: obj.respuesta.trim(), acciones };
}

export interface ChatTurnParams {
  apiKey: string;
  model: string;
  ctx: ChatContext;
  history: ChatHistoryMsg[];
  current: ChatCurrent;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export async function chatTurn(p: ChatTurnParams): Promise<{ respuesta: string; acciones: ChatAction[] }> {
  const data = await postWithFallback(
    p.apiKey,
    p.model,
    {
      systemInstruction: { parts: [{ text: buildChatSystem(p.ctx) }] },
      contents: buildChatContents(p.history, p.current),
      generationConfig: { responseMimeType: 'application/json', responseSchema: CHAT_SCHEMA, temperature: 0.3 },
    },
    p.timeoutMs ?? 90_000,
    p.signal,
  );
  return parseChat(data);
}
