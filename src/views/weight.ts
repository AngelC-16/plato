import { allWeights, delWeight, putWeight } from '../db';
import { weightChart } from '../charts';
import { dateKey, esc, fmtShort, num, r1, toast } from '../util';

export async function renderWeight(root: HTMLElement): Promise<void> {
  const list = await allWeights();
  const today = dateKey();
  const last = list[list.length - 1];
  const first = list[0];
  root.innerHTML = `<div class="screen">
    <h1 class="title">Peso</h1>
    <form class="card form-row" id="wf">
      <label>Peso (kg)<input id="kg" type="number" inputmode="decimal" step="0.1" min="20" max="400" placeholder="${last ? last.kg : '80.0'}" required></label>
      <label>Fecha<input id="wd" type="date" value="${today}" max="${today}" required></label>
      <button class="btn primary" type="submit">Guardar</button>
    </form>
    ${
      last
        ? `<div class="card stats"><div><small>Actual</small><b>${last.kg} kg</b></div>
        <div><small>Cambio total</small><b>${last === first ? '—' : (last.kg - first.kg > 0 ? '+' : '') + r1(last.kg - first.kg) + ' kg'}</b></div>
        <div><small>Registros</small><b>${list.length}</b></div></div>`
        : ''
    }
    ${list.length >= 2 ? `<div class="card">${weightChart(list)}</div>` : '<p class="empty">Registra al menos dos pesos para ver la tendencia.</p>'}
    <ul class="plain">${[...list]
      .reverse()
      .map(
        (w) => `<li class="wrow"><span>${esc(fmtShort(w.date))} · ${w.date.slice(0, 4)}</span><b>${w.kg} kg</b>
        <button class="icon-btn" data-del="${w.date}" aria-label="Borrar registro">✕</button></li>`,
      )
      .join('')}</ul></div>`;

  root.querySelector<HTMLFormElement>('#wf')!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const kg = num(root.querySelector<HTMLInputElement>('#kg')!.value);
    const date = root.querySelector<HTMLInputElement>('#wd')!.value;
    if (kg < 20 || kg > 400 || !date) return toast('Revisa el peso y la fecha.');
    await putWeight({ date, kg: r1(kg) });
    toast('Peso guardado');
    void renderWeight(root);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('¿Borrar este registro de peso?')) return;
      await delWeight(b.dataset.del!);
      void renderWeight(root);
    }),
  );
}
