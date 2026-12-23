import { allFavs, delFav, delMeal, getMeal, putFav, putMeal } from '../db';
import { analyzeMeal, GeminiError } from '../gemini';
import { processImage } from '../image';
import { loadSettings } from '../settings';
import { TIPOS, type Confianza, type Fav, type Item, type Meal, type Tipo } from '../types';
import { bindSeg, dateKey, defaultTipo, esc, mealName, num, r0, r1, segHtml, toast, totals, uid } from '../util';

interface EditItem extends Item {
  g0: number;
  k0: number;
  p0: number;
  c0: number;
  f0: number;
}

interface Draft {
  id?: string;
  ts: number;
  date: string;
  tipo: Tipo;
  items: EditItem[];
  thumb?: string;
  desc: string;
  nota?: string;
  confianza?: Confianza;
  fav: boolean;
}

interface Capture {
  dataUrl?: string;
  base64?: string;
  thumb?: string;
  desc: string;
  tipo: Tipo;
}

let cap: Capture = { desc: '', tipo: defaultTipo() };
let draft: Draft | null = null;

/** A dónde volver al guardar/cancelar la edición (el chat lo pone a '#chat' antes de abrir una comida). */
let retHash = '#hoy';
let nextReturn = '#hoy';
export function setReturn(h: string): void {
  nextReturn = h;
}

export function resetDraft(): void {
  cap = { desc: '', tipo: defaultTipo() };
  draft = null;
  retHash = '#hoy';
  nextReturn = '#hoy';
}

const rebase = (i: Item): EditItem => ({ ...i, g0: i.gramos, k0: i.kcal, p0: i.proteina_g, c0: i.carbos_g, f0: i.grasa_g });
const strip = (i: EditItem): Item => ({
  nombre: i.nombre.trim() || 'Alimento',
  gramos: r1(i.gramos),
  kcal: r0(i.kcal),
  proteina_g: r1(i.proteina_g),
  carbos_g: r1(i.carbos_g),
  grasa_g: r1(i.grasa_g),
});

function newDraft(items: Item[], extra: Partial<Draft> = {}): Draft {
  return { ts: Date.now(), date: dateKey(), tipo: cap.tipo, items: items.map(rebase), desc: cap.desc, thumb: cap.thumb, fav: false, ...extra };
}

/* ---------- Pantalla 1: captura ---------- */

export async function renderNew(root: HTMLElement): Promise<void> {
  if (draft) return renderReview(root, false);
  root.innerHTML = `<div class="screen">
    <div class="topbar"><a class="icon-btn" href="#hoy" aria-label="Cerrar">✕</a><h1>Nueva comida</h1><span class="icon-btn"></span></div>
    <label class="photo" for="file-cam">
      <img id="preview" alt="Vista previa" ${cap.dataUrl ? `src="${cap.dataUrl}"` : 'hidden'}>
      <span id="photo-hint" ${cap.dataUrl ? 'hidden' : ''}><svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>Tomar foto</span>
    </label>
    <input class="vh" id="file-cam" type="file" accept="image/*" capture="environment">
    <input class="vh" id="file-gal" type="file" accept="image/*">
    <div class="row-btns"><label class="btn ghost" for="file-gal">Elegir de la galería</label>
      <button class="btn ghost" id="clear" ${cap.dataUrl ? '' : 'hidden'}>Quitar foto</button></div>
    <label class="field">Descripción (opcional)
      <textarea id="desc" rows="2" placeholder="p. ej. arroz con pollo, plato grande">${esc(cap.desc)}</textarea></label>
    ${segHtml('tipo', TIPOS, cap.tipo)}
    <div id="err" class="error" hidden></div>
    <button class="btn primary big" id="analyze">Analizar con IA</button>
    <button class="btn ghost" id="manual">Añadir a mano (sin IA)</button>
    <h2>Favoritos</h2><div id="favs"><p class="muted">Cargando…</p></div>
    <div id="busy" class="busy" hidden><div class="spinner"></div><p>Analizando tu comida…<br><small>Puede tardar hasta un minuto</small></p>
      <button class="btn ghost" id="cancel">Cancelar</button></div>
  </div>`;

  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const err = $('#err');
  const showErr = (m: string) => {
    err.textContent = m;
    err.hidden = false;
  };
  const updatePhoto = () => {
    const img = $<HTMLImageElement>('#preview');
    img.hidden = !cap.dataUrl;
    if (cap.dataUrl) img.src = cap.dataUrl;
    $('#photo-hint').hidden = !!cap.dataUrl;
    $('#clear').hidden = !cap.dataUrl;
  };
  const onFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const r = await processImage(f);
      cap.dataUrl = r.dataUrl;
      cap.base64 = r.base64;
      cap.thumb = r.thumb;
      err.hidden = true;
      updatePhoto();
    } catch (ex) {
      showErr((ex as Error).message);
    }
  };
  $('#file-cam').addEventListener('change', onFile);
  $('#file-gal').addEventListener('change', onFile);
  $('#clear').addEventListener('click', () => {
    cap.dataUrl = cap.base64 = cap.thumb = undefined;
    updatePhoto();
  });
  $<HTMLTextAreaElement>('#desc').addEventListener('input', (e) => (cap.desc = (e.target as HTMLTextAreaElement).value));
  bindSeg(root, 'tipo', (v) => (cap.tipo = v as Tipo));

  $('#manual').addEventListener('click', () => {
    draft = newDraft([]);
    renderReview(root, false);
  });

  let ac: AbortController | null = null;
  $('#cancel').addEventListener('click', () => ac?.abort());
  $('#analyze').addEventListener('click', async () => {
    err.hidden = true;
    if (!cap.base64 && !cap.desc.trim()) return showErr('Añade una foto o describe lo que comiste.');
    const s = loadSettings();
    if (!s.apiKey.trim()) return showErr('Falta la clave de Gemini. Pégala en Ajustes y vuelve.');
    ac = new AbortController();
    $('#busy').hidden = false;
    try {
      const a = await analyzeMeal({ apiKey: s.apiKey, model: s.model, imageBase64: cap.base64, desc: cap.desc, tipo: cap.tipo, signal: ac.signal });
      draft = newDraft(a.items, { nota: a.nota, confianza: a.confianza });
      renderReview(root, false);
    } catch (ex) {
      $('#busy').hidden = true;
      if (ex instanceof GeminiError && ex.code === 'cancelado') return;
      showErr(ex instanceof GeminiError ? ex.message : 'Ocurrió un error inesperado al analizar. Inténtalo de nuevo.');
    }
  });

  void allFavs().then((favs) => {
    const box = root.querySelector('#favs');
    if (!box) return;
    if (!favs.length) {
      box.innerHTML = '<p class="muted">Marca una comida con ★ al guardarla y aparecerá aquí para repetirla con un toque.</p>';
      return;
    }
    box.innerHTML = `<ul class="meals">${favs
      .map((f) => {
        const t = totals(f.items);
        return `<li><button class="meal" data-fav="${f.id}">${f.thumb ? `<img src="${f.thumb}" alt="">` : '<span class="noimg">★</span>'}
          <span class="meal-main"><strong>${esc(f.nombre)}</strong><small>P ${r0(t.p)} · C ${r0(t.c)} · G ${r0(t.f)}</small></span>
          <span class="meal-kcal"><b>${r0(t.kcal)}</b><small>+ añadir</small></span></button></li>`;
      })
      .join('')}</ul>`;
    box.querySelectorAll<HTMLButtonElement>('[data-fav]').forEach((b) =>
      b.addEventListener('click', async () => {
        const f = favs.find((x) => x.id === b.dataset.fav)!;
        await putMeal({ id: uid(), ts: Date.now(), date: dateKey(), tipo: cap.tipo, items: f.items, thumb: f.thumb, desc: f.nombre });
        resetDraft();
        toast(`Añadido: ${f.nombre}`);
        location.hash = '#hoy';
      }),
    );
  });
}

/* ---------- Pantalla 2: revisión / edición ---------- */

export async function renderEdit(root: HTMLElement, id: string): Promise<void> {
  if (!draft || draft.id !== id) {
    retHash = nextReturn;
    nextReturn = '#hoy';
    const m = await getMeal(id);
    if (!m) {
      toast('No se encontró esa comida');
      location.hash = retHash;
      return;
    }
    draft = {
      id: m.id,
      ts: m.ts,
      date: m.date,
      tipo: m.tipo,
      items: m.items.map(rebase),
      thumb: m.thumb,
      desc: m.desc ?? '',
      nota: m.nota,
      confianza: m.confianza,
      fav: !!m.fav,
    };
  }
  renderReview(root, true);
}

function renderReview(root: HTMLElement, editing: boolean): void {
  const d = draft!;
  root.innerHTML = `<div class="screen">
    <div class="topbar"><button class="icon-btn" id="back" aria-label="Volver">‹</button><h1>${editing ? 'Editar comida' : 'Revisar'}</h1>
      <button class="icon-btn star ${d.fav ? 'on' : ''}" id="fav" aria-label="Favorito">${d.fav ? '★' : '☆'}</button></div>
    ${d.thumb ? `<img class="thumb-big" src="${d.thumb}" alt="">` : ''}
    ${segHtml('tipo', TIPOS, d.tipo)}
    <label class="field">Fecha<input type="date" id="date" value="${d.date}" max="${dateKey()}"></label>
    <div class="card totals" id="totals"></div>
    ${d.nota ? `<p class="note"><span class="badge ${d.confianza ?? 'media'}">Confianza ${d.confianza ?? 'media'}</span> ${esc(d.nota)}</p>` : ''}
    <div id="items"></div>
    <button class="btn ghost" id="add">+ Añadir alimento</button>
    <form id="addform" class="card grid6" hidden>
      <label class="span2">Nombre<input id="a-n" type="text" autocomplete="off"></label>
      <label>Gramos<input id="a-g" type="number" inputmode="decimal"></label>
      <label>kcal<input id="a-k" type="number" inputmode="decimal"></label>
      <label>Prot. (g)<input id="a-p" type="number" inputmode="decimal"></label>
      <label>Carbos (g)<input id="a-c" type="number" inputmode="decimal"></label>
      <label>Grasa (g)<input id="a-f" type="number" inputmode="decimal"></label>
      <button class="btn primary span2" type="submit">Añadir</button>
    </form>
    <div class="actions"><button class="btn primary big" id="save">Guardar</button>
      ${editing ? '<button class="btn danger" id="del">Eliminar comida</button>' : ''}</div>
  </div>`;

  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;

  const paintTotals = () => {
    const t = totals(d.items);
    $('#totals').innerHTML = `<div class="tot-kcal"><b>${r0(t.kcal)}</b><span>kcal</span></div>
      <div class="tot-m"><span class="protein">P ${r0(t.p)} g</span><span class="carbs">C ${r0(t.c)} g</span><span class="fat">G ${r0(t.f)} g</span></div>`;
  };
  const macroLine = (i: EditItem) => `P <b>${r1(i.proteina_g)}</b> · C <b>${r1(i.carbos_g)}</b> · G <b>${r1(i.grasa_g)}</b>`;

  const paintItems = () => {
    const box = $('#items');
    box.innerHTML = d.items.length
      ? d.items
          .map(
            (it, n) => `<div class="item" data-n="${n}">
        <div class="item-head"><input class="nm" type="text" value="${esc(it.nombre)}" aria-label="Nombre"><button class="icon-btn rm" aria-label="Quitar alimento">✕</button></div>
        <div class="item-grid"><label>Gramos<input class="g" type="number" inputmode="decimal" value="${r1(it.gramos)}"></label>
        <label>kcal<input class="k" type="number" inputmode="decimal" value="${r0(it.kcal)}"></label></div>
        <div class="ml">${macroLine(it)}</div></div>`,
          )
          .join('')
      : '<p class="empty">Sin alimentos. Añade uno abajo.</p>';
    box.querySelectorAll<HTMLElement>('.item').forEach((el) => {
      const it = d.items[Number(el.dataset.n)];
      const ml = el.querySelector('.ml')!;
      el.querySelector<HTMLInputElement>('.nm')!.addEventListener('input', (e) => (it.nombre = (e.target as HTMLInputElement).value));
      el.querySelector<HTMLInputElement>('.g')!.addEventListener('input', (e) => {
        const g = num((e.target as HTMLInputElement).value);
        it.gramos = g;
        if (it.g0 > 0) {
          const f = g / it.g0;
          it.kcal = it.k0 * f;
          it.proteina_g = it.p0 * f;
          it.carbos_g = it.c0 * f;
          it.grasa_g = it.f0 * f;
          el.querySelector<HTMLInputElement>('.k')!.value = String(r0(it.kcal));
          ml.innerHTML = macroLine(it);
        }
        paintTotals();
      });
      el.querySelector<HTMLInputElement>('.k')!.addEventListener('input', (e) => {
        const k = num((e.target as HTMLInputElement).value);
        if (it.kcal > 0 && k > 0) {
          const f = k / it.kcal;
          it.proteina_g *= f;
          it.carbos_g *= f;
          it.grasa_g *= f;
          ml.innerHTML = macroLine(it);
        }
        it.kcal = k;
        Object.assign(it, rebase(it)); // nueva base tras editar kcal a mano
        paintTotals();
      });
      el.querySelector('.rm')!.addEventListener('click', () => {
        d.items.splice(Number(el.dataset.n), 1);
        paintItems();
        paintTotals();
      });
    });
  };
  paintItems();
  paintTotals();

  bindSeg(root, 'tipo', (v) => (d.tipo = v as Tipo));
  $<HTMLInputElement>('#date').addEventListener('change', (e) => {
    const v = (e.target as HTMLInputElement).value;
    if (v) d.date = v;
  });
  $('#back').addEventListener('click', () => {
    if (editing) {
      draft = null;
      location.hash = retHash;
    } else {
      draft = null;
      void renderNew(root);
    }
  });
  $('#fav').addEventListener('click', () => {
    d.fav = !d.fav;
    const b = $('#fav');
    b.textContent = d.fav ? '★' : '☆';
    b.classList.toggle('on', d.fav);
  });
  $('#add').addEventListener('click', () => {
    const f = $('#addform');
    f.hidden = !f.hidden;
    if (!f.hidden) $<HTMLInputElement>('#a-n').focus();
  });
  $<HTMLFormElement>('#addform').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = (s: string) => num($<HTMLInputElement>(s).value);
    const nombre = $<HTMLInputElement>('#a-n').value.trim();
    if (!nombre) return toast('Escribe el nombre del alimento');
    d.items.push(rebase({ nombre, gramos: v('#a-g'), kcal: v('#a-k'), proteina_g: v('#a-p'), carbos_g: v('#a-c'), grasa_g: v('#a-f') }));
    (e.target as HTMLFormElement).reset();
    $('#addform').hidden = true;
    paintItems();
    paintTotals();
  });

  $('#save').addEventListener('click', async () => {
    if (!d.items.length) return toast('Añade al menos un alimento');
    const items = d.items.map(strip);
    const old = new Date(d.ts);
    const hh = String(old.getHours()).padStart(2, '0');
    const mm = String(old.getMinutes()).padStart(2, '0');
    const ts = dateKey(old) === d.date ? d.ts : new Date(`${d.date}T${hh}:${mm}:00`).getTime();
    const meal: Meal = {
      id: d.id ?? uid(),
      ts,
      date: d.date,
      tipo: d.tipo,
      items,
      thumb: d.thumb,
      desc: d.desc || undefined,
      nota: d.nota,
      confianza: d.confianza,
      fav: d.fav || undefined,
    };
    await putMeal(meal);
    if (d.fav) {
      const fav: Fav = { id: meal.id, nombre: d.desc.trim() ? d.desc.trim().slice(0, 60) : mealName(items), tipo: d.tipo, items, thumb: d.thumb };
      await putFav(fav);
    } else {
      await delFav(meal.id);
    }
    const to = retHash;
    resetDraft();
    toast('Comida guardada');
    location.hash = to;
  });

  root.querySelector('#del')?.addEventListener('click', async () => {
    if (!confirm('¿Eliminar esta comida?')) return;
    await delMeal(d.id!);
    await delFav(d.id!);
    const to = retHash;
    resetDraft();
    toast('Comida eliminada');
    location.hash = to;
  });
}
