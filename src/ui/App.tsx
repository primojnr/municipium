// Fluxo do jogo: tela inicial → globo (escolher o lugar) → jogo.
// O globo fica montado o tempo todo (gira no canto da tela inicial) e só pausa durante o jogo.

import { ArrowLeft, LoaderCircle, MousePointerClick } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LatLon } from '../data/geo';
import { nearName, type NearName } from '../data/geocode';
import { MAX_RADIUS, START_RADIUS } from '../data/place';
import { Survey, type SurveyState } from '../data/survey';
import { GlobeView } from '../render/GlobeView';
import { DetailScreen } from './DetailScreen';
import { GameScreen } from './GameScreen';
import { ICON } from './icons';
import { COLUMN_EDGE } from './layout';
import { Reading } from './Reading';

type Screen = 'title' | 'globe' | 'details' | 'game';


const coord = (p: LatLon) =>
  `${Math.abs(p.lat).toFixed(3).replace('.', ',')}° ${p.lat < 0 ? 'S' : 'N'} · ${Math.abs(p.lon).toFixed(3).replace('.', ',')}° ${p.lon < 0 ? 'O' : 'L'}`;


export function App() {
  const [screen, setScreen] = useState<Screen>('title');
  const globeHost = useRef<HTMLDivElement>(null);
  const globe = useRef<GlobeView | null>(null);
  const [globeMsg, setGlobeMsg] = useState<string | null>(null);
  const [point, setPoint] = useState<LatLon | null>(null);
  const [near, setNear] = useState<NearName | null>(null);
  const [survey, setSurvey] = useState<SurveyState | null>(null);
  const surveyRef = useRef<Survey | null>(null);
  const nameCtrl = useRef<AbortController | null>(null);
  const screenRef = useRef(screen);
  screenRef.current = screen;

  const pick = useCallback((p: LatLon) => {
    if (screenRef.current !== 'globe') return;
    setPoint(p);
    globe.current?.setPin(p, START_RADIUS, MAX_RADIUS);
    globe.current?.focus(p);
    surveyRef.current?.cancel();
    const s = new Survey(p, setSurvey);
    surveyRef.current = s;
    setSurvey(s.state);
    setNear(null);
    nameCtrl.current?.abort();
    const ctrl = new AbortController();
    nameCtrl.current = ctrl;
    nearName(p, ctrl.signal).then(
      (n) => !ctrl.signal.aborted && setNear(n),
      () => !ctrl.signal.aborted && setNear({ name: null, region: null }),
    );
  }, []);

  useEffect(() => {
    if (!globeHost.current) return;
    const g = new GlobeView(globeHost.current);
    g.onStatus = setGlobeMsg;
    g.onPick = pick;
    globe.current = g;
    return () => {
      g.dispose();
      globe.current = null;
    };
  }, [pick]);

  useEffect(() => {
    const onGlobe = screen === 'title' || screen === 'globe';
    globe.current?.setActive(onGlobe);
    if (onGlobe) globe.current?.setMode(screen === 'title' ? 'title' : 'pick', COLUMN_EDGE);
  }, [screen]);

  useEffect(() => () => surveyRef.current?.cancel(), []);

  const title = near?.name ? `Perto de ${near.name}` : 'Lugar sem nome';
  const ready = !!survey?.detail && !!survey?.horizon;

  return (
    <div className="app">
      <div className={`screen globe ${screen === 'title' || screen === 'globe' ? '' : 'hidden'}`}>
        <div className="stage" ref={globeHost} />
        {globeMsg && screen === 'globe' && <div className="chip glass">{globeMsg}</div>}
        <footer className="credits">
          Relevo: Terrain Tiles (AWS) · Mapa: © colaboradores do OpenStreetMap, OpenFreeMap, Nominatim
        </footer>
      </div>

      {screen === 'title' && (
        <div className="title-screen">
          <h1 className="mega">Municipium</h1>
          <button type="button" className="primary" onClick={() => setScreen('globe')}>
            Novo município
          </button>
        </div>
      )}

      {screen === 'globe' && (
        <aside className="column glass">
          <header>
            <button type="button" className="icon" title="Voltar ao início" aria-label="Voltar ao início" onClick={() => setScreen('title')}>
              <ArrowLeft {...ICON} />
            </button>
            <h1>Onde começar</h1>
          </header>
          <div className="body">
            {point && survey ? (
              <>
                <div className="place">
                  <h2>{near ? title : 'Procurando…'}</h2>
                  <div className="mono">
                    {near?.region ? `${near.region} · ` : ''}
                    {coord(point)}
                  </div>
                </div>
                <Reading s={survey} />
              </>
            ) : (
              <div className="empty">
                <MousePointerClick size={28} strokeWidth={1.5} />
                <p>Clique em um ponto do globo</p>
              </div>
            )}
          </div>
          {point && survey && (
            <footer>
              <button type="button" className="primary wide" disabled={!ready} onClick={() => setScreen('details')}>
                {ready ? 'Ver detalhes' : <><LoaderCircle {...ICON} className="spin" /> Lendo o terreno</>}
              </button>
            </footer>
          )}
        </aside>
      )}

      {screen === 'details' && survey && (
        <DetailScreen survey={survey} title={title} onBack={() => setScreen('globe')} onFound={() => setScreen('game')} />
      )}
      {screen === 'game' && survey && <GameScreen survey={survey} title={title} onBack={() => setScreen('details')} />}
    </div>
  );
}
