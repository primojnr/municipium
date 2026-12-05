// A comparação: o usuário adiciona de 2 a 4 cidades (botão de mais no ranking ou na tela da cidade) e
// elas aparecem numa bandeja no canto da tela, em qualquer tela, com o botão "Comparar". A comparação
// abre por cima: as cidades lado a lado, a nota de cada categoria e cada indicador, com a melhor de cada
// linha marcada. As notas continuam relativas ao grupo todo.

import { ChevronDown, ChevronUp, Columns3, Trash2, X } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { explicarConfianca } from '../rank/confidence';
import { CATEGORIAS, GRUPOS, coladaEm, hierarquia, mostrar } from '../rank/indicators';
import { DATA_DADOS, MAX_LADO_A_LADO, REGIOES, type Comparacao } from './compare';
import { ICONE_CATEGORIA } from './grupos';
import { ICON, ICON_SMALL } from './icons';
import { pontos, pontosFinal } from '../rank/cores';
import { faixaCidade, NAO_TEM, notaFinal, notaParcial, SEM_INFO, textoReferencia, tomDe } from './Ranking';

/** A bandeja do canto: as cidades escolhidas, o botão de tirar cada uma e o de comparar. */
export function Bandeja({ cmp, onComparar }: { cmp: Comparacao; onComparar: () => void }) {
  const codes = cmp.prefs.escolhidas;
  // começa recolhida (só o cabeçalho), para não cobrir a tela; abre quando uma cidade entra
  const [aberta, setAberta] = useState(false);
  // a última que entrou pisca uma vez
  const antes = useRef<string[]>(codes);
  const [nova, setNova] = useState<string | null>(null);
  useEffect(() => {
    const entrou = codes.find((c) => !antes.current.includes(c));
    antes.current = codes;
    if (entrou) {
      setNova(entrou);
      setAberta(true);
      const t = setTimeout(() => setNova(null), 900);
      return () => clearTimeout(t);
    }
  }, [codes]);

  if (!codes.length) return null;
  const n = codes.length;
  return (
    <aside className={`bandeja${aberta ? '' : ' fechada'}`} aria-label="Cidades na comparação">
      <header className="bandeja-cabeca">
        <Columns3 {...ICON} />
        <strong>Comparação</strong>
        <span className="bandeja-conta num">{n} de {MAX_LADO_A_LADO}</span>
        <span className="cresce" />
        {!aberta && n >= 2 && (
          <button type="button" className="btn btn-tinta pequeno" onClick={onComparar}>Comparar</button>
        )}
        <button type="button" className="btn-icone pequeno" title="Tirar todas" aria-label="Tirar todas" onClick={() => cmp.setEscolhidas([])}>
          <Trash2 {...ICON_SMALL} />
        </button>
        <button type="button" className="btn-icone pequeno" title={aberta ? 'Recolher' : 'Abrir'} aria-label={aberta ? 'Recolher' : 'Abrir'} aria-expanded={aberta} onClick={() => setAberta(!aberta)}>
          {aberta ? <ChevronDown {...ICON_SMALL} /> : <ChevronUp {...ICON_SMALL} />}
        </button>
      </header>
      {aberta && (
        <>
          <ul className="bandeja-lista">
            {codes.map((code) => {
              const c = cmp.cidades.find((x) => String(x.codigo) === code);
              if (!c) return null;
              const i = cmp.posicao[code] - 1;
              return (
                <li key={code} className={nova === code ? 'nova' : ''}>
                  <span className={`selo-pos faixa-${faixaCidade(cmp, code)} num`}>{i + 1}º</span>
                  <span className="bandeja-nome">{c.nome} <small>{c.uf}</small></span>
                  <button type="button" className="btn-icone pequeno" title={`Tirar ${c.nome}`} aria-label={`Tirar ${c.nome}`} onClick={() => cmp.escolher(code)}>
                    <X {...ICON_SMALL} />
                  </button>
                </li>
              );
            })}
          </ul>
          <button type="button" className="btn btn-tinta bandeja-ir" disabled={n < 2} onClick={onComparar}>
            <Columns3 {...ICON_SMALL} /> {n < 2 ? 'Adicione mais uma' : `Comparar as ${n}`}
          </button>
        </>
      )}
    </aside>
  );
}

/**
 * Entre as cidades mostradas, as que têm a maior nota na tela (de 0 a 100, cortada para baixo; empate de
 * todas não marca nenhuma). `final`: a nota final, que chega de 0 a 1000.
 */
function vencedoras(brutas: (number | null | undefined)[], final = false): Set<number> {
  const notas = brutas.map((n) => (n === null || n === undefined ? undefined : final ? pontosFinal(n) : pontos(n)));
  const vs = notas.filter((n): n is number => n !== undefined);
  if (vs.length < 2) return new Set();
  const top = Math.max(...vs);
  if (vs.every((n) => n === top)) return new Set();
  return new Set(notas.flatMap((n, i) => (n !== undefined && n > top - 1e-9 ? [i] : [])));
}

/** As cidades escolhidas lado a lado, por cima da tela. */
export function ComparacaoModal({ cmp, onClose, onCity }: {
  cmp: Comparacao;
  onClose: () => void;
  onCity: (code: string) => void;
}) {
  const codes = cmp.prefs.escolhidas;
  const cidades = cmp.ordem.filter((code) => codes.includes(code)).map((code) => cmp.cidades.find((c) => String(c.codigo) === code)!);
  const grupos = [
    ...CATEGORIAS.map((k, j) => ({ id: k.id as string, nome: k.nome, grupo: j === 0 || CATEGORIAS[j - 1].grupo !== k.grupo ? GRUPOS.find((g) => g.id === k.grupo)!.nome : null })),
    { id: 'info', nome: 'A cidade', grupo: null },
  ];
  const totais = vencedoras(cidades.map((c) => cmp.resultados[String(c.codigo)].final), true);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onClose]);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Comparação" onClick={(e) => e.stopPropagation()}>
        <header>
          <h1>Comparação</h1>
          <button type="button" className="btn-icone" title="Fechar" aria-label="Fechar" onClick={onClose}>
            <X {...ICON} />
          </button>
        </header>
        <div className="modal-body">
          <table className="compare">
            <thead>
              <tr>
                <th title={`Dados públicos baixados em ${DATA_DADOS.split('-').reverse().join('/')}`}>
                  Posição entre {cmp.ordem.length}
                </th>
                {cidades.map((c) => {
                  const i = cmp.posicao[String(c.codigo)] - 1;
                  return (
                    <th key={c.codigo}>
                      <button type="button" className="city-head" title={`Abrir ${c.nome}`} onClick={() => onCity(String(c.codigo))}>
                        <span className={`selo-pos faixa-${faixaCidade(cmp, String(c.codigo))} num`}>{i + 1}º</span>
                        <strong>{c.nome}</strong>
                        <em>{c.uf}</em>
                      </button>
                    </th>
                  );
                })}
              </tr>
              <tr className="total">
                <th>Nota</th>
                {cidades.map((c, k) => (
                  <td key={c.codigo} className={totais.has(k) ? 'win' : ''}>{notaFinal(cmp.resultados[String(c.codigo)].final)}</td>
                ))}
              </tr>
              <tr className="conf">
                <th title="Quanto dá para confiar na nota de cada cidade: quantos indicadores têm dado para ela e quão recentes são">Confiança</th>
                {cidades.map((c) => {
                  const k = cmp.confiancas[String(c.codigo)];
                  return <td key={c.codigo} title={k ? explicarConfianca(k) : ''}>{k ? `${Math.round(k.taxa * 100)}%` : ''}</td>;
                })}
              </tr>
            </thead>
            <tbody>
              {grupos.map((g) => {
                const lista = cmp.indicadores.filter((i) => i.categoria === g.id);
                const daNota = g.id !== 'info';
                const peso = cmp.prefs.pesos[g.id] ?? 1;
                const catWin = daNota ? vencedoras(cidades.map((c) => cmp.resultados[String(c.codigo)].categorias[g.id])) : new Set<number>();
                const Icone = ICONE_CATEGORIA[g.id];
                return (
                  <Fragment key={g.id}>
                    {g.grupo && (
                      <tr className="grupo">
                        <th colSpan={cidades.length + 1}>{g.grupo}</th>
                      </tr>
                    )}
                    <tr className={`cat${daNota && peso === 0 ? ' off' : ''}`}>
                      <th>
                        <span className="cat-name">{Icone && <Icone {...ICON_SMALL} />} {g.nome}</span>
                      </th>
                      {cidades.map((c, k) => {
                        const v = cmp.resultados[String(c.codigo)].categorias[g.id];
                        return (
                          <td key={c.codigo} className={catWin.has(k) ? 'win' : ''}>
                            {daNota && v !== undefined && <span className={`tom-num ${tomDe(v, cmp.cortes.categorias[g.id])}`}>{notaParcial(v)}</span>}
                          </td>
                        );
                      })}
                    </tr>
                    {lista.map((i) => {
                      const off = cmp.prefs.desligados.includes(i.id) || cmp.prefs.pesosInd[i.id] === 0;
                      const win = i.direcao !== 'info' ? vencedoras(cidades.map((c) => cmp.resultados[String(c.codigo)].indicadores[i.id])) : new Set<number>();
                      return (
                        <tr key={i.id} className={off ? 'off' : ''}>
                          <th title={`${i.dica}\n${i.direcao === 'maior' ? 'Quanto maior, melhor.' : i.direcao === 'menor' ? 'Quanto menor, melhor.' : 'Só informação, não entra na nota.'}`}>
                            <span>{i.nome}</span>
                            <small>{i.unidade}</small>
                          </th>
                          {cidades.map((c, k) => {
                            const v = i.valor(c);
                            const n = cmp.resultados[String(c.codigo)].indicadores[i.id];
                            const fora = i.fora?.(c);
                            // a porta: a cidade não tem a coisa (vale zero) ou a tem longe (a nota encolhe)
                            const p = i.porta?.(c);
                            const naoTem = p?.fator === 0;
                            const dica = v
                              ? `${v.fonte}${v.ano && !v.fonte.includes(v.ano) ? `, ${v.ano}` : ''}${v.obs ? `\n${v.obs}` : ''}${fora ? `\n${fora}` : ''}${n !== undefined ? `\nNota ${notaParcial(n)}. ${textoReferencia(i, v.v, cmp.refs[i.id]) ?? ''}` : ''}`
                              : naoTem ? '' : `Não há informação para ${c.nome}${i.direcao === 'info' ? '' : ': o item fica fora da conta dela'}`;
                            return (
                              <td
                                key={c.codigo}
                                className={win.has(k) ? 'win' : ''}
                                title={[dica, p?.texto].filter(Boolean).join('\n')}
                              >
                                {naoTem ? <span className="nao-tem">{NAO_TEM}</span> : v ? mostrar(i, v.v) : <span className="sem-info">{SEM_INFO}</span>}
                                {n !== undefined && <i className="barrinha"><b className={tomDe(n, cmp.cortes.indicadores[i.id])} style={{ width: `${n * 100}%` }} /></i>}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                    {g.id === 'info' && (
                      <>
                        <tr>
                          <th title="Mesorregião do IBGE"><span>Região</span></th>
                          {cidades.map((c) => (
                            <td key={c.codigo} className="text">{(c.regiao && REGIOES[String(c.regiao)]?.nome) || <span className="sem-info">{SEM_INFO}</span>}</td>
                          ))}
                        </tr>
                        <tr>
                          <th title="Regiões de Influência das Cidades (IBGE, 2018)"><span>Papel na rede urbana</span></th>
                          {cidades.map((c) => (
                            <td key={c.codigo} className="text">{hierarquia(c) ?? <span className="sem-info">{SEM_INFO}</span>}</td>
                          ))}
                        </tr>
                        <tr>
                          <th title="Arranjo populacional do IBGE: municípios vizinhos que funcionam como uma cidade só. Leitos, restaurantes e cultura contam a mancha inteira."><span>Mancha urbana</span></th>
                          {cidades.map((c) => (
                            <td key={c.codigo} className="text">
                              {c.arranjo ? (coladaEm(c) ? `Colada em ${coladaEm(c)}` : `Centro de ${c.arranjo.municipios} municípios`) : 'Sozinha'}
                            </td>
                          ))}
                        </tr>
                      </>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
