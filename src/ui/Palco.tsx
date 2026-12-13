// O palco da tela inicial (2026-12-12, a pedido do dono: "uma tela inicial bem disruptiva", "como se fosse um
// mapa inclinado" e, no lugar de cada cidade, "um flash de luz que sai daquela cidade com a cor"). O mapa do
// Brasil deitado, em perspectiva; de cada cidade sai uma luz na cor da faixa da nota, mais alta quanto melhor a
// nota. Segue o tema: no escuro é noite e as luzes somam; no claro, o papel, e as luzes na cor da nota. Não se mexe com o mouse. As luzes pulsam seguindo o ranking: uma onda passa da 1ª à última, e
// cada cidade solta um facho quando a onda chega nela.
// Ao abrir o ranking ou o questionário com o mapa ligado, o palco encolhe até a caixa do mapa do painel
// (PainelMapa), o mapa se endireita e as luzes viram os quadradinhos; o último quadro é igual ao painel, que
// então aparece no lugar dele. Voltando, o caminho contrário. Desenhado num canvas; sem movimento para quem pede menos animação.

import { useLayoutEffect, useRef } from 'react';
import brasil from '../data/brasil.json';
import divisas from '../data/divisas.json';
import { projetar } from '../rank/mapa';
import { semMovimento } from './abrir';
import type { Comparacao } from './compare';
import { H, LADO, QUADRO, W, faixaDe, pontosBase, vistaDe } from './Mapa';

/** Quanto dura o voo entre a tela inicial e o painel, em milissegundos. */
export const VOO = 1100;
/** A onda que passa pelo ranking: quanto leva da 1ª à última e a pausa até a próxima. */
const ONDA = 7000;
const PAUSA = 2600;

type Caixa = { x: number; y: number; w: number; h: number };

/** Onde o mapa do painel está na tela: a caixa dele (com a borda), o desenho dentro da borda e o pedaço do
 * mapa à vista. */
interface Pouso { caixa: Caixa; svg: Caixa; vb: [number, number, number, number]; raio: number; borda: number }

function medirPouso(): Pouso | null {
  const svg = document.querySelector<SVGSVGElement>('.painel-mapa .mapa svg');
  if (!svg) return null;
  const vb = svg.viewBox.baseVal;
  const cs = getComputedStyle(svg);
  const r = svg.getBoundingClientRect();
  const borda = parseFloat(cs.borderTopWidth) || 0;
  return {
    caixa: { x: r.x, y: r.y, w: r.width, h: r.height },
    svg: { x: r.x + borda, y: r.y + borda, w: r.width - 2 * borda, h: r.height - 2 * borda },
    vb: [vb.x, vb.y, vb.width, vb.height],
    raio: parseFloat(cs.borderTopLeftRadius) || 0,
    borda,
  };
}

/** Como o mapa está posto na tela: o ponto do mapa (cx, cy) vai para (X0, Y0), s pixels por grau, deitado `tilt`. */
interface Pose { cx: number; cy: number; X0: number; Y0: number; s: number; tilt: number; giro: number }

/** O mapa deitado da tela inicial, conforme o tamanho da tela. */
function poseDeCasa(vw: number, vh: number, t: number): Pose {
  const estreito = vw < 640;
  const s = Math.min((vw * (estreito ? 1.04 : 1.06)) / W, (vh * (estreito ? 1.05 : 1.48)) / H);
  return {
    cx: W / 2 - 1,
    cy: H / 2 - 1,
    X0: vw * 0.52,
    Y0: vh * (estreito ? 0.44 : 0.56),
    s,
    tilt: ((estreito ? 48 : 57) * Math.PI) / 180,
    // um giro de leve, que respira devagar
    giro: ((-8 + 1.6 * Math.sin(t / 9000)) * Math.PI) / 180,
  };
}

/** O mapa reto, do jeito que o painel o mostra. */
function poseDoPainel(p: Pouso): Pose {
  const [vx, vy, vw, vh] = p.vb;
  const s = Math.min(p.svg.w / vw, p.svg.h / vh);
  return { cx: vx + vw / 2, cy: vy + vh / 2, X0: p.svg.x + p.svg.w / 2, Y0: p.svg.y + p.svg.h / 2, s, tilt: 0, giro: 0 };
}

const mistura = (a: number, b: number, u: number) => a + (b - a) * u;
const suave = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const entre = (u: number, a: number, b: number) => Math.min(Math.max((u - a) / (b - a), 0), 1);

/** Pontos do contorno e das divisas dos estados, no sistema do mapa. */
const CONTORNO = (brasil.anel as [number, number][]).map(([lon, lat]) => {
  const [x, y] = projetar(lon, lat);
  return [x - QUADRO.x0, y - QUADRO.y0] as const;
});
const ESTADOS = (divisas.linhas.estados as number[][][]).map((t) =>
  t.map(([lon, lat]) => {
    const [x, y] = projetar(lon, lat);
    return [x - QUADRO.x0, y - QUADRO.y0] as const;
  }),
);

/** Uma luz pronta para ser carimbada: o brilho redondo e o facho, na cor de cada faixa. O miolo é mais claro
 * só no escuro; no claro (sem --palco-nucleo) a luz é a própria cor. */
function sprites(cor: string, miolo: string) {
  const brilho = document.createElement('canvas');
  brilho.width = brilho.height = 64;
  const facho0 = document.createElement('canvas');
  // sem as cores (a folha de estilo ainda não chegou), a luz fica apagada em vez de quebrar a tela
  if (!cor) return { brilho, facho: facho0 };
  const nucleo = miolo || cor;
  const b = brilho.getContext('2d')!;
  const g = b.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, nucleo);
  g.addColorStop(0.12, cor);
  g.addColorStop(0.4, cor);
  g.addColorStop(1, 'transparent');
  b.fillStyle = g;
  b.globalAlpha = 1;
  b.fillRect(0, 0, 64, 64);
  // o meio da luz mais forte que a borda
  const borda = b.createRadialGradient(32, 32, 0, 32, 32, 32);
  borda.addColorStop(0, 'black');
  borda.addColorStop(0.35, 'rgb(0 0 0 / 0.55)');
  borda.addColorStop(1, 'transparent');
  b.globalCompositeOperation = 'destination-in';
  b.fillStyle = borda;
  b.fillRect(0, 0, 64, 64);

  const facho = document.createElement('canvas');
  facho.width = 16;
  facho.height = 256;
  const f = facho.getContext('2d')!;
  const v = f.createLinearGradient(0, 256, 0, 0);
  v.addColorStop(0, nucleo);
  v.addColorStop(0.06, cor);
  v.addColorStop(1, 'transparent');
  f.fillStyle = v;
  f.fillRect(0, 0, 16, 256);
  const lado = f.createLinearGradient(0, 0, 16, 0);
  lado.addColorStop(0, 'transparent');
  lado.addColorStop(0.5, 'black');
  lado.addColorStop(1, 'transparent');
  f.globalCompositeOperation = 'destination-in';
  f.fillStyle = lado;
  f.fillRect(0, 0, 16, 256);
  return { brilho, facho };
}

export function Palco({ cmp, modo, onFim }: {
  cmp: Comparacao;
  /** em casa (a tela inicial), indo para o painel ou voltando dele */
  modo: 'casa' | 'ida' | 'volta';
  onFim: () => void;
}) {
  const tela = useRef<HTMLCanvasElement>(null);
  // o laço de desenho lê sempre o estado mais novo sem recomeçar
  const atual = useRef({ cmp, modo, onFim });
  atual.current = { cmp, modo, onFim };
  const voo = useRef<{ modo: 'ida' | 'volta'; desde: number; pouso: Pouso | null; acabou: boolean } | null>(null);

  // o voo começa quando o modo muda (antes de a tela aparecer, para o primeiro quadro já ser o certo); o
  // painel é medido de novo a cada quadro
  useLayoutEffect(() => {
    if (modo === 'casa') voo.current = null;
    else voo.current = { modo, desde: performance.now(), pouso: medirPouso(), acabou: false };
  }, [modo]);

  useLayoutEffect(() => {
    const el = tela.current!;
    const ctx = el.getContext('2d')!;
    const parado = semMovimento();
    // as cores vêm dos tokens do tema; trocar o tema (o botão da inicial) lê tudo de novo
    const lerCores = () => {
      const cs = getComputedStyle(el);
      const cor = (n: string) => cs.getPropertyValue(n).trim();
      const nucleo = cor('--palco-nucleo');
      return {
        fundo: cor('--palco-fundo'),
        papel: cor('--color-paper'),
        papel2: cor('--color-paper-2'),
        tinta: cor('--color-ink'),
        regra: cor('--color-rule'),
        mistura: (cor('--palco-mistura') || 'source-over') as GlobalCompositeOperation,
        quadro: ['--color-tom-3', '--color-tom-2', '--color-tom-1', '--color-tom-0', '--color-tom-fim'].map(cor),
        luzes: [0, 1, 2, 3, 4].map((k) => sprites(cor(`--luz-${k}`), nucleo)),
      };
    };
    let C = lerCores();
    const tema = new MutationObserver(() => {
      C = lerCores();
      if (parado) desenhar(performance.now());
    });
    tema.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
    const comeco = performance.now();
    let quadro = 0;
    let dados: { de: Comparacao; cidades: { x: number; y: number; faixa: number; nota: number; onda: number; fase: number }[] } | null = null;

    const preparar = (c: Comparacao) => {
      if (dados?.de === c) return dados.cidades;
      const vista = vistaDe(c);
      const base = pontosBase(c.cidades);
      const finais = c.ordem.map((k) => c.resultados[k].final).filter((v): v is number => v !== null);
      const max = Math.max(...finais), min = Math.min(...finais);
      const lugar = new Map(c.ordem.map((k, i) => [k, i]));
      const cidades = c.cidades.map((ci, i) => {
        const k = String(ci.codigo);
        const f = c.resultados[k].final;
        return {
          x: base[i][0],
          y: base[i][1],
          faixa: faixaDe(vista, k),
          nota: f === null ? 0 : (f - min) / Math.max(max - min, 1e-9),
          onda: (lugar.get(k) ?? 0) / c.ordem.length,
          fase: (i * 2.399) % (Math.PI * 2),
        };
      });
      // as piores primeiro: as melhores ficam por cima (como no painel)
      cidades.sort((a, b) => b.onda - a.onda);
      dados = { de: c, cidades };
      return cidades;
    };

    const desenhar = (agora: number) => {
      const { cmp: c, modo: m } = atual.current;
      const vw = el.clientWidth, vh = el.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (el.width !== Math.round(vw * dpr) || el.height !== Math.round(vh * dpr)) {
        el.width = Math.round(vw * dpr);
        el.height = Math.round(vh * dpr);
      }
      const t = parado ? 0 : agora - comeco;

      // u = 1 em casa, 0 no painel
      let u = 1;
      const v = voo.current;
      let pouso: Pouso | null = null;
      if (v && m !== 'casa') {
        pouso = medirPouso() ?? v.pouso;
        // o quadro pode ter começado um pouco antes do voo: nunca abaixo de zero
        const p = Math.min(Math.max((agora - v.desde) / VOO, 0), 1);
        u = v.modo === 'ida' ? 1 - suave(p) : suave(p);
        if (p >= 1 && !v.acabou) {
          // o último quadro fica na tela até o painel aparecer no lugar dele
          v.acabou = true;
          window.setTimeout(() => atual.current.onFim(), 0);
        }
        if (!pouso) u = 1;
      }

      const casa = poseDeCasa(vw, vh, t);
      const reto = pouso ? poseDoPainel(pouso) : casa;
      const pose: Pose = {
        cx: mistura(reto.cx, casa.cx, u),
        cy: mistura(reto.cy, casa.cy, u),
        X0: mistura(reto.X0, casa.X0, u),
        Y0: mistura(reto.Y0, casa.Y0, u),
        s: reto.s * (casa.s / reto.s) ** u,
        tilt: casa.tilt * u,
        giro: casa.giro * u,
      };
      const foco = 2 * H * pose.s;
      const cosT = Math.cos(pose.tilt), sinT = Math.sin(pose.tilt);
      const cosG = Math.cos(pose.giro), sinG = Math.sin(pose.giro);
      /** Ponto (x, y) do mapa, a h graus acima do chão: posição na tela e o quanto a perspectiva aumenta. */
      const ver = (x: number, y: number, h = 0): [number, number, number] => {
        const dx = (x - pose.cx) * pose.s, dy = (y - pose.cy) * pose.s;
        const px = dx * cosG - dy * sinG, py = dx * sinG + dy * cosG;
        const hz = h * pose.s;
        const yy = py * cosT - hz * sinT;
        const zz = -py * sinT - hz * cosT;
        const k = foco / (foco + zz);
        return [pose.X0 + px * k, pose.Y0 + yy * k, k];
      };

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, vw, vh);

      // o fundo: a tela toda em casa, a caixa do mapa no fim do voo
      const alvo = pouso?.caixa ?? { x: 0, y: 0, w: vw, h: vh };
      const fundo = {
        x: mistura(alvo.x, 0, u),
        y: mistura(alvo.y, 0, u),
        w: mistura(alvo.w, vw, u),
        h: mistura(alvo.h, vh, u),
      };
      const raio = (pouso?.raio ?? 0) * (1 - u);
      ctx.beginPath();
      ctx.roundRect(fundo.x, fundo.y, fundo.w, fundo.h, raio);
      ctx.fillStyle = C.papel;
      ctx.fill();
      ctx.globalAlpha = u;
      ctx.fillStyle = C.fundo;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.clip();

      // o país
      const brilho = entre(u, 0.15, 0.75);
      ctx.beginPath();
      CONTORNO.forEach(([x, y], i) => {
        const [sx, sy] = ver(x, y);
        if (i) ctx.lineTo(sx, sy);
        else ctx.moveTo(sx, sy);
      });
      ctx.closePath();
      ctx.fillStyle = C.papel2;
      ctx.globalAlpha = mistura(1, 0.55, brilho);
      ctx.fill();
      ctx.strokeStyle = C.tinta;
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.globalAlpha = mistura(1, 0.5, brilho);
      ctx.stroke();
      // as divisas dos estados, bem de leve, só no palco
      if (brilho > 0) {
        ctx.beginPath();
        for (const trecho of ESTADOS) {
          trecho.forEach(([x, y], i) => {
            const [sx, sy] = ver(x, y);
            if (i) ctx.lineTo(sx, sy);
            else ctx.moveTo(sx, sy);
          });
        }
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.14 * brilho;
        ctx.stroke();
      }

      const cidades = preparar(c);
      // no escuro as luzes somam (onde há muitas cidades juntas, a luz fica mais branca); no claro, se cobrem
      if (brilho > 0) {
        ctx.globalCompositeOperation = C.mistura;
        const ciclo = ONDA + PAUSA;
        for (const ci of cidades) {
          let flash = 0;
          if (!parado) {
            let tau = (t % ciclo) - ci.onda * ONDA;
            if (tau < 0) tau += ciclo;
            flash = tau < 90 ? tau / 90 : Math.exp(-(tau - 90) / 950);
            // a primeira passada só começa depois que a tela aparece
            if (t < ci.onda * ONDA) flash = 0;
          }
          const respira = parado ? 1 : 0.86 + 0.14 * Math.sin(t / 1700 + ci.fase);
          const { brilho: sb, facho } = C.luzes[ci.faixa];
          const [bx, by, k] = ver(ci.x, ci.y);
          // o brilho no chão, achatado pela inclinação
          const r = (0.3 + 0.3 * ci.nota) * (1 + 1.2 * flash) * pose.s * k;
          ctx.globalAlpha = Math.min((0.2 + 0.3 * ci.nota + 0.65 * flash) * respira * brilho, 1);
          const achata = Math.max(cosT, 0.3);
          ctx.drawImage(sb, bx - r, by - r * achata, r * 2, r * 2 * achata);
          // o facho de luz, de pé sobre a cidade
          const alto = (0.15 + 0.8 * ci.nota * ci.nota) * 1.3 + flash * (1.4 + 4.6 * ci.nota);
          if (alto * sinT > 0.02) {
            const [tx, ty] = ver(ci.x, ci.y, alto);
            const comp = Math.hypot(tx - bx, ty - by);
            const larg = Math.max((0.1 + 0.12 * flash) * pose.s * k, 1);
            ctx.globalAlpha = Math.min((0.2 + 0.32 * ci.nota + 0.65 * flash) * respira * brilho, 1);
            ctx.save();
            ctx.translate(bx, by);
            ctx.rotate(Math.atan2(tx - bx, by - ty));
            ctx.drawImage(facho, -larg / 2, -comp, larg, comp);
            ctx.restore();
          }
        }
        ctx.globalCompositeOperation = 'source-over';
      }

      // os quadradinhos do painel, que crescem no fim do voo
      const q = 1 - entre(u, 0, 0.32);
      if (q > 0) {
        const lado = LADO * pose.s * q;
        ctx.lineWidth = 1;
        ctx.strokeStyle = C.tinta;
        ctx.globalAlpha = 1;
        for (const ci of cidades) {
          const [sx, sy] = ver(ci.x, ci.y);
          ctx.beginPath();
          ctx.roundRect(sx - lado / 2, sy - lado / 2, lado, lado, lado * 0.32);
          ctx.fillStyle = C.quadro[ci.faixa];
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();

      // a borda da caixa do mapa
      if (pouso && u < 1) {
        ctx.globalAlpha = 1 - u;
        ctx.strokeStyle = C.regra;
        ctx.lineWidth = pouso.borda;
        ctx.beginPath();
        const b = pouso.borda / 2;
        ctx.roundRect(fundo.x + b, fundo.y + b, fundo.w - pouso.borda, fundo.h - pouso.borda, Math.max(raio - b, 0));
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    };

    const laco = (agora: number) => {
      desenhar(agora);
      quadro = requestAnimationFrame(laco);
    };
    desenhar(performance.now());
    if (parado) {
      // sem movimento (e sem voo, que o App não começa): desenha quando a tela muda de tamanho
      const o = new ResizeObserver(() => desenhar(performance.now()));
      o.observe(el);
      return () => {
        o.disconnect();
        tema.disconnect();
      };
    }
    quadro = requestAnimationFrame(laco);
    return () => {
      cancelAnimationFrame(quadro);
      tema.disconnect();
    };
  }, []);

  return <canvas ref={tela} className={`palco${modo === 'casa' ? ' em-casa' : ''}`} aria-hidden="true" />;
}
