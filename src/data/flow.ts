// Por onde a chuva escorre: cada ponto manda a água para o vizinho mais baixo (8 direções),
// do mais alto para o mais baixo. O acumulado diz quanta área drena por ali; onde ele é grande,
// uma chuva forte vira enxurrada. Rios, lagos e mar recebem a água e param a conta.

export function flowAccumulation(h: Float32Array, water: Uint8Array, n: number): Float32Array {
  const acc = new Float32Array(n * n);
  const order: number[] = [];
  for (let i = 0; i < n * n; i++) {
    if (water[i]) continue;
    acc[i] = 1;
    order.push(i);
  }
  order.sort((a, b) => h[b] - h[a]);
  const D = Math.SQRT2;
  for (const i of order) {
    const r = Math.floor(i / n), c = i % n;
    let best = -1, drop = 0;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        const j = rr * n + cc;
        // queda por distância: a diagonal é mais longa
        const s = (h[i] - (water[j] ? Math.min(h[j], h[i] - 0.01) : h[j])) / (dr && dc ? D : 1);
        if (s > drop) {
          drop = s;
          best = j;
        }
      }
    }
    if (best >= 0) acc[best] += acc[i];
  }
  return acc;
}

/** Acumulado em 0..255 (escala logarítmica), linha 0 ao norte; água fica em zero. */
export function flowBytes(acc: Float32Array, water: Uint8Array): Uint8Array {
  let max = 1;
  for (let i = 0; i < acc.length; i++) if (!water[i]) max = Math.max(max, acc[i]);
  const k = 255 / Math.log(1 + max);
  const out = new Uint8Array(acc.length);
  for (let i = 0; i < acc.length; i++) out[i] = water[i] ? 0 : Math.round(Math.log(1 + acc[i]) * k);
  return out;
}

/** Engrossa os caminhos (máximo da vizinhança 3×3), para a enxurrada aparecer de longe. */
export function dilate(b: Uint8Array, n: number, passes = 1): Uint8Array {
  let src = b;
  for (let p = 0; p < passes; p++) {
    const out = new Uint8Array(src.length);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        let m = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = r + dr;
          if (rr < 0 || rr >= n) continue;
          for (let dc = -1; dc <= 1; dc++) {
            const cc = c + dc;
            if (cc >= 0 && cc < n && src[rr * n + cc] > m) m = src[rr * n + cc];
          }
        }
        out[r * n + c] = m;
      }
    }
    src = out;
  }
  return src;
}
