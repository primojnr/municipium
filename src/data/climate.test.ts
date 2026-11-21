import { describe, expect, it } from 'vitest';
import { compass, summarizeClimate } from './climate';
import { flowAccumulation } from './flow';
import { daylight, MID_MONTH_DAY, sunPosition, sunVector } from './sun';

const DEG = Math.PI / 180;

describe('sol', () => {
  it('no equinócio, ao meio-dia, a altura do sol é 90° menos a latitude', () => {
    const p = sunPosition(45, 80, 12);
    expect(p.altitude / DEG).toBeCloseTo(45, 0);
    expect(p.azimuth / DEG).toBeCloseTo(180, 0); // ao sul, no hemisfério norte
  });
  it('no hemisfério sul o sol do meio-dia fica ao norte', () => {
    const p = sunPosition(-23, MID_MONTH_DAY[5], 12);
    expect(Math.abs(((p.azimuth / DEG) + 360) % 360)).toBeLessThan(1);
  });
  it('de manhã o sol está a leste e o vetor aponta para leste', () => {
    const p = sunPosition(0, 80, 8);
    expect(p.azimuth / DEG).toBeGreaterThan(45);
    expect(p.azimuth / DEG).toBeLessThan(135);
    expect(sunVector(p)[0]).toBeGreaterThan(0.5);
  });
  it('dia de 12 horas no equador e noite polar no inverno do polo', () => {
    const d = daylight(0, 172);
    expect(d).not.toBe('dia');
    if (typeof d === 'object') expect(d.set - d.rise).toBeCloseTo(12, 0);
    expect(daylight(80, 355)).toBe('noite');
  });
});

describe('clima', () => {
  it('resume os dias em médias do mês', () => {
    const time: string[] = [], tmax: number[] = [], tmin: number[] = [], rain: number[] = [], wind: number[] = [], windDir: number[] = [];
    for (const year of [2020, 2021]) {
      for (let d = 1; d <= 31; d++) {
        time.push(`${year}-01-${String(d).padStart(2, '0')}`);
        tmax.push(30);
        tmin.push(20);
        rain.push(d === 10 ? 50 : 1);
        wind.push(10);
        windDir.push(d % 2 ? 80 : 100); // vem do leste
      }
    }
    const c = summarizeClimate({ time, tmax, tmin, rain, wind, windDir });
    expect(c.months[0].tmax).toBe(30);
    expect(c.months[0].rain).toBe(80);
    expect(c.months[0].heavyRain).toBe(50);
    expect(c.months[0].rainDays).toBe(31);
    expect(compass(c.months[0].windFrom)).toBe('L');
    expect(c.years).toBe(2);
  });
});

describe('escoamento', () => {
  it('a água desce a rampa e se junta embaixo', () => {
    const n = 5;
    const h = new Float32Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = (n - r) * 10 + Math.abs(c - 2);
    const acc = flowAccumulation(h, new Uint8Array(n * n), n);
    // a linha de baixo, no meio, recebe a maior parte
    expect(acc[4 * n + 2]).toBeGreaterThan(acc[0 * n + 2]);
    expect(Math.max(...acc)).toBe(acc[4 * n + 2]);
  });
});
