// O mapa do Brasil das telas: a projeção (longitude encolhida pelo cosseno de 15°, o meio do país, para
// o Brasil não sair achatado) e o jeito de pôr um quadradinho por cidade no lugar dela sem que um esconda
// o outro: onde as cidades ficam muito juntas (a Grande São Paulo), os quadrados se afastam o mínimo que
// precisam, cada um pelo lado em que já estava mais longe do vizinho.

/** Encolhimento da longitude: cosseno de 15° de latitude. */
export const K_LON = Math.cos((15 * Math.PI) / 180);

/** Ponto do mapa (x para a direita, y para baixo) de uma longitude e latitude. */
export const projetar = (lon: number, lat: number): [number, number] => [lon * K_LON, -lat];

export interface Quadro {
  /** contorno do país como caminho SVG, já com a origem no canto de cima à esquerda */
  d: string;
  x0: number;
  y0: number;
  largura: number;
  altura: number;
}

/** O contorno do país (pares de longitude e latitude) no sistema do mapa. */
export function enquadrar(anel: [number, number][]): Quadro {
  const pts = anel.map(([lon, lat]) => projetar(lon, lat));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const largura = Math.max(...xs) - x0, altura = Math.max(...ys) - y0;
  const d = 'M' + pts.map(([x, y]) => `${(x - x0).toFixed(2)} ${(y - y0).toFixed(2)}`).join('L') + 'Z';
  return { d, x0, y0, largura, altura };
}

/**
 * Afasta quadrados de lado `lado` (centros em `pts`) até que nenhum par fique mais perto que `minimo` nos
 * dois eixos ao mesmo tempo. Cada par que se encosta se separa pelo eixo em que já estava mais longe (o
 * menor movimento possível), metade para cada lado. Devolve os centros novos, na mesma ordem.
 * Os pontos ficam numa grade de casas do tamanho de `minimo` (um par que se encosta está em casas vizinhas), e
 * cada rodada só olha os pares em que algum dos dois se mexeu na rodada anterior: com as 901 cidades, de
 * 2026-12-13, comparar todos com todos levava quase um segundo a cada aproximação do mapa.
 */
export function espalhar(pts: [number, number][], minimo: number, rodadas = 400): [number, number][] {
  const p = pts.map(([x, y]) => [x, y] as [number, number]);
  const n = p.length;
  const casaDe = (i: number) => Math.floor(p[i][0] / minimo) * 65536 + Math.floor(p[i][1] / minimo);
  const grade = new Map<number, number[]>();
  const casa = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    casa[i] = casaDe(i);
    const l = grade.get(casa[i]);
    if (l) l.push(i);
    else grade.set(casa[i], [i]);
  }
  const mudarDeCasa = (i: number) => {
    const k = casaDe(i);
    if (k === casa[i]) return;
    const velha = grade.get(casa[i])!;
    velha.splice(velha.indexOf(i), 1);
    const nova = grade.get(k);
    if (nova) nova.push(i);
    else grade.set(k, [i]);
    casa[i] = k;
  };
  let ativo = new Uint8Array(n).fill(1);
  const perto: number[] = [];
  for (let r = 0; r < rodadas; r++) {
    const mexeu = new Uint8Array(n);
    let algum = false;
    for (let i = 0; i < n; i++) {
      if (!ativo[i]) continue;
      perto.length = 0;
      const gx = Math.floor(p[i][0] / minimo), gy = Math.floor(p[i][1] / minimo);
      for (let ox = -1; ox <= 1; ox++)
        for (let oy = -1; oy <= 1; oy++) {
          const l = grade.get((gx + ox) * 65536 + gy + oy);
          // o par de dois ativos é olhado uma vez só, pelo de índice menor
          if (l) for (const j of l) if (j > i || (j < i && !ativo[j])) perto.push(j);
        }
      perto.sort((a, b) => a - b);
      for (const j of perto) {
        const [a, b] = i < j ? [i, j] : [j, i];
        const dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1];
        const ax = Math.abs(dx), ay = Math.abs(dy);
        if (ax >= minimo - 1e-9 || ay >= minimo - 1e-9) continue;
        // pontos no mesmo lugar: o de índice maior vai para a direita
        if (ax >= ay) {
          const o = (minimo - ax) / 2 * (dx < 0 ? -1 : 1);
          p[a][0] -= o;
          p[b][0] += o;
        } else {
          const o = (minimo - ay) / 2 * (dy < 0 ? -1 : 1);
          p[a][1] -= o;
          p[b][1] += o;
        }
        mexeu[a] = mexeu[b] = 1;
        algum = true;
        mudarDeCasa(a);
        mudarDeCasa(b);
      }
    }
    if (!algum) break;
    ativo = mexeu;
  }
  return p;
}
