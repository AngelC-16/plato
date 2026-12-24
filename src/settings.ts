import type { DayType, Goals } from './types';

export interface Settings {
  apiKey: string;
  model: string;
  /** Nombre y datos del usuario para la IA (solo en este dispositivo). */
  nombre: string;
  perfil: string;
  entreno: Goals;
  descanso: Goals;
}

export const DEFAULTS: Settings = {
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  nombre: '',
  perfil: '',
  entreno: { kcal: 2750, p: 180, c: 330, f: 80 },
  descanso: { kcal: 2300, p: 180, c: 215, f: 80 },
};

const KEY = 'plato.settings';
const DAY_KEY = 'plato.daytype';

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
      // 'gemini-flash-latest' era el defecto anterior: se satura y tarda; se migra al nuevo.
      model: typeof raw.model === 'string' && raw.model && raw.model !== 'gemini-flash-latest' ? raw.model : DEFAULTS.model,
      nombre: typeof raw.nombre === 'string' ? raw.nombre : '',
      perfil: typeof raw.perfil === 'string' ? raw.perfil : '',
      entreno: { ...DEFAULTS.entreno, ...(raw.entreno || {}) },
      descanso: { ...DEFAULTS.descanso, ...(raw.descanso || {}) },
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

export function loadDayTypes(): Record<string, DayType> {
  try {
    return JSON.parse(localStorage.getItem(DAY_KEY) || '{}');
  } catch {
    return {};
  }
}

export function saveDayTypes(m: Record<string, DayType>): void {
  localStorage.setItem(DAY_KEY, JSON.stringify(m));
}

/** Por defecto un día cuenta como "entreno" hasta que se cambie. */
export function getDayType(date: string): DayType {
  return loadDayTypes()[date] ?? 'entreno';
}

export function setDayType(date: string, t: DayType): void {
  const m = loadDayTypes();
  m[date] = t;
  saveDayTypes(m);
}

export function goalsFor(date: string, s: Settings = loadSettings()): Goals {
  return s[getDayType(date)];
}
