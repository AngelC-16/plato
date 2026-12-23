import './style.css';
import { renderEdit, renderNew } from './views/meal';
import { attachFile, renderChat } from './views/chat';
import { renderHistory } from './views/history';
import { renderSettings } from './views/settings';
import { renderToday } from './views/today';
import { renderWeight } from './views/weight';

const root = document.getElementById('view')!;
const tabbar = document.getElementById('tabbar')!;
const app = document.getElementById('app')!;
const globalCam = document.getElementById('global-cam') as HTMLInputElement;

async function route(): Promise<void> {
  const [name, arg] = (location.hash.slice(1) || 'chat').split('/');
  const full = name === 'nueva' || name === 'editar';
  tabbar.hidden = full;
  tabbar.querySelectorAll('a[data-tab]').forEach((a) => a.classList.toggle('on', (a as HTMLElement).dataset.tab === name));
  root.scrollTop = 0;
  root.className = '';
  switch (name) {
    case 'historial':
      return renderHistory(root);
    case 'peso':
      return renderWeight(root);
    case 'ajustes':
      return renderSettings(root);
    case 'nueva':
      return renderNew(root);
    case 'editar':
      return renderEdit(root, arg);
    case 'hoy':
      return renderToday(root);
    default:
      return renderChat(root);
  }
}

// La cámara central abre el selector de foto en el mismo gesto del toque (iOS lo exige) y lleva al chat.
document.getElementById('cam')!.addEventListener('click', (e) => {
  e.preventDefault();
  globalCam.click();
  if (location.hash !== '#chat') location.hash = '#chat';
});
globalCam.addEventListener('change', () => {
  const f = globalCam.files?.[0];
  globalCam.value = '';
  if (f) void attachFile(f);
});

// Teclado de iOS: el contenedor sigue la altura visible y la barra de pestañas se oculta mientras se escribe.
const vv = window.visualViewport;
if (vv) {
  const fit = () => {
    app.style.height = `${vv.height}px`;
    if (vv.offsetTop > 0) window.scrollTo(0, 0);
  };
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
}
document.addEventListener('focusin', (e) => {
  if ((e.target as HTMLElement).id === 'chat-in') app.classList.add('kb');
});
document.addEventListener('focusout', (e) => {
  if ((e.target as HTMLElement).id === 'chat-in') app.classList.remove('kb');
});
window.addEventListener('hashchange', () => void route());
void route();
void navigator.storage?.persist?.();
