import { exportData, importData, type Backup } from '../db';
import { testKey, GeminiError } from '../gemini';
import { DEFAULTS, loadDayTypes, loadSettings, saveDayTypes, saveSettings, type Settings } from '../settings';
import { dateKey, esc, num, toast } from '../util';

export function renderSettings(root: HTMLElement): void {
  const s = loadSettings();
  const goalsHtml = (k: 'entreno' | 'descanso', title: string) => `<fieldset class="card grid4"><legend>${title}</legend>
    <label>kcal<input data-g="${k}.kcal" type="number" inputmode="numeric" value="${s[k].kcal}"></label>
    <label>Proteína (g)<input data-g="${k}.p" type="number" inputmode="numeric" value="${s[k].p}"></label>
    <label>Carbos (g)<input data-g="${k}.c" type="number" inputmode="numeric" value="${s[k].c}"></label>
    <label>Grasa (g)<input data-g="${k}.f" type="number" inputmode="numeric" value="${s[k].f}"></label></fieldset>`;
  root.innerHTML = `<div class="screen">
    <h1 class="title">Ajustes</h1>
    <h2>Sobre ti</h2>
    <div class="card stack">
      <label class="field">Nombre<input id="nombre" type="text" autocomplete="given-name" value="${esc(s.nombre)}" placeholder="Cómo quieres que te llame"></label>
      <label class="field">Datos para la IA<textarea id="perfil" rows="3" placeholder="Ej.: 25 años, 80 kg, 175 cm, gym 4 días, objetivo definir">${esc(s.perfil)}</textarea></label>
      <p class="muted">Se guarda solo en este dispositivo y se envía a Gemini con cada mensaje del chat.</p>
    </div>
    <h2>Gemini</h2>
    <div class="card stack">
      <label class="field">Clave de API<input id="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(s.apiKey)}" placeholder="Pega tu clave de Gemini"></label>
      <label class="field">Modelo<input id="model" type="text" autocapitalize="off" spellcheck="false" value="${esc(s.model)}"></label>
      <button class="btn ghost" id="test">Probar clave</button>
      <p id="test-res" class="muted" hidden></p>
      <p class="muted">La clave se guarda solo en este dispositivo (localStorage) y se envía únicamente a Google.</p>
    </div>
    <h2>Metas diarias</h2>${goalsHtml('entreno', 'Día de entreno')}${goalsHtml('descanso', 'Día de descanso')}
    <h2>Copia de seguridad</h2>
    <div class="card stack">
      <button class="btn ghost" id="export">Exportar datos (JSON)</button>
      <label class="btn ghost" for="import">Importar datos</label>
      <input class="vh" id="import" type="file" accept="application/json,.json">
      <p class="muted">Incluye comidas (con miniaturas), pesos, favoritos, metas y tipo de día. No incluye la clave de API. Importar reemplaza los datos actuales.</p>
    </div>
    <p class="muted center">Plato · datos guardados solo en este dispositivo</p>
  </div>`;

  const $ = <T extends HTMLElement>(q: string) => root.querySelector<T>(q)!;
  const save = (m: string) => {
    saveSettings(s);
    toast(m);
  };
  $<HTMLInputElement>('#key').addEventListener('change', (e) => {
    s.apiKey = (e.target as HTMLInputElement).value.trim();
    save('Clave guardada');
  });
  $<HTMLInputElement>('#nombre').addEventListener('change', (e) => {
    s.nombre = (e.target as HTMLInputElement).value.trim();
    save('Nombre guardado');
  });
  $<HTMLTextAreaElement>('#perfil').addEventListener('change', (e) => {
    s.perfil = (e.target as HTMLTextAreaElement).value.trim();
    save('Datos guardados');
  });
  $<HTMLInputElement>('#model').addEventListener('change', (e) => {
    s.model = (e.target as HTMLInputElement).value.trim() || DEFAULTS.model;
    save('Modelo guardado');
  });
  root.querySelectorAll<HTMLInputElement>('[data-g]').forEach((inp) =>
    inp.addEventListener('change', () => {
      const [k, f] = inp.dataset.g!.split('.') as ['entreno' | 'descanso', keyof Settings['entreno']];
      const v = num(inp.value);
      if (v > 0) s[k][f] = Math.round(v);
      inp.value = String(s[k][f]);
      save('Meta guardada');
    }),
  );

  $('#test').addEventListener('click', async () => {
    const out = $('#test-res');
    const btn = $<HTMLButtonElement>('#test');
    s.apiKey = $<HTMLInputElement>('#key').value.trim();
    s.model = $<HTMLInputElement>('#model').value.trim() || s.model;
    saveSettings(s);
    out.hidden = false;
    out.className = 'muted';
    out.textContent = 'Probando…';
    btn.disabled = true;
    try {
      await testKey(s.apiKey, s.model);
      out.className = 'ok';
      out.textContent = 'La clave funciona con el modelo ' + s.model + '.';
    } catch (e) {
      out.className = 'error';
      out.textContent = e instanceof GeminiError ? e.message : 'No se pudo probar la clave.';
    } finally {
      btn.disabled = false;
    }
  });

  $('#export').addEventListener('click', async () => {
    const data: Backup = { ...(await exportData()), settings: { ...loadSettings(), apiKey: undefined }, dayTypes: loadDayTypes() };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `plato-copia-${dateKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    toast('Copia exportada');
  });

  $<HTMLInputElement>('#import').addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const b = JSON.parse(await f.text()) as Backup;
      if (!confirm('Esto reemplazará todas las comidas, pesos y favoritos actuales. ¿Continuar?')) return;
      await importData(b);
      const st = b.settings as Partial<Settings> | undefined;
      if (st) {
        const cur = loadSettings();
        saveSettings({
          ...cur,
          model: st.model || cur.model,
          entreno: { ...cur.entreno, ...(st.entreno ?? {}) },
          descanso: { ...cur.descanso, ...(st.descanso ?? {}) },
        });
      }
      if (b.dayTypes && typeof b.dayTypes === 'object') saveDayTypes(b.dayTypes as never);
      toast('Datos importados');
      renderSettings(root);
    } catch (ex) {
      toast(ex instanceof SyntaxError ? 'El archivo no es un JSON válido.' : (ex as Error).message);
    }
  });
}
