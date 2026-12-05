// As divisas que aparecem conforme o mapa se aproxima: regiões do país, depois os estados (com a sigla) e por
// fim as mesorregiões (com o nome bem claro). A divisa do nível de cima fica mais forte. Ficam embaixo dos
// quadradinhos; o nome que não cabe na área, ou que cairia em cima de outro, não é escrito.

import { useMemo } from 'react';
import divisas from '../data/divisas.json';
import { projetar } from '../rank/mapa';

interface Area { nome?: string; lon: number; lat: number; largura: number }

/** Tamanho dos nomes na tela, em pixels (o mapa os converte para as suas medidas). */
const LETRA = { estados: 13, mesos: 11 };

export function Divisas({ nivel, x0, y0, porPixel }: { nivel: number; x0: number; y0: number; porPixel: number }) {
  const caminhos = useMemo(() => {
    // cada trecho de fronteira é desenhado uma vez só, no grupo do nível mais alto que ele separa
    const caminho = (trechos: number[][][]) =>
      trechos
        .map((t) => 'M' + t.map(([lon, lat]) => {
          const [x, y] = projetar(lon, lat);
          return `${(x - x0).toFixed(3)} ${(y - y0).toFixed(3)}`;
        }).join('L'))
        .join('');
    const { regioes, estados, mesos } = divisas.linhas;
    return { regioes: caminho(regioes), estados: caminho(estados), mesos: caminho(mesos) };
  }, [x0, y0]);

  const nomes = useMemo(() => {
    if (nivel < 2) return [];
    const tipo = nivel === 2 ? 'estados' : 'mesos';
    const letra = LETRA[tipo] * porPixel;
    const postos: { x: number; y: number; meia: number }[] = [];
    // as áreas maiores escolhem lugar primeiro
    return [...(divisas[tipo] as Area[])]
      .sort((a, b) => b.largura - a.largura)
      .flatMap((a) => {
        const [px, py] = projetar(a.lon, a.lat);
        const x = px - x0, y = py - y0;
        const meia = ((a.nome ?? '').length * letra * 0.55) / 2;
        if (tipo === 'mesos' && meia * 2 > a.largura * 1.1) return [];
        if (postos.some((p) => Math.abs(p.x - x) < p.meia + meia && Math.abs(p.y - y) < letra * 1.2)) return [];
        postos.push({ x, y, meia });
        return [{ nome: a.nome!, x, y, letra }];
      });
  }, [nivel, porPixel, x0, y0]);

  if (nivel < 1) return null;
  return (
    <g className="mapa-divisas" aria-hidden="true">
      {nivel >= 3 && <path className="fina" d={caminhos.mesos} />}
      {nivel >= 2 && <path className={nivel === 2 ? 'media' : 'forte'} d={caminhos.estados} />}
      <path className={nivel === 1 ? 'media' : 'forte'} d={caminhos.regioes} />
      {nomes.map((n) => (
        <text key={n.nome} className={nivel === 2 ? 'uf' : 'meso'} x={n.x} y={n.y} style={{ fontSize: n.letra }}>
          {n.nome}
        </text>
      ))}
    </g>
  );
}
