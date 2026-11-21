// Posição do sol para uma latitude, um dia do ano e uma hora solar (12 h = sol mais alto).
// Fórmulas simples de astronomia (erro de menos de um grau), bastam para luz e sombra no terreno.

const RAD = Math.PI / 180;

/** Dia do ano no meio de cada mês. */
export const MID_MONTH_DAY = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349];

export const declination = (day: number) => 23.44 * RAD * Math.sin((2 * Math.PI * (284 + day)) / 365);

export interface SunPosition {
  /** Altura sobre o horizonte (rad); negativa à noite. */
  altitude: number;
  /** Azimute (rad), 0 = norte, π/2 = leste. */
  azimuth: number;
}

export function sunPosition(latDeg: number, day: number, solarHour: number): SunPosition {
  const phi = latDeg * RAD, dec = declination(day), h = (solarHour - 12) * 15 * RAD;
  const sinAlt = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(h);
  const altitude = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  // azimute contado do sul, depois passado para "a partir do norte"
  const fromSouth = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { altitude, azimuth: (fromSouth + Math.PI + 2 * Math.PI) % (2 * Math.PI) };
}

/** Nascer e pôr do sol em hora solar; null quando é dia ou noite o tempo todo. */
export function daylight(latDeg: number, day: number): { rise: number; set: number } | 'dia' | 'noite' {
  const c = -Math.tan(latDeg * RAD) * Math.tan(declination(day));
  if (c <= -1) return 'dia';
  if (c >= 1) return 'noite';
  const h0 = Math.acos(c) / (15 * RAD);
  return { rise: 12 - h0, set: 12 + h0 };
}

/** Direção do sol no plano local (x leste, y para cima, z sul), unitária. */
export function sunVector(p: SunPosition): [number, number, number] {
  const c = Math.cos(p.altitude);
  return [Math.sin(p.azimuth) * c, Math.sin(p.altitude), -Math.cos(p.azimuth) * c];
}
