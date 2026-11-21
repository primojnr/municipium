// Clima mês a mês em dois gráficos pequenos com o mesmo eixo de meses (nunca dois eixos num gráfico só):
// temperatura (faixa entre mínima e máxima) e chuva (barras). Passar o mouse mostra o mês;
// clicar escolhe o mês da simulação.

import { useState } from 'react';
import type { Climate } from '../data/climate';

export const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const W = 304;
const H = 78;
const PAD_L = 26;
const COL = (W - PAD_L) / 12;
const WARM = '#c8553d';
const RAIN = '#3b7fb6';

const n0 = (v: number) => Math.round(v).toLocaleString('pt-BR').replace('-', '−');

function Columns({ selected, hover, onHover, onPick }: { selected: number; hover: number | null; onHover: (m: number | null) => void; onPick: (m: number) => void }) {
  return (
    <g>
      {MONTHS.map((_, m) => (
        <rect
          key={m}
          x={PAD_L + m * COL}
          y={0}
          width={COL}
          height={H}
          fill={m === selected ? 'rgba(17,19,18,0.07)' : m === hover ? 'rgba(17,19,18,0.035)' : 'transparent'}
          style={{ cursor: 'pointer' }}
          onMouseEnter={() => onHover(m)}
          onMouseLeave={() => onHover(null)}
          onClick={() => onPick(m)}
        />
      ))}
    </g>
  );
}

export function ClimateCharts({ c, month, onMonth }: { c: Climate; month: number; onMonth: (m: number) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const show = hover ?? month;
  const m = c.months[show];

  const lo = Math.floor(Math.min(...c.months.map((x) => x.tmin)) - 2);
  const hi = Math.ceil(Math.max(...c.months.map((x) => x.tmax)) + 2);
  const ty = (t: number) => 6 + (1 - (t - lo) / (hi - lo)) * (H - 12);
  const cx = (i: number) => PAD_L + (i + 0.5) * COL;
  const maxLine = c.months.map((x, i) => `${i ? 'L' : 'M'}${cx(i)},${ty(x.tmax)}`).join('');
  const minLine = c.months.map((x, i) => `${i ? 'L' : 'M'}${cx(i)},${ty(x.tmin)}`).join('');
  const band = `${maxLine}${[...c.months].reverse().map((x, j) => `L${cx(11 - j)},${ty(x.tmin)}`).join('')}Z`;

  const rmax = Math.max(10, ...c.months.map((x) => x.rain));
  const ry = (r: number) => H - 2 - (r / rmax) * (H - 10);
  const bw = COL - 6;

  return (
    <div className="climate-charts">
      <div className="readout mono">
        <strong>{MONTHS[show]}</strong> {n0(m.tmin)}° a {n0(m.tmax)}° · {n0(m.rain)} mm em {n0(m.rainDays)} dias
      </div>
      <figure>
        <figcaption className="label">Temperatura °C</figcaption>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Temperatura mínima e máxima de cada mês">
          <Columns selected={month} hover={hover} onHover={setHover} onPick={onMonth} />
          {lo < 0 && hi > 0 && <line x1={PAD_L} x2={W} y1={ty(0)} y2={ty(0)} stroke="rgba(17,19,18,0.25)" strokeDasharray="2 3" />}
          <path d={band} fill={WARM} opacity={0.14} pointerEvents="none" />
          <path d={maxLine} fill="none" stroke={WARM} strokeWidth={2} strokeLinejoin="round" pointerEvents="none" />
          <path d={minLine} fill="none" stroke={WARM} strokeWidth={2} strokeLinejoin="round" opacity={0.55} pointerEvents="none" />
          <circle cx={cx(show)} cy={ty(m.tmax)} r={4} fill={WARM} stroke="#fff" strokeWidth={2} pointerEvents="none" />
          <circle cx={cx(show)} cy={ty(m.tmin)} r={4} fill={WARM} stroke="#fff" strokeWidth={2} pointerEvents="none" />
          <text x={0} y={ty(hi - 2) + 4} className="axis">{n0(hi - 2)}°</text>
          <text x={0} y={ty(lo + 2) + 4} className="axis">{n0(lo + 2)}°</text>
        </svg>
      </figure>
      <figure>
        <figcaption className="label">Chuva mm por mês</figcaption>
        <svg viewBox={`0 0 ${W} ${H + 14}`} width="100%" role="img" aria-label="Chuva média de cada mês">
          <Columns selected={month} hover={hover} onHover={setHover} onPick={onMonth} />
          {c.months.map((x, i) => {
            const y = ry(x.rain), h = H - 2 - y;
            return h > 0 ? (
              <path
                key={i}
                pointerEvents="none"
                fill={RAIN}
                opacity={i === show ? 1 : 0.7}
                d={`M${cx(i) - bw / 2},${H - 2} V${y + Math.min(4, h)} Q${cx(i) - bw / 2},${y} ${cx(i) - bw / 2 + Math.min(4, h)},${y} H${cx(i) + bw / 2 - Math.min(4, h)} Q${cx(i) + bw / 2},${y} ${cx(i) + bw / 2},${y + Math.min(4, h)} V${H - 2} Z`}
              />
            ) : null;
          })}
          <line x1={PAD_L} x2={W} y1={H - 1.5} y2={H - 1.5} stroke="rgba(17,19,18,0.25)" />
          <text x={0} y={ry(rmax) + 4} className="axis">{n0(rmax)}</text>
          {MONTHS.map((name, i) => (
            <text key={name} x={cx(i)} y={H + 12} textAnchor="middle" className={`axis${i === month ? ' on' : ''}`}>
              {name[0]}
            </text>
          ))}
        </svg>
      </figure>
    </div>
  );
}
