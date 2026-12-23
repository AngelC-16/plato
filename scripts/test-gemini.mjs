// Prueba la misma función analyzeMeal() de la app con una imagen sintética.
// Lee la clave de .env (cualquier variable cuyo nombre contenga KEY) y NUNCA la imprime.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { tsImport } from 'tsx/esm/api';

const env = readFileSync(fileURLToPath(new URL('../.env', import.meta.url)), 'utf8');
let apiKey = '';
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]*KEY[A-Z0-9_]*)\s*=\s*(.*)\s*$/i);
  if (m) apiKey = m[2].replace(/^["']|["']$/g, '');
}
if (!apiKey) throw new Error('No se encontró una variable *KEY* en .env');

const { analyzeMeal, testKey, GeminiError } = await tsImport('../src/gemini.ts', import.meta.url);
const model = process.env.MODEL || 'gemini-flash-latest';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="700"><rect width="900" height="700" fill="#8b6b4a"/>
<circle cx="450" cy="350" r="300" fill="#f4f4f4"/><circle cx="450" cy="350" r="250" fill="#fafafa" stroke="#ddd" stroke-width="6"/>
<ellipse cx="360" cy="360" rx="120" ry="95" fill="#fffdf0"/><ellipse cx="560" cy="300" rx="90" ry="70" fill="#b5651d"/>
<ellipse cx="560" cy="420" rx="80" ry="55" fill="#e8a317"/><circle cx="330" cy="260" r="40" fill="#3a8a2e"/></svg>`;
const jpg = await sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer();

const show = (a) => console.log(JSON.stringify({ confianza: a.confianza, nota: a.nota, items: a.items }, null, 1));
try {
  await testKey(apiKey, model);
  console.log('testKey: OK con modelo', model);
  const a1 = await analyzeMeal({ apiKey, model, imageBase64: jpg.toString('base64'), desc: 'arroz con pollo y plátano maduro, plato normal', tipo: 'almuerzo' });
  console.log('--- foto + descripcion'); show(a1);
  const a2 = await analyzeMeal({ apiKey, model, desc: '2 huevos revueltos y una arepa mediana', tipo: 'desayuno' });
  console.log('--- solo texto'); show(a2);
} catch (e) {
  console.log('FALLO:', e instanceof GeminiError ? `[${e.code}] ${e.message}` : String(e?.message ?? e).replaceAll(apiKey, '***'));
  process.exitCode = 1;
}
try {
  await analyzeMeal({ apiKey: 'clave-invalida', model, desc: 'x', tipo: 'snack' });
} catch (e) {
  console.log('clave inválida ->', e instanceof GeminiError ? `[${e.code}] ${e.message}` : String(e));
}
try { await analyzeMeal({ apiKey: '', model, desc: 'x', tipo: 'snack' }); } catch (e) { console.log('sin clave ->', `[${e.code}] ${e.message}`); }
