// Distâncias.

export interface Ponto {
  lat: number;
  lon: number;
}

/** Distância em linha reta (grande círculo), em km. */
export function distanciaKm(a: Ponto, b: Ponto): number {
  const R = 6371;
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
