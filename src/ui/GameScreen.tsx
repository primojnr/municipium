// Tela do jogo: o terreno da área inicial com o horizonte em volta.
// Por enquanto só o chão; ruas, lotes e o tempo entram nos próximos marcos.

import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { START_RADIUS } from '../data/place';
import type { SurveyState } from '../data/survey';
import { TerrainView } from '../render/TerrainView';
import { ICON } from './icons';
import { COLUMN_EDGE } from './layout';

export function GameScreen({ survey, title, onBack }: { survey: SurveyState; title: string; onBack: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<TerrainView | null>(null);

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

  return (
    <div className="screen game">
      <div className="stage" ref={host} />
      <aside className="column fit glass">
        <header>
          <button type="button" className="icon" title="Voltar aos detalhes do local" aria-label="Voltar aos detalhes do local" onClick={onBack}>
            <ArrowLeft {...ICON} />
          </button>
          <h1>{title}</h1>
        </header>
      </aside>
      <footer className="credits">Relevo: Terrain Tiles (AWS) · Água: © colaboradores do OpenStreetMap, OpenFreeMap</footer>
    </div>
  );
}
