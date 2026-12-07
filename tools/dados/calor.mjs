// Calor extremo e ondas de calor pela máxima diária do ERA5 (desde 2026-12-07, a pedido do dono, que achava que
// Maringá não sofria com ondas de calor: ela tem umas duas por ano). Só informam: os dias acima de 35 °C andam
// quase juntos com os dias acima de 32 °C, que já contam na nota (correlação de postos 0,92 nas 247).

/** Máxima a partir da qual o dia é de calor extremo, em °C. */
export const CALOR_EXTREMO = 35;
/** Dias seguidos de calor extremo que fazem uma onda de calor. */
export const DIAS_ONDA = 3;

/**
 * Dias de calor extremo e ondas de calor por ano, e a onda mais longa, a partir das datas e das máximas diárias.
 * Devolve { dias, ondas, maior, inicioMaior } (dias e ondas por ano; maior em dias; inicioMaior em AAAA-MM-DD).
 */
export function calorExtremo(datas, maximas) {
  const anos = maximas.length / 365.25;
  let dias = 0, ondas = 0, seguidos = 0, maior = 0, inicioMaior = null;
  for (let i = 0; i < maximas.length; i++) {
    const t = maximas[i];
    if (t != null && t >= CALOR_EXTREMO) {
      dias++;
      seguidos++;
      if (seguidos === DIAS_ONDA) ondas++;
      if (seguidos > maior) {
        maior = seguidos;
        inicioMaior = datas[i - seguidos + 1];
      }
    } else seguidos = 0;
  }
  return { dias: dias / anos, ondas: ondas / anos, maior, inicioMaior };
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** O aviso da onda mais longa: "A mais longa teve 7 dias seguidos, a partir de novembro de 2023." */
export function avisoOnda({ maior, inicioMaior }) {
  if (maior < DIAS_ONDA || !inicioMaior) return undefined;
  const [a, m] = inicioMaior.split('-');
  return `A mais longa teve ${maior} dias seguidos, a partir de ${MESES[Number(m) - 1]} de ${a}.`;
}
