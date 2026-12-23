export type Tipo = 'desayuno' | 'almuerzo' | 'cena' | 'snack';
export type Confianza = 'alta' | 'media' | 'baja';

export interface Item {
  nombre: string;
  gramos: number;
  kcal: number;
  proteina_g: number;
  carbos_g: number;
  grasa_g: number;
}

export interface Analysis {
  items: Item[];
  confianza: Confianza;
  nota: string;
}

export interface Meal {
  id: string;
  ts: number;
  date: string; // YYYY-MM-DD local
  tipo: Tipo;
  items: Item[];
  thumb?: string;
  desc?: string;
  nota?: string;
  confianza?: Confianza;
  fav?: boolean;
}

export interface Fav {
  id: string;
  nombre: string;
  tipo: Tipo;
  items: Item[];
  thumb?: string;
}

export interface Weight {
  date: string;
  kg: number;
}

export interface Goals {
  kcal: number;
  p: number;
  c: number;
  f: number;
}

export type DayType = 'entreno' | 'descanso';

export const TIPOS: { id: Tipo; label: string }[] = [
  { id: 'desayuno', label: 'Desayuno' },
  { id: 'almuerzo', label: 'Almuerzo' },
  { id: 'cena', label: 'Cena' },
  { id: 'snack', label: 'Snack' },
];

export type AccionTipo = 'crear' | 'actualizar' | 'borrar';

/** Acción tal como la devuelve la IA (sin validar). */
export interface ChatAction {
  tipo: AccionTipo;
  meal_id?: string;
  tipo_comida?: Tipo;
  fecha?: string;
  items?: unknown[];
}

/** Acción ya aplicada (o fallida) sobre la base de datos; guarda lo necesario para deshacer. */
export interface AppliedAction {
  kind: AccionTipo | 'error';
  mealId?: string;
  resumen: string;
  kcalAntes?: number;
  prev?: Meal;
  undone?: boolean;
}

export interface ChatMsg {
  id: string;
  date: string; // YYYY-MM-DD local
  ts: number;
  rol: 'user' | 'ia';
  texto: string;
  thumb?: string;
  acciones?: AppliedAction[];
  quedan?: { kcal: number; p: number };
}
