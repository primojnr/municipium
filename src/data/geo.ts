// Geografia básica: conversão entre latitude/longitude e o plano local do município.

export interface LatLon {
  lat: number;
  lon: number;
}

/** Metros por grau de latitude e de longitude numa dada latitude (elipsoide WGS84, aproximação usual). */
export function metersPerDegree(lat: number): { lat: number; lon: number } {
  const phi = (lat * Math.PI) / 180;
  return {
    lat: 111132.954 - 559.822 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi),
    lon: 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi),
  };
}

/**
 * Plano local centrado no ponto escolhido, em metros.
 * x cresce para leste e z cresce para o sul, então o norte fica em -z
 * (a mesma convenção do Three.js com a câmera olhando para o norte).
 */
export class LocalFrame {
  readonly center: LatLon;
  private readonly mLat: number;
  private readonly mLon: number;

  constructor(center: LatLon) {
    this.center = center;
    const m = metersPerDegree(center.lat);
    this.mLat = m.lat;
    this.mLon = m.lon;
  }

  toLocal(p: LatLon): { x: number; z: number } {
    return {
      x: (p.lon - this.center.lon) * this.mLon,
      z: -(p.lat - this.center.lat) * this.mLat,
    };
  }

  toLatLon(x: number, z: number): LatLon {
    return { lat: this.center.lat - z / this.mLat, lon: this.center.lon + x / this.mLon };
  }

  /** Caixa geográfica (sul, oeste, norte, leste) de um quadrado de lado 2·half metros. */
  bounds(half: number): { south: number; west: number; north: number; east: number } {
    const nw = this.toLatLon(-half, -half);
    const se = this.toLatLon(half, half);
    return { south: se.lat, west: nw.lon, north: nw.lat, east: se.lon };
  }
}

/** Posição em pixels globais da projeção Web Mercator (blocos de 256 px), no nível de zoom dado. */
export function worldPixel(p: LatLon, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom * 256;
  const phi = (p.lat * Math.PI) / 180;
  return {
    x: ((p.lon + 180) / 360) * n,
    y: ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * n,
  };
}

/** Tamanho no chão de um pixel Web Mercator. */
export function metersPerPixel(lat: number, zoom: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}

/** Lê "lat, lon" como o Google Maps copia (aceita vírgula, espaço ou ponto e vírgula entre os dois). */
export function parseLatLon(text: string): LatLon | null {
  const nums = text.trim().match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length !== 2) return null;
  const lat = Number(nums[0]);
  const lon = Number(nums[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 84 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}
