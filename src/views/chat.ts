import { applyActions, fmtN, remaining, remainingText, undoAction, type MealStore } from '../chat-logic';
import { delFav, delMeal, getMeal, mealsByDate, msgsByDate, prevMsgDate, putMeal, putMsg } from '../db';
import { chatTurn, GeminiError, type ChatHistoryMsg } from '../gemini';
import { processImage } from '../image';
import { getDayType, goalsFor, loadSettings, setDayType } from '../settings';
import type { AppliedAction, ChatMsg, DayType } from '../types';
import { bindSeg, dateKey, esc, r0, segHtml, totals, uid } from '../util';
import { setReturn } from './meal';

interface Attachment {
  dataUrl: string;
  base64: string;
  thumb: string;
}

interface Ui {
  root: HTMLElement;
  list: HTMLElement;
  input: HTMLTextAreaElement;
  send: HTMLButtonElement;
  err: HTMLElement;
  repaintAttach: () => void;
  /** keepScroll: no saltar al final (al cargar días anteriores). */
  repaint: (keepScroll?: boolean) => Promise<void>;
}

/** Adjunto pendiente de enviar (sobrevive a cambios de pestaña). */
let pending: Attachment | null = null;
/** Mensaje en vuelo: se pinta como burbuja + "escribiendo…" aunque se salga y se vuelva al chat. */
let inflight: { text: string; thumb?: string; ac: AbortController } | null = null;
let live: Ui | null = null;
/** Días anteriores que el usuario ha abierto en el chat, del más reciente al más antiguo. */
let olderDays: string[] = [];

/** "Hoy", "Ayer" o "mié, 24 dic". */
function dayLabel(d: string): string {
  const [y, m, n] = d.split('-').map(Number);
  const date = new Date(y, m - 1, n);
  const diff = Math.round((new Date(new Date().toDateString()).getTime() - date.getTime()) / 86_400_000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  const t = date.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const sepHtml = (d: string) => `<div class="day-sep"><span>${esc(dayLabel(d))}</span></div>`;

const store: MealStore = {
  get: getMeal,
  put: putMeal,
  del: async (id) => {
    await delMeal(id);
    await delFav(id);
  },
};

const EXAMPLES = ['¿Cuánta proteína me falta?', 'Desayuné 3 huevos y 2 arepas'];

/** Procesa una foto elegida (desde la cámara central o los botones del chat) y la deja adjunta. */
export async function attachFile(file: File): Promise<void> {
  try {
    pending = await processImage(file);
    if (live?.list.isConnected) {
      live.err.hidden = true;
      live.repaintAttach();
    }
  } catch (e) {
    if (live?.list.isConnected) showErr(live, (e as Error).message);
  }
}

function showErr(ui: Ui, msg: string): void {
  ui.err.textContent = msg;
  ui.err.hidden = false;
}

const para = (s: string) => esc(s).replace(/\n/g, '<br>');

function actionHtml(a: AppliedAction, msgId: string, i: number, undoable = true): string {
  const icon = a.undone ? '↩' : a.kind === 'crear' ? '✔' : a.kind === 'actualizar' ? '✎' : a.kind === 'borrar' ? '🗑' : '⚠';
  const head = a.undone
    ? 'Deshecho'
    : a.kind === 'crear'
      ? 'Registrado'
      : a.kind === 'actualizar'
        ? 'Actualizado'
        : a.kind === 'borrar'
          ? 'Borrado'
          : '';
  const antes = a.kind === 'actualizar' && !a.undone && a.kcalAntes !== undefined ? ` (antes ${fmtN(a.kcalAntes)})` : '';
  const text = `<span class="act-ico">${icon}</span><span class="act-txt">${head ? `<b>${head}:</b> ` : ''}${esc(a.resumen)}${antes}</span>`;
  const openable = !a.undone && (a.kind === 'crear' || a.kind === 'actualizar') && a.mealId;
  const main = openable
    ? `<a class="act-main" href="#editar/${esc(a.mealId)}" data-edit>${text}</a>`
    : `<span class="act-main">${text}</span>`;
  const canUndo = undoable && !a.undone && a.kind !== 'error';
  return `<div class="act ${a.undone ? 'undone' : a.kind}">${main}${
    canUndo ? `<button class="act-undo" type="button" data-msg="${esc(msgId)}" data-i="${i}">Deshacer</button>` : ''
  }</div>`;
}

function msgHtml(m: ChatMsg, undoable = true): string {
  if (m.rol === 'user') {
    return `<div class="msg user"><div class="bub">${m.thumb ? `<img src="${m.thumb}" alt="Foto enviada">` : ''}${
      m.texto ? `<p>${para(m.texto)}</p>` : ''
    }</div></div>`;
  }
  const cards = (m.acciones ?? []).map((a, i) => actionHtml(a, m.id, i, undoable)).join('');
  const quedan = m.quedan && (m.acciones ?? []).some((a) => a.kind !== 'error') ? `<small class="quedan">${esc(remainingText(m.quedan))}</small>` : '';
  return `<div class="msg ia"><div class="bub"><p>${para(m.texto)}</p></div>${cards}${quedan}</div>`;
}

function emptyHtml(hasKey: boolean): string {
  return `<div class="chat-empty"><h2>Hola${loadSettings().nombre.trim() ? ', ' + esc(loadSettings().nombre.trim()) : ''}</h2>
    <p>Mándame una foto de tu plato o cuéntame qué comiste y yo calculo las calorías y lo registro. Puedes corregirme cuando quieras: "eso es menos arroz".</p>
    ${hasKey ? '' : '<p class="error">Falta la clave de Gemini. <a href="#ajustes"><u>Pégala en Ajustes</u></a> para empezar.</p>'}
    <div class="chips"><label class="chip" for="file-cam">📷 Mandar foto del plato</label>${EXAMPLES.map(
      (t) => `<button class="chip" type="button" data-ex="${esc(t)}">${esc(t)}</button>`,
    ).join('')}</div></div>`;
}

export async function renderChat(root: HTMLElement): Promise<void> {
  root.classList.add('chat-mode');
  olderDays = [];
  const hasKey = !!loadSettings().apiKey.trim();
  root.innerHTML = `<div class="chat">
    <header class="chat-head">
      <div class="chat-sum" id="sum" aria-live="polite"></div>
      ${segHtml('daytype', [{ id: 'entreno', label: 'Entreno' }, { id: 'descanso', label: 'Descanso' }], getDayType(dateKey()))}
    </header>
    <div class="chat-list" id="list" aria-live="polite"></div>
    <div class="chat-input">
      <div id="err" class="error" hidden></div>
      <div id="attach" class="attach" hidden><img id="attach-img" alt="Foto adjunta"><button class="icon-btn" id="attach-rm" type="button" aria-label="Quitar foto">✕</button></div>
      <div class="chat-row">
        <label class="icon-btn" for="file-cam" aria-label="Tomar foto"><svg viewBox="0 0 24 24"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg></label>
        <label class="icon-btn" for="file-gal" aria-label="Elegir de la galería"><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4 4 3 3-2 4 3"/></svg></label>
        <textarea id="chat-in" rows="1" placeholder="Escribe o corrige…" enterkeyhint="send" aria-label="Mensaje"></textarea>
        <button class="send" id="send" type="button" aria-label="Enviar"><svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>
      </div>
      <input class="vh" id="file-cam" type="file" accept="image/*" capture="environment">
      <input class="vh" id="file-gal" type="file" accept="image/*">
    </div>
  </div>`;

  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const ui: Ui = {
    root,
    list: $('#list'),
    input: $<HTMLTextAreaElement>('#chat-in'),
    send: $<HTMLButtonElement>('#send'),
    err: $('#err'),
    repaintAttach: () => {
      const box = $('#attach');
      box.hidden = !pending;
      if (pending) $<HTMLImageElement>('#attach-img').src = pending.dataUrl;
    },
    repaint: async (keepScroll = false) => {
      const date = dateKey();
      const oldest = olderDays.at(-1) ?? date;
      const [msgs, meals, older, more] = await Promise.all([
        msgsByDate(date),
        mealsByDate(date),
        Promise.all(olderDays.map((d) => msgsByDate(d))),
        prevMsgDate(oldest),
      ]);
      if (live !== ui || !ui.list.isConnected) return;
      const t = totals(meals.flatMap((m) => m.items));
      const g = goalsFor(date);
      $('#sum').innerHTML = `<b>${fmtN(t.kcal)}</b> / ${fmtN(g.kcal)} kcal · P ${r0(t.p)}/${r0(g.p)}`;
      let html = more ? '<button class="linkbtn older" id="older" type="button">Ver días anteriores</button>' : '';
      for (let k = olderDays.length - 1; k >= 0; k--) html += sepHtml(olderDays[k]) + older[k].map((m) => msgHtml(m, false)).join('');
      if (olderDays.length) html += sepHtml(date);
      html += msgs.length || inflight ? msgs.map((m) => msgHtml(m)).join('') : emptyHtml(hasKey);
      if (inflight) {
        html += `<div class="msg user"><div class="bub">${inflight.thumb ? `<img src="${inflight.thumb}" alt="Foto enviada">` : ''}${
          inflight.text ? `<p>${para(inflight.text)}</p>` : ''
        }</div></div>
        <div class="msg ia"><div class="bub typing" aria-label="Escribiendo"><i></i><i></i><i></i></div>
        <button class="linkbtn" id="cancel" type="button">Cancelar</button></div>`;
      }
      ui.list.innerHTML = html;
      ui.send.disabled = !!inflight;
      if (!keepScroll) ui.list.scrollTop = ui.list.scrollHeight;
    },
  };
  live = ui;

  const grow = () => {
    ui.input.style.height = 'auto';
    ui.input.style.height = `${Math.min(ui.input.scrollHeight, 120)}px`;
  };
  ui.input.addEventListener('input', grow);

  const doSend = async (override?: string) => {
    if (inflight) return;
    const text = (override ?? ui.input.value).trim();
    const att = pending;
    if (!text && !att) return;
    ui.err.hidden = true;
    if (!loadSettings().apiKey.trim()) return showErr(ui, 'Falta la clave de Gemini. Pégala en Ajustes.');
    ui.input.value = '';
    grow();
    pending = null;
    ui.repaintAttach();
    await sendTurn(text, att, ui);
  };
  ui.send.addEventListener('click', () => void doSend());
  ui.input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) {
      e.preventDefault();
      void doSend();
    }
  });

  const onFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (f) await attachFile(f);
  };
  $('#file-cam').addEventListener('change', onFile);
  $('#file-gal').addEventListener('change', onFile);
  $('#attach-rm').addEventListener('click', () => {
    pending = null;
    ui.repaintAttach();
  });
  bindSeg(root, 'daytype', (v) => {
    setDayType(dateKey(), v as DayType);
    void ui.repaint();
  });

  ui.list.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-edit]')) setReturn('#chat');
    const ex = t.closest<HTMLElement>('[data-ex]');
    if (ex) void doSend(ex.dataset.ex);
    if (t.closest('#cancel')) inflight?.ac.abort();
    const u = t.closest<HTMLButtonElement>('.act-undo');
    if (u) void undo(u.dataset.msg!, Number(u.dataset.i), ui);
    if (t.closest('#older')) void loadOlder(ui);
  });

  ui.repaintAttach();
  await ui.repaint();
}

async function sendTurn(text: string, att: Attachment | null, ui: Ui): Promise<void> {
  const s = loadSettings();
  const date = dateKey();
  const now = Date.now();
  const ac = new AbortController();
  inflight = { text, thumb: att?.thumb, ac };
  await ui.repaint();
  try {
    const [msgs, meals] = await Promise.all([msgsByDate(date), mealsByDate(date)]);
    const history: ChatHistoryMsg[] = msgs.map((m) => ({ rol: m.rol, texto: m.texto, thumb: m.thumb }));
    const r = await chatTurn({
      apiKey: s.apiKey,
      model: s.model,
      ctx: { now: new Date(now), dayType: getDayType(date), goals: goalsFor(date, s), meals, nombre: s.nombre, perfil: s.perfil },
      history,
      current: { texto: text, imageBase64: att?.base64 },
      signal: ac.signal,
    });
    const acciones = await applyActions(r.acciones, { store, now: Date.now(), thumb: att?.thumb, desc: text });
    const quedan = await quedanHoy(date);
    const userMsg: ChatMsg = { id: uid(), date, ts: now, rol: 'user', texto: text, thumb: att?.thumb };
    const iaMsg: ChatMsg = {
      id: uid(),
      date,
      ts: Math.max(Date.now(), now + 1),
      rol: 'ia',
      texto: r.respuesta || (acciones.length ? 'Listo.' : 'No supe qué responder, ¿me lo cuentas de otra forma?'),
      acciones: acciones.length ? acciones : undefined,
      quedan: acciones.length ? quedan : undefined,
    };
    await putMsg(userMsg);
    await putMsg(iaMsg);
    inflight = null;
  } catch (ex) {
    inflight = null;
    if (live?.list.isConnected) {
      // Nada se guardó: devolvemos el texto y la foto al cuadro de entrada para reintentar.
      live.input.value = text;
      live.input.dispatchEvent(new Event('input'));
      if (att && !pending) pending = att;
      live.repaintAttach();
      if (!(ex instanceof GeminiError && ex.code === 'cancelado')) {
        showErr(live, ex instanceof GeminiError ? ex.message : 'Ocurrió un error inesperado. Inténtalo de nuevo.');
      }
    }
  }
  if (live?.list.isConnected) await live.repaint();
}

/** Añade arriba el día anterior con mensajes, manteniendo la posición de lectura. */
async function loadOlder(ui: Ui): Promise<void> {
  const d = await prevMsgDate(olderDays.at(-1) ?? dateKey());
  if (!d) return;
  olderDays.push(d);
  const fromBottom = ui.list.scrollHeight - ui.list.scrollTop;
  await ui.repaint(true);
  ui.list.scrollTop = ui.list.scrollHeight - fromBottom;
}

async function quedanHoy(date: string): Promise<{ kcal: number; p: number }> {
  const t = totals((await mealsByDate(date)).flatMap((m) => m.items));
  return remaining(goalsFor(date), t);
}

async function undo(msgId: string, i: number, ui: Ui): Promise<void> {
  const date = dateKey();
  const msg = (await msgsByDate(date)).find((m) => m.id === msgId);
  const a = msg?.acciones?.[i];
  if (!msg || !a) return;
  try {
    if (await undoAction(a, store)) {
      a.undone = true;
      msg.quedan = await quedanHoy(date);
      await putMsg(msg);
    }
  } catch (e) {
    showErr(ui, `No se pudo deshacer: ${(e as Error).message}`);
  }
  await ui.repaint();
}
