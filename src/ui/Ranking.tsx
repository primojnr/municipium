// Indicadores de uma cidade numa categoria: valor, unidade, a nota em barra (na cor da faixa) e a dica
// com a fonte. E o tom de uma nota de 0 a 1, usado em todas as telas.

import { faixaNota, pontos, pontosFinal, type Cortes } from '../rank/cores';
import { formatar, mostrar, type Indicador } from '../rank/indicators';
import type { Comparacao } from './compare';

/** Texto de quando falta o dado de um indicador para a cidade (não se sabe). */
export const SEM_INFO = 'sem informação';
/** Texto de quando a cidade não tem a coisa medida (sem aeroporto, sem ônibus): o item vale zero. */
export const NAO_TEM = 'não tem';

/**
 * Tom de uma nota de 0 a 1 diante dos cortes do grupo (src/rank/cores.ts): quatro degraus, do verde-azulado
 * escuro (muito acima da média) ao laranja (muito abaixo).
 */
export const tomDe = (v: number | undefined, c: Cortes | undefined) => {
  const f = faixaNota(v, c);
  return f === undefined ? 'tom-sem' : `tom-${3 - f}`;
};

/** Faixa da nota final de uma cidade (0 = até 10% abaixo da maior nota, 4 = mais de 40%); sem nota, a de baixo. */
export const faixaCidade = (cmp: Comparacao, code: string) => faixaNota(cmp.resultados[code]?.final, cmp.cortes.final, true) ?? 4;

/** A nota final como aparece na tela: de 0 a 100, cortada para baixo; sem nota, um traço. */
export const notaFinal = (f: number | null | undefined) => (f === null || f === undefined ? '–' : String(pontosFinal(f)));
/** A nota de uma categoria ou indicador (de 0 a 1) como aparece na tela: de 0 a 100, cortada para baixo. */
export const notaParcial = (v: number | undefined) => (v === undefined ? '–' : String(pontos(v)));

/**
 * A referência do indicador (a média das 10% melhores do grupo, que vale 100) e, quando a cidade passa dela,
 * quantas vezes: a nota trava em 100, e a dica mostra a diferença.
 */
export function textoReferencia(i: Indicador, v: number, ref: number | undefined): string | null {
  if (i.direcao === 'info' || ref === undefined || ref <= 0) return null;
  const base = `Referência: ${formatar(ref, i.casas)} ${i.unidade} (média das 10% melhores do grupo, vale 100).`;
  const vezes = i.direcao === 'maior' ? v / ref : ref / Math.max(v, i.piso ?? 0);
  return vezes > 1.05 ? `${base} Esta cidade passa dela: ${formatar(vezes, 1)} vez a referência.` : base;
}

function dicaIndicador(i: Indicador, ano: string, fonte: string, obs?: string, ref?: string | null): string {
  const lado = i.direcao === 'maior' ? 'Quanto maior, melhor.' : i.direcao === 'menor' ? 'Quanto menor, melhor.' : 'Só informação, não entra na nota.';
  return [i.dica, lado, ref, obs,`Fonte: ${fonte}${ano && !fonte.includes(ano) ? `, ${ano}` : ''}.`].filter(Boolean).join('\n');
}

/**
 * Indicadores de uma categoria para uma cidade. `parte` escolhe os que dão nota ('nota') ou os que só
 * informam ('info'); sem ela, todos.
 */
export function IndicatorRows({ cmp, code, categoria, parte }: { cmp: Comparacao; code: string; categoria: string; parte?: 'nota' | 'info' }) {
  const c = cmp.cidades.find((x) => String(x.codigo) === code)!;
  const r = cmp.resultados[code];
  const lista = cmp.indicadores.filter(
    (i) => i.categoria === categoria && (!parte || (parte === 'info') === (i.direcao === 'info')),
  );
  return (
    <ul className="ind-rows">
      {lista.map((i) => {
        const v = i.valor(c);
        const n = r.indicadores[i.id];
        const off = cmp.prefs.desligados.includes(i.id) || cmp.prefs.pesosInd[i.id] === 0;
        // a porta: a cidade não tem a coisa (vale zero) ou a tem longe (a nota encolhe)
        const p = i.porta?.(c);
        const naoTem = p?.fator === 0;
        // o item que não se aplica à cidade (a colada e a metrópole): o número aparece, fora da conta
        const fora = i.fora?.(c);
        const dica = v
          ? dicaIndicador(i, v.ano, v.fonte, v.obs, textoReferencia(i, v.v, cmp.refs[i.id]))
          : `${i.dica}${naoTem ? '' : `\nNão há informação para esta cidade${i.direcao === 'info' ? '' : ': o item fica fora da conta dela'}.`}`;
        return (
          <li key={i.id} className={off ? 'off' : ''} title={fora ? `${dica}\n${fora}` : p ? `${dica}\n${p.texto}` : dica}>
            <span className="ind-name">{i.nome}</span>
            <span className="ind-val">
              {naoTem ? <span className="nao-tem">{NAO_TEM}</span> : v ? <>{mostrar(i, v.v)}<small>{i.unidade}</small></> : <span className="sem-info">{SEM_INFO}</span>}
            </span>
            {fora && <span className="ind-fora sem-info">Fora da conta</span>}
            {i.direcao !== 'info' && !fora && (v || naoTem) && (
              <i className="ind-bar" aria-label={n === undefined ? 'sem nota' : `nota ${notaParcial(n)}`}>
                <b style={{ width: `${(n ?? 0) * 100}%` }} className={tomDe(n, cmp.cortes.indicadores[i.id])} />
              </i>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Quantos indicadores de uma categoria só informam (para saber se a seção tem o que mostrar). */
export const temInfo = (cmp: Comparacao, categoria: string) =>
  cmp.indicadores.some((i) => i.categoria === categoria && i.direcao === 'info');
