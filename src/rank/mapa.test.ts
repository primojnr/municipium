import { describe, expect, it } from 'vitest';
import cidades from '../data/cidades.json';
import { espalhar, projetar } from './mapa';

describe('quadradinhos do mapa', () => {
  const lista = (cidades as unknown as { cidades: { lat: number; lon: number }[] }).cidades;
  const pts = lista.map((c) => projetar(c.lon, c.lat));
  const minimo = 0.42; // o mesmo de src/ui/Mapa.tsx
  const novos = espalhar(pts, minimo);

  it('nenhum par de quadrados fica encostado', () => {
    for (let i = 0; i < novos.length; i++)
      for (let j = i + 1; j < novos.length; j++) {
        const longe = Math.max(Math.abs(novos[i][0] - novos[j][0]), Math.abs(novos[i][1] - novos[j][1]));
        expect(longe).toBeGreaterThan(minimo - 1e-6);
      }
  });

  it('cada cidade fica perto de onde fica de verdade', () => {
    const desvios = novos.map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
    // em graus, mais ou menos: a Grande São Paulo é o pior caso; a metade das cidades anda menos de 25 km
    expect(Math.max(...desvios)).toBeLessThan(1.5);
    const sorted = [...desvios].sort((a, b) => a - b);
    expect(sorted[Math.floor(sorted.length / 2)]).toBeLessThan(0.25);
  });
});
