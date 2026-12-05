import { describe, expect, it } from 'vitest';
import { compass, summarizeClimate } from './climate';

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

