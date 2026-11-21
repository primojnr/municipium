// Tela do jogo. Depois de fundar, o lugar escolhido é a cidade: nada de voltar ao globo nem de "perto
// de". Menu no canto de cima à esquerda, estado da cidade à direita, barra de ações embaixo no meio;
// o que está sendo feito (a rua em traçado) aparece num cartão logo acima da barra.

import { Eraser, Hand, LandPlot, LogOut, Menu, Play, Route, Spline, Square, TriangleAlert, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { START_RADIUS } from '../data/place';
import type { SurveyState } from '../data/survey';
import { TerrainView } from '../render/TerrainView';
import { checkDraft, snapPoint, type DraftCheck } from '../sim/draft';
import { dist, smoothPath, type Pt } from '../sim/geometry';
import { generateLots, type Lot } from '../sim/lots';
import { CURVE_RADIUS, Network, STREET_KINDS, STREET_NAME, STREET_WIDTH, type StreetKind } from '../sim/network';
import { occupancy } from '../sim/occupancy';
import { ICON, ICON_SMALL } from './icons';

type Tool = 'navegar' | 'vias' | 'demolir';

const n0 = (v: number, d = 0) => v.toLocaleString('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d });
/** Distância de "pegar" uma rua ou um ponto, em pixels de tela. */
const SNAP_PX = 14;
/** Nome curto de cada via na barra. */
const SHORT: Record<StreetKind, string> = { terra: 'Terra', pedra: 'Paralelepípedo', rua: 'Asfalto', avenida: 'Avenida' };

/** Caminho de verdade da rua: os pontos clicados com as quinas arredondadas. */
const pathOf = (pts: Pt[], kind: StreetKind) => smoothPath(pts, CURVE_RADIUS[kind]);

export function GameScreen({ survey, onExit }: { survey: SurveyState; onExit: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<TerrainView | null>(null);
  const net = useRef(new Network());
  const lots = useRef<Lot[]>([]);
  const [tool, setTool] = useState<Tool>('vias');
  // vila nova: rua de paralelepípedo
  const [kind, setKind] = useState<StreetKind>('pedra');
  const [draft, setDraft] = useState<Pt[]>([]);
  const [version, setVersion] = useState(0);
  const [menu, setMenu] = useState<'fechado' | 'aberto' | 'sair'>('fechado');
  // o que os ouvintes do terreno precisam ler sem recriar a cena
  const live = useRef({ tool, kind, draft });
  live.current = { tool, kind, draft };

  /** Recalcula os lotes e redesenha a cidade. */
  const rebuild = useCallback(() => {
    const g = view.current?.ground;
    if (!g) return;
    lots.current = generateLots(net.current, g, START_RADIUS);
    view.current?.city.setCity(net.current, lots.current, g);
    // onde a cidade chegou, a mata sai
    view.current?.forest.show(occupancy(net.current, lots.current));
    setVersion((v) => v + 1);
  }, []);

  /** Desenha o traçado com o ponto do mouse como próximo ponto provisório. */
  const drawOverlay = useCallback((cursor: Pt | null) => {
    const v = view.current, g = v?.ground;
    if (!v || !g) return;
    const { tool: t, kind: k, draft: d } = live.current;
    const mpp = v.metersPerPixel(cursor);
    const r = SNAP_PX * mpp;
    if (t === 'vias') {
      const snap = cursor ? snapPoint(cursor, net.current, r, d) : null;
      const pts = pathOf(snap && d.length ? [...d, snap.p] : d, k);
      const c = pts.length >= 2 ? checkDraft(pts, net.current, g, START_RADIUS) : null;
      v.city.setOverlay(g, pts.length >= 2 ? { pts, width: STREET_WIDTH[k], bad: c!.bad } : null, snap && { ...snap, r: 5 * mpp }, null);
      v.setCursor('crosshair');
    } else if (t === 'demolir') {
      const e = cursor ? net.current.edgeAt(cursor, 3 * mpp) : null;
      const hl = e
        ? [...net.current.edges.values()]
            .filter((x) => x.street === e.street)
            .map((x) => ({ a: net.current.node(x.a), b: net.current.node(x.b), width: net.current.width(x) }))
        : null;
      v.city.setOverlay(g, null, null, hl);
      v.setCursor(e ? 'pointer' : 'default');
    } else {
      v.city.setOverlay(g, null, null, null);
      v.setCursor('grab');
    }
  }, []);

  const finish = useCallback(() => {
    const g = view.current?.ground;
    const d = live.current.draft;
    if (!g || d.length < 2) return;
    const path = pathOf(d, live.current.kind);
    if (checkDraft(path, net.current, g, START_RADIUS).blocks.length) return;
    net.current.addStreet(path, live.current.kind);
    setDraft([]);
    rebuild();
  }, [rebuild]);

  const cancel = useCallback(() => setDraft([]), []);

  useEffect(() => {
    if (!host.current) return;
    const v = new TerrainView(host.current);
    // começa perto do chão, no meio da área inicial
    v.startDistance = 0.45;
    view.current = v;
    v.onGroundMove = (p) => drawOverlay(p);
    v.onGroundDouble = () => finish();
    v.onGroundClick = (p) => {
      const { tool: t, draft: d } = live.current;
      if (!v.ground) return;
      if (t === 'vias') {
        const s = snapPoint(p, net.current, SNAP_PX * v.metersPerPixel(p), d).p;
        // o segundo clique do duplo clique cai no mesmo lugar: não vira ponto
        if (d.length && dist(d[d.length - 1], s) < 2) return;
        setDraft([...d, s]);
      } else if (t === 'demolir') {
        const e = net.current.edgeAt(p, 3 * v.metersPerPixel(p));
        if (!e) return;
        net.current.removeStreet(e.street);
        rebuild();
        drawOverlay(p);
      }
    };
    return () => {
      v.dispose();
      view.current = null;
    };
  }, [drawOverlay, finish, rebuild]);

  useEffect(() => {
    view.current?.show(survey, START_RADIUS);
    rebuild();
  }, [survey, rebuild]);

  // redesenha o traçado quando muda a ferramenta, o tipo de via ou os pontos
  useEffect(() => drawOverlay(null), [tool, kind, draft, drawOverlay]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (live.current.draft.length) cancel();
        else setMenu((m) => (m === 'fechado' ? 'aberto' : 'fechado'));
      } else if (e.key === 'Enter') finish();
      else if (e.key === 'Backspace' && live.current.draft.length) {
        e.preventDefault();
        setDraft((d) => d.slice(0, -1));
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [cancel, finish]);

  const pick = (t: Tool) => {
    setTool(t);
    if (t !== 'vias') cancel();
  };

  // conferência do traçado: muda com os pontos, o tipo de via e a rede
  const check = useMemo<DraftCheck | null>(() => {
    const g = view.current?.ground;
    return g && draft.length >= 2 ? checkDraft(pathOf(draft, kind), net.current, g, START_RADIUS) : null;
  }, [draft, kind, version]);

  const km = net.current.length() / 1000;
  const lotArea = lots.current.reduce((s, l) => s + l.area, 0) / 10000;

  return (
    <div className="screen game">
      <div className="stage" ref={host} />

      {/* menu */}
      <div className="hud-menu">
        <button type="button" className="icon glass" aria-label="Menu" title="Menu (Esc)" aria-pressed={menu !== 'fechado'} onClick={() => setMenu((m) => (m === 'fechado' ? 'aberto' : 'fechado'))}>
          <Menu {...ICON} />
        </button>
        {menu !== 'fechado' && (
          <div className="menu-pop glass">
            {menu === 'aberto' ? (
              <>
                <button type="button" onClick={() => setMenu('fechado')}>
                  <Play {...ICON_SMALL} />Continuar
                </button>
                <button type="button" onClick={() => setMenu('sair')}>
                  <LogOut {...ICON_SMALL} />Sair para o início
                </button>
              </>
            ) : (
              <>
                <p className="label">Sair sem salvar?</p>
                <button type="button" className="primary" onClick={onExit}>Sair</button>
                <button type="button" onClick={() => setMenu('aberto')}>Voltar</button>
              </>
            )}
          </div>
        )}
      </div>

      {/* estado da cidade */}
      <div className="hud-state glass">
        <div className="stat" title="Comprimento de todas as vias abertas">
          <Route {...ICON_SMALL} />
          <strong>{n0(km, 1)}</strong>
          <span>km de vias</span>
        </div>
        <div className="stat" title="Lotes vagos, à espera de quem construa">
          <LandPlot {...ICON_SMALL} />
          <strong>{n0(lots.current.length)}</strong>
          <span>lotes</span>
        </div>
        <div className="stat" title="Área somada dos lotes">
          <Square {...ICON_SMALL} />
          <strong>{n0(lotArea, 1)}</strong>
          <span>ha loteados</span>
        </div>
      </div>

      {/* barra de ações */}
      <div className="action-dock">
        {tool === 'vias' && check && (
          <div className="action-card glass">
            <div className="action-card-head">
              <h3 className="label">{STREET_NAME[kind]}</h3>
              <span className="mono">{n0(check.length)} m · rampa {n0(check.maxGrade * 100)}%</span>
            </div>
            {(check.blocks.length > 0 || check.warnings.length > 0) && (
              <ul className="alerts">
                {check.blocks.map((b) => (
                  <li key={b}><TriangleAlert {...ICON_SMALL} />{b}</li>
                ))}
                {check.warnings.map((w) => (
                  <li key={w} className="warn"><TriangleAlert {...ICON_SMALL} />{w}</li>
                ))}
              </ul>
            )}
            <div className="action-card-foot">
              <button type="button" className="icon" title="Desfazer o último ponto (Backspace)" aria-label="Desfazer ponto" onClick={() => setDraft((d) => d.slice(0, -1))}>
                <Undo2 {...ICON} />
              </button>
              <button type="button" className="icon" title="Cancelar o traçado (Esc)" aria-label="Cancelar traçado" onClick={cancel}>
                <X {...ICON} />
              </button>
              <button type="button" className="primary" disabled={check.blocks.length > 0} onClick={finish} title="Ou duplo clique, ou Enter">
                Abrir
              </button>
            </div>
          </div>
        )}
        {tool === 'vias' && !check && (
          <p className="action-hint glass">{net.current.empty ? 'Clique no terreno para começar' : 'Comece em cima de uma rua ou cruze uma'}</p>
        )}
        {tool === 'vias' && (
          <div className="action-sub glass" role="group" aria-label="Tipo de via">
            {STREET_KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} title={`${STREET_NAME[k]}: caixa de ${STREET_WIDTH[k]} m`} onClick={() => setKind(k)}>
                <span className={`swatch swatch-${k}`} />
                {SHORT[k]}
              </button>
            ))}
          </div>
        )}
        <div className="action-bar glass">
          <button type="button" aria-pressed={tool === 'navegar'} title={'Olhar\nWASD ou setas: andar · Q e E: girar · roda: aproximar'} onClick={() => pick('navegar')}>
            <Hand {...ICON} />
            <span>Olhar</span>
          </button>
          <button type="button" aria-pressed={tool === 'vias'} title={'Vias\nClique para pôr pontos; duplo clique ou Enter para abrir'} onClick={() => pick('vias')}>
            <Spline {...ICON} />
            <span>Vias</span>
          </button>
          <button type="button" aria-pressed={tool === 'demolir'} title="Demolir uma via" onClick={() => pick('demolir')}>
            <Eraser {...ICON} />
            <span>Demolir</span>
          </button>
        </div>
      </div>
      <footer className="credits">Relevo: Terrain Tiles (AWS) · Mapa: © colaboradores do OpenStreetMap, OpenFreeMap</footer>
    </div>
  );
}
