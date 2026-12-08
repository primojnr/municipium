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

// ---------------------------------------------------------------- ar seco
// Desde 2026-12-08, a pedido do dono, que achava Respirar vazio só com a PM2,5 e os dias confortáveis. O ar seco
// irrita os olhos, o nariz e a garganta e piora a asma; a Defesa Civil e o INMET dão alerta abaixo de 30% de
// umidade. Não anda junto com a poluição nem com os dias confortáveis (correlação de postos 0,07 e 0,18 nas 247):
// Brasília tem 348 dias confortáveis e 56 de ar seco.

/** Umidade da hora mais quente abaixo da qual o dia é de ar seco, em %. */
export const AR_SECO = 30;

/** Pressão de vapor de saturação (hPa) a t °C, fórmula de Magnus (as mesmas constantes do ponto de orvalho). */
const saturacao = (t) => 6.112 * Math.exp((17.62 * t) / (243.12 + t));

/**
 * Dias de ar seco por ano e o trecho seco mais longo. O ERA5 diário do Open-Meteo dá a máxima, a mínima e a umidade
 * média do dia; a umidade da hora mais quente sai do ponto de orvalho do dia (pela temperatura e a umidade médias)
 * contra a máxima. Como o orvalho costuma cair à tarde na seca, a conta tende a contar ar seco de menos.
 * Devolve { dias, maior, inicioMaior } (dias por ano; maior em dias seguidos; inicioMaior em AAAA-MM-DD).
 */
export function arSeco(datas, maximas, minimas, umidades) {
  let secos = 0, validos = 0, seguidos = 0, maior = 0, inicioMaior = null;
  for (let i = 0; i < datas.length; i++) {
    const tx = maximas[i], tn = minimas[i], ur = umidades[i];
    if (tx == null || tn == null || ur == null || ur <= 0) { seguidos = 0; continue; }
    validos++;
    const t = (tx + tn) / 2, g = Math.log(ur / 100) + (17.62 * t) / (243.12 + t);
    const orvalho = (243.12 * g) / (17.62 - g);
    const urTarde = (100 * saturacao(orvalho)) / saturacao(tx);
    if (urTarde < AR_SECO) {
      secos++;
      seguidos++;
      if (seguidos > maior) { maior = seguidos; inicioMaior = datas[i - seguidos + 1]; }
    } else seguidos = 0;
  }
  return validos ? { dias: (secos / validos) * 365, maior, inicioMaior } : null;
}

/** O aviso do trecho seco mais longo, quando passa de uma semana. */
export function avisoSeco({ maior, inicioMaior }) {
  if (maior < 7 || !inicioMaior) return undefined;
  const [a, m] = inicioMaior.split('-');
  return `O trecho mais longo teve ${maior} dias seguidos, a partir de ${MESES[Number(m) - 1]} de ${a}.`;
}
