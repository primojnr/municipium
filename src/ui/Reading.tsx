// Leitura do lugar: veredito, quatro números com ícone e só os alertas que mudam a partida.
// Alterna entre a área inicial e a área até onde a cidade pode crescer.

import { Droplets, LandPlot, Mountain, MoveVertical, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import type { SurveyState } from '../data/survey';
import { ICON_SMALL } from './icons';

// sinal de menos tipográfico, para não confundir com traço
const fmt = (v: number) => Math.round(v).toLocaleString('pt-BR').replace('-', '−');

function Metric({ icon: Icon, label, value, unit, hint }: { icon: LucideIcon; label: string; value: string; unit: string; hint: string }) {
  return (
    <div className={`metric${value.length > 7 ? ' long' : ''}`} title={hint}>
      <span className="label">
        <Icon {...ICON_SMALL} />
        {label}
      </span>
      <strong>
        {value}
        <small>{unit}</small>
      </strong>
    </div>
  );
}

export function Reading({ s }: { s: SurveyState }) {
  const [wide, setWide] = useState(false);
  if (s.error) return <p className="err">{s.error}</p>;
  if (!s.stats || !s.region) return null;
  const a = wide ? s.region : s.stats;
  const osm = s.detail?.waterSource === 'osm';
  // "sem rio" só vale depois que os rios do OpenStreetMap chegaram
  const alerts = a.notes.filter((n) => osm || !n.startsWith('Sem rio'));
  if (!osm) alerts.push('Mapa de rios não carregou');
  return (
    <div className={`reading v-${s.stats.verdict}`}>
      <div className="reading-head">
        <span className="verdict" title="Veredito da área inicial">{s.stats.title}</span>
        <div className="seg" role="group" aria-label="Área da leitura">
          <button type="button" aria-pressed={!wide} title="Área inicial: 5 km de diâmetro" onClick={() => setWide(false)}>
            Início
          </button>
          <button type="button" aria-pressed={wide} title="Até onde a cidade pode crescer: 30 km de diâmetro" onClick={() => setWide(true)}>
            Expansão
          </button>
        </div>
      </div>
      <div className="metrics">
        <Metric icon={Droplets} label="Água" value={fmt(a.water * 100)} unit="%" hint="Mar, rios e lagos" />
        <Metric icon={Mountain} label="Morro" value={fmt(a.steep * 100)} unit="%" hint="Terra firme com declividade de 30% ou mais: a lei não deixa lotear" />
        <Metric icon={LandPlot} label="Chão plano" value={fmt(a.flat * 100)} unit="%" hint="Declividade abaixo de 15%: bom para construir e plantar" />
        <Metric icon={MoveVertical} label="Altitude" value={`${fmt(a.minAlt)} a ${fmt(a.maxAlt)}`} unit="m" hint="Menor e maior altitude da terra firme" />
      </div>
      {alerts.length > 0 && (
        <ul className="alerts">
          {alerts.map((n) => (
            <li key={n}>
              <TriangleAlert {...ICON_SMALL} />
              {n}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
