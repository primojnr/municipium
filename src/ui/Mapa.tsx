// O mapa do Brasil de verdade (malha do IBGE), com um quadradinho por cidade no lugar onde ela fica. A cor
// diz a faixa da nota (acima ou abaixo do comum no grupo, src/rank/cores.ts). Passar o mouse (ou o foco do teclado) faz o quadradinho da cidade mais perto
// crescer e mostrar a posição, o nome e a nota; clicar abre a cidade. Onde as cidades ficam muito juntas,
// os quadradinhos se afastam o mínimo para não se esconderem (src/rank/mapa.ts).
// Dá para aproximar (2, 4 e 8 vezes: botões, ou Ctrl + rodinha no ponto do mouse) e arrastar; perto, os
// quadradinhos ficam relativamente menores e voltam para mais perto do lugar real.
// MapaLocal é o mesmo mapa, pequeno, com o ponto de uma cidade só (a tela da cidade).

import { Minus, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import brasil from '../data/brasil.json';
import { enquadrar, espalhar, projetar } from '../rank/mapa';
import { abrirExpandindo } from './abrir';
import type { Comparacao } from './compare';
import { Divisas } from './Divisas';
import { ICON } from './icons';
import { faixaCidade } from './Ranking';

const QUADRO = enquadrar(brasil.anel as [number, number][]);
/** Lado do quadradinho e a distância mínima entre dois, em graus (o país tem uns 38 de largura). */
const LADO = 0.52;
const MINIMO = 0.42;
/** Até onde o mouse ainda pega a cidade mais perto. */
const ALCANCE = 1.4;
/** Degraus de aproximação do mapa. */
const ZOOMS = [1, 2, 4, 8];

const W = QUADRO.largura + 2, H = QUADRO.altura + 2;
/** A parte do mapa à vista: o degrau e o centro, sem sair das bordas. */
interface Vista { z: number; cx: number; cy: number }
const INTEIRO: Vista = { z: 1, cx: W / 2 - 1, cy: H / 2 - 1 };
const prender = ({ z, cx, cy }: Vista): Vista => ({
  z,
  cx: Math.min(Math.max(cx, -1 + W / z / 2), W - 1 - W / z / 2),
  cy: Math.min(Math.max(cy, -1 + H / z / 2), H - 1 - H / z / 2),
});
/** A aproximação fica guardada enquanto o app está aberto: voltar de uma cidade devolve o mapa como estava. */
let vistaGuardada = INTEIRO;

export function MapaCidades({ cmp, onCity }: { cmp: Comparacao; onCity: (code: string) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [foco, setFoco] = useState<string | null>(null);

  const [vista, setVista] = useState(vistaGuardada);
  const arrasto = useRef<{ x: number; y: number; vista: Vista; andou: boolean } | null>(null);
  const arrastou = useRef(false);
  useEffect(() => {
    vistaGuardada = vista;
  }, [vista]);
  // a largura do mapa na tela, para os nomes das divisas terem sempre o mesmo tamanho
  const [largura, setLargura] = useState(600);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const o = new ResizeObserver(() => setLargura(el.clientWidth || 600));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const { z } = vista;
  const vw = W / z, vh = H / z, vx = vista.cx - vw / 2, vy = vista.cy - vh / 2;
  // na tela o quadradinho cresce com a raiz do degrau, e o espaço entre eles cresce junto
  const escala = 1 / Math.sqrt(z);

  /** Muda de degrau mantendo no lugar o ponto (px, py) do mapa; sem ponto, o centro. */
  const aproximar = (passo: number, ponto?: DOMPoint) =>
    setVista((v) => {
      const novo = ZOOMS[Math.min(Math.max(ZOOMS.indexOf(v.z) + passo, 0), ZOOMS.length - 1)];
      if (novo === v.z) return v;
      const p = ponto ?? { x: v.cx, y: v.cy };
      return prender({ z: novo, cx: p.x + ((v.cx - p.x) * v.z) / novo, cy: p.y + ((v.cy - p.y) * v.z) / novo });
    });

  const noMapa = (x: number, y: number) => {
    const m = svg.current?.getScreenCTM();
    return m ? new DOMPoint(x, y).matrixTransform(m.inverse()) : undefined;
  };

  // Ctrl + rodinha (e a pinça do touchpad); a rodinha sozinha continua rolando a página
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    let ultima = 0;
    const rodar = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (e.timeStamp - ultima < 250) return;
      ultima = e.timeStamp;
      aproximar(e.deltaY < 0 ? 1 : -1, noMapa(e.clientX, e.clientY));
    };
    el.addEventListener('wheel', rodar, { passive: false });
    return () => el.removeEventListener('wheel', rodar);
  }, []);

  const pegar = (e: PointerEvent<SVGSVGElement>) => {
    arrastou.current = false;
    if (z === 1 || e.button !== 0) return;
    arrasto.current = { x: e.clientX, y: e.clientY, vista, andou: false };
  };
  const mover = (e: PointerEvent<SVGSVGElement>) => {
    const a = arrasto.current;
    if (!a) {
      if (e.pointerType === 'mouse') setFoco(maisPerto(e));
      return;
    }
    const dx = e.clientX - a.x, dy = e.clientY - a.y;
    if (!a.andou && Math.hypot(dx, dy) < 5) return;
    if (!a.andou) {
      a.andou = arrastou.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setFoco(null);
    }
    const porPixel = W / a.vista.z / e.currentTarget.getBoundingClientRect().width;
    setVista(prender({ z: a.vista.z, cx: a.vista.cx - dx * porPixel, cy: a.vista.cy - dy * porPixel }));
  };
  const soltar = () => {
    arrasto.current = null;
  };

  const pontos = useMemo(() => {
    const reais = cmp.cidades.map((c) => projetar(c.lon, c.lat));
    // de perto, nenhum encosta no outro
    const novos = espalhar(reais, z > 1 ? LADO * escala * 1.08 : MINIMO);
    return cmp.cidades.map((c, i) => ({ id: String(c.codigo), c, x: novos[i][0] - QUADRO.x0, y: novos[i][1] - QUADRO.y0 }));
  }, [cmp.cidades, escala, z]);
  const pos = useMemo(() => new Map(cmp.ordem.map((c, i) => [c, i])), [cmp.ordem]);
  // as piores primeiro: as melhores ficam por cima
  const desenho = useMemo(() => [...pontos].sort((a, b) => (pos.get(b.id) ?? 0) - (pos.get(a.id) ?? 0)), [pontos, pos]);

  const maisPerto = (e: MouseEvent<SVGSVGElement>) => {
    const p = noMapa(e.clientX, e.clientY);
    if (!p) return null;
    let melhor: string | null = null, dist = ALCANCE * escala;
    for (const q of pontos) {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < dist) {
        dist = d;
        melhor = q.id;
      }
    }
    return melhor;
  };

  /** Abre a cidade a partir da etiqueta dela (ou do quadradinho, se a etiqueta ainda não apareceu). */
  const abrir = (id: string) => {
    const etiqueta = svg.current?.parentElement?.querySelector(`.etiqueta[data-cidade="${id}"] .etiqueta-corpo`);
    const quadro = etiqueta ?? svg.current?.querySelector(`[data-cidade="${id}"]`);
    if (!quadro) return onCity(id);
    abrirExpandindo(quadro.getBoundingClientRect(), () => onCity(id));
  };

  const f = foco ? pontos.find((p) => p.id === foco) : undefined;
  const naVista = f && f.x >= vx && f.x <= vx + vw && f.y >= vy && f.y <= vy + vh;

  return (
    <div className="mapa">
      <svg
        ref={svg}
        viewBox={`${vx} ${vy} ${vw} ${vh}`}
        className={z > 1 ? 'perto' : undefined}
        role="group"
        aria-label={`Mapa do Brasil com ${cmp.cidades.length} cidades, cada uma no lugar onde fica, com a cor da faixa da nota`}
        onPointerDown={pegar}
        onPointerMove={mover}
        onPointerUp={soltar}
        onPointerCancel={soltar}
        onPointerLeave={() => setFoco(null)}
        onClick={(e) => {
          if (arrastou.current) return;
          const id = maisPerto(e);
          if (id) abrir(id);
        }}
      >
        <path className="mapa-pais" d={QUADRO.d} />
        <Divisas nivel={ZOOMS.indexOf(z)} x0={QUADRO.x0} y0={QUADRO.y0} porPixel={vw / largura} />
        {f && (
          <g className="mapa-mira" aria-hidden="true">
            <line x1={-1} x2={W - 1} y1={f.y} y2={f.y} />
            <line x1={f.x} x2={f.x} y1={-1} y2={H - 1} />
          </g>
        )}
        {desenho.map((p) => {
          const i = pos.get(p.id) ?? 0;
          const nota = cmp.resultados[p.id].final;
          return (
            <rect
              key={p.id}
              data-cidade={p.id}
              className={`cidade-q faixa-${faixaCidade(cmp, p.id)}${foco === p.id ? ' foco' : ''}`}
              x={p.x - (LADO * escala) / 2}
              y={p.y - (LADO * escala) / 2}
              width={LADO * escala}
              height={LADO * escala}
              rx={LADO * escala * 0.32}
              role="link"
              tabIndex={0}
              aria-label={`${i + 1}º, ${p.c.nome}, ${p.c.uf}: nota ${nota === null ? 'sem nota' : Math.round(nota)}`}
              onFocus={(e) => {
                setFoco(p.id);
                // pelo teclado, o mapa vai até a cidade que ficou fora da vista
                if (e.currentTarget.matches(':focus-visible') && (p.x < vx || p.x > vx + vw || p.y < vy || p.y > vy + vh))
                  setVista(prender({ z, cx: p.x, cy: p.y }));
              }}
              onBlur={() => setFoco(null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  abrir(p.id);
                }
              }}
            />
          );
        })}
      </svg>
      {f && naVista && <Etiqueta cmp={cmp} id={f.id} x={(f.x - vx) / vw} y={(f.y - vy) / vh} i={pos.get(f.id) ?? 0} />}
      <div className="mapa-zoom" role="group" aria-label="Aproximação do mapa">
        <button type="button" className="btn-icone" aria-label="Aproximar" title="Aproximar (ou Ctrl + rodinha do mouse)" disabled={z === ZOOMS[ZOOMS.length - 1]} onClick={() => aproximar(1)}>
          <Plus {...ICON} />
        </button>
        <button type="button" className="btn-icone" aria-label="Afastar" title="Afastar" disabled={z === 1} onClick={() => aproximar(-1)}>
          <Minus {...ICON} />
        </button>
      </div>
    </div>
  );
}

/** O quadradinho crescido: posição na cor da faixa, nome, UF e nota. Vira para dentro perto das bordas. */
function Etiqueta({ cmp, id, x, y, i }: { cmp: Comparacao; id: string; x: number; y: number; i: number }) {
  const c = cmp.cidades.find((k) => String(k.codigo) === id)!;
  const nota = cmp.resultados[id].final;
  return (
    <div
      key={id}
      data-cidade={id}
      className={`etiqueta faixa-${faixaCidade(cmp, id)}${x > 0.58 ? ' esq' : ''}${y > 0.8 ? ' cima' : ''}`}
      style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
      aria-hidden="true"
    >
      <div className="etiqueta-corpo">
        <span className="etiqueta-pos num">{i + 1}º</span>
        <span className="etiqueta-texto">
          <strong>{c.nome}</strong>
          <span>{c.uf}, nota <b className="num">{nota === null ? '–' : Math.round(nota)}</b></span>
        </span>
      </div>
    </div>
  );
}

/** O Brasil de verdade, pequeno, com um ponto onde fica a cidade (a tela da cidade). */
export function MapaLocal({ lat, lon, nome, faixa }: { lat: number; lon: number; nome: string; faixa: number }) {
  const [x, y] = projetar(lon, lat);
  const px = x - QUADRO.x0, py = y - QUADRO.y0;
  const w = QUADRO.largura, h = QUADRO.altura;
  return (
    <svg className="mapa-local" viewBox={`-1 -1 ${w + 2} ${h + 2}`} role="img" aria-label={`Onde fica ${nome} no Brasil`}>
      <path className="mapa-pais" d={QUADRO.d} />
      <g className="mapa-mira">
        <line x1={px} y1={-1} x2={px} y2={h + 1} />
        <line x1={-1} y1={py} x2={w + 1} y2={py} />
      </g>
      <rect className={`cidade-q faixa-${faixa}`} x={px - 0.9} y={py - 0.9} width={1.8} height={1.8} rx={0.55} />
    </svg>
  );
}
