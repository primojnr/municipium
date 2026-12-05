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
 */
export function espalhar(pts: [number, number][], minimo: number, rodadas = 400): [number, number][] {
  const p = pts.map(([x, y]) => [x, y] as [number, number]);
  for (let r = 0; r < rodadas; r++) {
    let moveu = false;
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        const dx = p[j][0] - p[i][0], dy = p[j][1] - p[i][1];
        const ax = Math.abs(dx), ay = Math.abs(dy);
        if (ax >= minimo - 1e-9 || ay >= minimo - 1e-9) continue;
        moveu = true;
        // pontos no mesmo lugar: o de índice maior vai para a direita
        if (ax >= ay) {
          const o = (minimo - ax) / 2 * (dx < 0 ? -1 : 1);
          p[i][0] -= o;
          p[j][0] += o;
        } else {
          const o = (minimo - ay) / 2 * (dy < 0 ? -1 : 1);
          p[i][1] -= o;
          p[j][1] += o;
        }
      }
    }
    if (!moveu) break;
  }
  return p;
}
