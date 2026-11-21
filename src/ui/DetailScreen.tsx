// Detalhes do local: o terreno em 3D, os dados do lugar (terreno e clima de dez anos) e uma barra
// para testar o sol ao longo do dia e do ano, uma chuva forte e o vento do mês.
// Se o jogador gostar, funda a cidade dali.

import { ChevronLeft, ChevronRight, CloudRain, LoaderCircle, Navigation2, Sun, Thermometer, Umbrella, Wind, ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { compass } from '../data/climate';
import { START_RADIUS } from '../data/place';
import { daylight, MID_MONTH_DAY, sunPosition, sunVector } from '../data/sun';
import type { SurveyState } from '../data/survey';
import { TerrainView } from '../render/TerrainView';
import { ClimateCharts, MONTHS } from './ClimateCharts';
import { ICON, ICON_SMALL } from './icons';
import { COLUMN_EDGE } from './layout';
import { Reading } from './Reading';

const n0 = (v: number) => Math.round(v).toLocaleString('pt-BR').replace('-', '−');
const clock = (h: number) => {
  const m = Math.round(h * 60) % (24 * 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};
/** Chuva (mm em um dia) que enche todos os caminhos da enxurrada. */
const RAIN_FULL = 150;

export function DetailScreen({ survey, title, onBack, onFound }: { survey: SurveyState; title: string; onBack: () => void; onFound: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<TerrainView | null>(null);
  const [month, setMonth] = useState(new Date().getMonth());
  const [hour, setHour] = useState(10);
  const [rainOn, setRainOn] = useState(false);
  const [rainMm, setRainMm] = useState<number | null>(null);
  const [windOn, setWindOn] = useState(false);
  const c = survey.climate;
  const mc = c?.months[month];
  const lat = survey.center.lat;
  const day = daylight(lat, MID_MONTH_DAY[month]);
  const mm = rainMm ?? Math.round(mc?.heavyRain ?? 50);

  useEffect(() => {
    if (!host.current) return;
    const v = new TerrainView(host.current);
    v.setInsetLeft(COLUMN_EDGE);
    view.current = v;
    return () => {
      v.dispose();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    view.current?.show(survey, START_RADIUS);
  }, [survey]);

  useEffect(() => {
    view.current?.setSun(sunVector(sunPosition(lat, MID_MONTH_DAY[month], hour)));
  }, [lat, month, hour]);

  useEffect(() => {
    view.current?.setRain(rainOn ? Math.min(1, mm / RAIN_FULL) : 0);
  }, [rainOn, mm]);

  useEffect(() => {
    view.current?.setWind(windOn && mc ? mc.windFrom : null, mc?.wind ?? 0);
  }, [windOn, mc]);

  // a chuva forte típica muda com o mês, a não ser que o jogador tenha mexido na barra
  useEffect(() => setRainMm(null), [month]);

  return (
    <div className="screen game">
      <div className="stage" ref={host} />
      <aside className="column glass">
        <header>
          <button type="button" className="icon" title="Voltar ao globo" aria-label="Voltar ao globo" onClick={onBack}>
            <ArrowLeft {...ICON} />
          </button>
          <h1>{title}</h1>
        </header>
        <div className="body">
          <section className="section">
            <h3 className="label">Terreno</h3>
            <Reading s={survey} />
          </section>
          <section className="section">
            <h3 className="label">Clima · média de {c?.years ?? 10} anos</h3>
            {c && mc ? (
              <>
                <div className="metrics three">
                  <div className="metric" title="Média das máximas e mínimas do ano">
                    <span className="label"><Thermometer {...ICON_SMALL} />Média</span>
                    <strong>{n0(c.tmean)}<small>°C</small></strong>
                  </div>
                  <div className="metric" title="Chuva somada do ano, na média">
                    <span className="label"><Umbrella {...ICON_SMALL} />Chuva</span>
                    <strong>{n0(c.rain)}<small>mm/ano</small></strong>
                  </div>
                  <div className="metric" title={`Vento predominante do ano: vem de ${compass(c.windFrom)}, ${n0(c.wind)} km/h em média`}>
                    <span className="label"><Wind {...ICON_SMALL} />Vento</span>
                    <strong className="wind">
                      <Navigation2 size={16} strokeWidth={2.2} style={{ transform: `rotate(${c.windFrom + 180}deg)` }} />
                      {compass(c.windFrom)}
                      <small>{n0(c.wind)} km/h</small>
                    </strong>
                  </div>
                </div>
                <ClimateCharts c={c} month={month} onMonth={setMonth} />
              </>
            ) : survey.climateFailed ? (
              <p className="err">O clima não carregou.</p>
            ) : (
              <p className="mono loading"><LoaderCircle {...ICON_SMALL} className="spin" /> Lendo dez anos de clima</p>
            )}
          </section>
        </div>
        <footer>
          <button type="button" className="primary wide" onClick={onFound}>
            Fundar aqui
          </button>
        </footer>
      </aside>

      <div className="dock" style={{ left: COLUMN_EDGE + 24 }}>
        <div className="glass dock-bar">
          <div className="dock-group" title="Mês da simulação">
            <button type="button" className="icon" aria-label="Mês anterior" onClick={() => setMonth((m) => (m + 11) % 12)}>
              <ChevronLeft {...ICON} />
            </button>
            <span className="dock-value month">{MONTHS[month]}</span>
            <button type="button" className="icon" aria-label="Próximo mês" onClick={() => setMonth((m) => (m + 1) % 12)}>
              <ChevronRight {...ICON} />
            </button>
          </div>
          <label className="dock-group" title="Hora solar (12:00 = sol mais alto)">
            <Sun {...ICON} />
            <input type="range" min={0} max={24} step={0.25} value={hour} onChange={(e) => setHour(Number(e.target.value))} />
            <span className="dock-value">{clock(hour)}</span>
            <span className="mono dock-note">
              {typeof day === 'object' ? `${clock(day.rise)}–${clock(day.set)}` : day === 'dia' ? 'sol o dia todo' : 'noite o dia todo'}
            </span>
          </label>
          <div className="dock-group" title={mc ? `Chuva forte típica de ${MONTHS[month].toLowerCase()}: ${n0(mc.heavyRain)} mm em um dia` : 'Chuva'}>
            <button type="button" className="icon" aria-pressed={rainOn} aria-label="Simular chuva" onClick={() => setRainOn((v) => !v)}>
              <CloudRain {...ICON} />
            </button>
            {rainOn && (
              <>
                <input type="range" min={5} max={RAIN_FULL} step={5} value={mm} onChange={(e) => setRainMm(Number(e.target.value))} />
                <span className="dock-value">{mm} mm</span>
              </>
            )}
          </div>
          <div className="dock-group" title={mc ? `Vento de ${MONTHS[month].toLowerCase()}` : 'Vento'}>
            <button type="button" className="icon" aria-pressed={windOn} aria-label="Mostrar o vento" disabled={!mc} onClick={() => setWindOn((v) => !v)}>
              <Wind {...ICON} />
            </button>
            {windOn && mc && (
              <span className="dock-value">
                {compass(mc.windFrom)} {n0(mc.wind)} km/h
              </span>
            )}
          </div>
        </div>
      </div>
      <footer className="credits">
        Relevo: Terrain Tiles (AWS) · Água: © colaboradores do OpenStreetMap, OpenFreeMap · Clima: ERA5 via Open-Meteo
      </footer>
    </div>
  );
}
