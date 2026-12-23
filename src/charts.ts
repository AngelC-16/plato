import { fmtShort } from './util';

const W = 340;
const H = 170;
const PAD = { l: 34, r: 8, t: 10, b: 22 };

export interface KcalPoint {
  date: string;
  kcal: number;
  goal: number;
}

export function kcalChart(pts: KcalPoint[]): string {
  const max = Math.max(1, ...pts.map((p) => Math.max(p.kcal, p.goal))) * 1.1;
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const bw = iw / pts.length;
  const y = (v: number) => PAD.t + ih - (v / max) * ih;
  const bars = pts
    .map((p, i) => {
      const h = (p.kcal / max) * ih;
      const over = p.kcal > p.goal * 1.05;
      return `<rect x="${(PAD.l + i * bw + bw * 0.15).toFixed(1)}" y="${(PAD.t + ih - h).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${Math.max(h, p.kcal ? 1 : 0).toFixed(1)}" rx="2" fill="${over ? 'var(--fat)' : 'var(--kcal)'}" opacity="${p.kcal ? 1 : 0}"/>`;
    })
    .join('');
  const goalPath = pts
    .map((p, i) => `${i ? 'L' : 'M'}${(PAD.l + i * bw).toFixed(1)},${y(p.goal).toFixed(1)}L${(PAD.l + (i + 1) * bw).toFixed(1)},${y(p.goal).toFixed(1)}`)
    .join('');
  const ticks = [0, 0.5, 1].map((f) => {
    const v = Math.round((max / 1.1) * f / 50) * 50;
    return `<text x="${PAD.l - 4}" y="${y(v) + 3}" text-anchor="end">${v}</text><line x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Calorías por día frente a la meta">
    ${ticks.join('')}${bars}
    <path d="${goalPath}" fill="none" stroke="var(--text)" stroke-width="1.5" stroke-dasharray="4 3" opacity=".7"/>
    <text x="${PAD.l}" y="${H - 6}">${fmtShort(pts[0].date)}</text>
    <text x="${W - PAD.r}" y="${H - 6}" text-anchor="end">${fmtShort(pts[pts.length - 1].date)}</text>
  </svg>`;
}

export function weightChart(data: { date: string; kg: number }[]): string {
  if (data.length < 2) return '';
  const t0 = new Date(data[0].date).getTime();
  const t1 = new Date(data[data.length - 1].date).getTime();
  const span = Math.max(1, t1 - t0);
  const kgs = data.map((d) => d.kg);
  const lo = Math.floor(Math.min(...kgs) - 0.5);
  const hi = Math.ceil(Math.max(...kgs) + 0.5);
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (d: string) => PAD.l + ((new Date(d).getTime() - t0) / span) * iw;
  const y = (v: number) => PAD.t + ih - ((v - lo) / (hi - lo)) * ih;
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(d.date).toFixed(1)},${y(d.kg).toFixed(1)}`).join('');
  const avg = data.map((d, i) => {
    const w = data.slice(Math.max(0, i - 6), i + 1);
    return { date: d.date, kg: w.reduce((a, b) => a + b.kg, 0) / w.length };
  });
  const trend = avg.map((d, i) => `${i ? 'L' : 'M'}${x(d.date).toFixed(1)},${y(d.kg).toFixed(1)}`).join('');
  const dots = data.map((d) => `<circle cx="${x(d.date).toFixed(1)}" cy="${y(d.kg).toFixed(1)}" r="2.5" fill="var(--protein)"/>`).join('');
  const ticks = [lo, (lo + hi) / 2, hi].map(
    (v) => `<text x="${PAD.l - 4}" y="${y(v) + 3}" text-anchor="end">${Math.round(v * 10) / 10}</text><line x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/>`,
  );
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Tendencia de peso">
    ${ticks.join('')}
    <path d="${line}" fill="none" stroke="var(--protein)" stroke-width="1.5" opacity=".5"/>
    <path d="${trend}" fill="none" stroke="var(--kcal)" stroke-width="2.5" stroke-linejoin="round"/>
    ${dots}
    <text x="${PAD.l}" y="${H - 6}">${fmtShort(data[0].date)}</text>
    <text x="${W - PAD.r}" y="${H - 6}" text-anchor="end">${fmtShort(data[data.length - 1].date)}</text>
  </svg>
  <p class="legend"><span class="dot" style="background:var(--protein)"></span>Registros <span class="dot" style="background:var(--kcal)"></span>Tendencia (media 7)</p>`;
}
