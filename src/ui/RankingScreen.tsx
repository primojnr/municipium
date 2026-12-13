// Ranking: a lista das cidades da melhor para a pior, só com o essencial (posição, nome, as doze categorias
// num tom cada e a nota). Desde 2026-12-12 o mapa fica ao lado, num painel (o botão Mapa mostra ou esconde): a
// linha em que o mouse está acende a cidade no mapa, e a busca e os filtros apagam as que saíram da lista. Com o
// mapa, a lista fica só com a posição, o nome e a nota (o dono: as categorias só no ranking completo, sem dois
// tamanhos de quadradinho). Sem o mapa, o ranking completo: as doze categorias e os pesos num painel à parte,
// cada categoria de 0 (fora da nota) a 3.
// Dá para procurar pelo nome, filtrar pela região do país e esconder as cidades coladas numa maior. Clicar numa cidade abre a tela dela; o botão
// de mais no fim da linha adiciona à comparação (a bandeja do canto).

import { Check, Link2, Map as MapaIcone, Plus, RotateCcw, Search, Sparkles, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { CATEGORIAS, coladaEm } from '../rank/indicators';
import { Creditos, Lugares, Topo } from './Comum';
import { MAX_LADO_A_LADO, type Comparacao } from './compare';
import { ICONE_CATEGORIA } from './grupos';
import { ICON, ICON_SMALL } from './icons';
import { PainelMapa, vistaDe } from './Mapa';
import { faixaCidade, notaFinal, notaParcial, tomDe } from './Ranking';

const PESO_MAX = 3;

/** Regiões do país pela UF. */
export const REGIAO_UF: Record<string, string> = {
  AC: 'Norte', AP: 'Norte', AM: 'Norte', PA: 'Norte', RO: 'Norte', RR: 'Norte', TO: 'Norte',
  AL: 'Nordeste', BA: 'Nordeste', CE: 'Nordeste', MA: 'Nordeste', PB: 'Nordeste', PE: 'Nordeste', PI: 'Nordeste', RN: 'Nordeste', SE: 'Nordeste',
  DF: 'Centro-Oeste', GO: 'Centro-Oeste', MT: 'Centro-Oeste', MS: 'Centro-Oeste',
  ES: 'Sudeste', MG: 'Sudeste', RJ: 'Sudeste', SP: 'Sudeste',
  PR: 'Sul', RS: 'Sul', SC: 'Sul',
};
const REGIOES_PAIS = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'];


const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();


/** Estado guardado na aba do navegador (sessionStorage): sobrevive a sair da tela e voltar. */
function useLembrado<T>(nome: string, inicial: T): [T, (v: T) => void] {
  const chave = `municipium:ranking:${nome}`;
  const [v, setV] = useState<T>(() => {
    try {
      const s = sessionStorage.getItem(chave);
      return s === null ? inicial : (JSON.parse(s) as T);
    } catch {
      return inicial;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(chave, JSON.stringify(v));
    } catch {
      /* sem armazenamento: fica só na memória */
    }
  }, [chave, v]);
  return [v, setV];
}

export function RankingScreen({ cmp, mapa, onMapa, onBack, onCity, onQuiz }: {
  cmp: Comparacao;
  /** o mapa ao lado, à vista ou não */
  mapa: boolean;
  onMapa: () => void;
  onBack: () => void;
  onCity: (code: string) => void;
  onQuiz: () => void;
}) {
  // a busca e os filtros ficam guardados na aba do navegador: ao voltar de uma cidade, a lista é a mesma
  const [busca, setBusca] = useLembrado('busca', '');
  const [regiao, setRegiao] = useLembrado<string | null>('regiao', null);
  // esconde as cidades coladas numa maior (Osasco, Niterói): o ranking fica só com os centros
  const [semColadas, setSemColadas] = useLembrado('semColadas', false);
  const idBusca = useId();
  const mudou = Object.values(cmp.prefs.pesos).some((p) => p !== 1) || Object.keys(cmp.prefs.pesosInd).length > 0 || cmp.prefs.desligados.length > 0;

  const linhas = useMemo(() => {
    const t = semAcento(busca.trim());
    return cmp.ordem
      .map((code) => ({ code, pos: cmp.posicao[code], c: cmp.cidades.find((x) => String(x.codigo) === code)! }))
      .filter(({ c }) => (!t || semAcento(c.nome).includes(t)) && (!regiao || REGIAO_UF[c.uf] === regiao) && !(semColadas && coladaEm(c)));
  }, [cmp.ordem, cmp.posicao, cmp.cidades, busca, regiao, semColadas]);
  // as cidades com a mesma nota na tela ficam juntas, com uma posição só (quatro com 78 são todas 1ª)
  const grupos = useMemo(() => {
    const gs: (typeof linhas)[] = [];
    for (const l of linhas) {
      const ult = gs[gs.length - 1];
      if (ult && ult[0].pos === l.pos) ult.push(l);
      else gs.push([l]);
    }
    return gs;
  }, [linhas]);
  // no mapa: a cidade da linha em que o mouse (ou o foco) está, e só as cidades que a lista mostra
  const [sobre, setSobre] = useState<string | null>(null);
  const filtrada = !!busca.trim() || !!regiao || semColadas;
  const acesas = useMemo(() => (filtrada ? new Set(linhas.map((l) => l.code)) : null), [filtrada, linhas]);
  const vista = useMemo(() => vistaDe(cmp), [cmp]);

  return (
    <div className="tela ranking">
      <Topo onBack={onBack} titulo="Ranking">
        <button type="button" className="btn" aria-pressed={mapa} title={mapa ? 'Esconder o mapa e ver o ranking completo, com os pesos' : 'Mostrar o mapa ao lado da lista'} onClick={onMapa}>
          <MapaIcone {...ICON_SMALL} /> Mapa
        </button>
        <button type="button" className="btn btn-cor" title="Qual combina comigo" onClick={onQuiz}>
          <Sparkles {...ICON_SMALL} /> Qual combina comigo
        </button>
      </Topo>

      <div className={`ranking-corpo${mapa ? ' com-mapa' : ''}`}>
        {!mapa && (
        <aside className="pesos" aria-labelledby="pesos-titulo">
          <div className="pesos-cabeca">
            <h2 id="pesos-titulo">O que pesa</h2>
            <button type="button" className="btn pequeno" disabled={!mudou} onClick={cmp.restaurar} title="Volta à nota padrão, a da cidade preparada para as pessoas e para o futuro">
              <RotateCcw {...ICON_SMALL} /> Padrão
            </button>
          </div>
          <p className="apoio">
            {cmp.prefs.perfil ? 'Pesos do seu questionário.' : 'A nota olha a cidade preparada para as pessoas: Chegar e Encontrar contam um pouco mais; Ganhar a vida e Respirar, um pouco menos. Aqui você muda cada categoria de 0 (fora) a 3; 1 é o padrão.'}
          </p>
          <ul className="pesos-lista">
            {CATEGORIAS.map((k) => {
              const Icone = ICONE_CATEGORIA[k.id];
              const w = cmp.prefs.pesos[k.id] ?? 1;
              return (
                <li key={k.id} className={w === 0 ? 'fora' : ''}>
                  <span className="pesos-nome" title={k.pergunta}>
                    <Icone {...ICON} /> {k.curto}
                  </span>
                  <span className="degraus" role="radiogroup" aria-label={`Peso de ${k.nome}`}>
                    {Array.from({ length: PESO_MAX + 1 }, (_, v) => (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={w === v}
                        aria-label={`${v}`}
                        title={v === 0 ? 'Fora da nota' : `Peso ${v}`}
                        className={v <= w && v > 0 ? 'cheio' : ''}
                        onClick={() => cmp.setPeso(k.id, v)}
                      >
                        {v === 0 ? <X size={13} strokeWidth={2.5} /> : null}
                      </button>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="pesos-lugares">
            <h3>Lugares que importam</h3>
            <p className="apoio">A distância até eles entra em Chegar.</p>
            <Lugares cmp={cmp} />
          </div>
        </aside>
        )}

        <section className="lista" aria-label="Cidades em ordem de nota">
          <div className="filtros">
            <label className="campo" htmlFor={idBusca}>
              <Search {...ICON} />
              <input id={idBusca} type="search" placeholder="Procurar cidade" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </label>
            <div className="chips" role="group" aria-label="Região do país">
              <button type="button" aria-pressed={!regiao} onClick={() => setRegiao(null)}>Todas</button>
              {REGIOES_PAIS.map((r) => (
                <button key={r} type="button" aria-pressed={regiao === r} onClick={() => setRegiao(regiao === r ? null : r)}>{r}</button>
              ))}
              <button
                type="button"
                className="chip-colada"
                aria-pressed={semColadas}
                title="Esconde as cidades coladas numa maior, como Osasco em São Paulo e Niterói no Rio (arranjos populacionais do IBGE). As posições não mudam."
                onClick={() => setSemColadas(!semColadas)}
              >
                <Link2 {...ICON_SMALL} /> Sem as coladas
              </button>
            </div>
          </div>

          <div className="linhas-cabeca" aria-hidden="true">
            <span>Posição</span>
            <span>Cidade</span>
            {!mapa && (
              <span className="faixa-cats">
                {CATEGORIAS.map((k) => {
                  const Icone = ICONE_CATEGORIA[k.id];
                  return <i key={k.id} title={k.nome}><Icone size={19} strokeWidth={1.9} /></i>;
                })}
              </span>
            )}
            <span>Nota</span>
            <span />
          </div>

          {linhas.length ? (
            <ol className="linhas" onMouseLeave={() => setSobre(null)}>
              {grupos.map((g) => (
              <li key={g[0].code} className={`grupo${g.length > 1 ? ' empate' : ''}`}>
                <span className={`grupo-pos faixa-${faixaCidade(cmp, g[0].code)}`} aria-hidden="true">
                  <span
                    className={`linha-pos selo-pos faixa-${faixaCidade(cmp, g[0].code)} num`}
                    title={g.length > 1 ? `${g.length} cidades com a mesma nota na tela: todas em ${g[0].pos}º. A diferença entre elas é de décimos.` : undefined}
                  >{g[0].pos}</span>
                </span>
                <ol className="grupo-linhas">
              {g.map(({ code, pos, c }) => {
                const r = cmp.resultados[code];
                const marcada = cmp.prefs.escolhidas.includes(code);
                const cheio = !marcada && cmp.prefs.escolhidas.length >= MAX_LADO_A_LADO;
                return (
                  <li key={code} onMouseEnter={() => setSobre(code)}>
                    <button type="button" className="linha" onClick={() => onCity(code)} onFocus={() => setSobre(code)} onBlur={() => setSobre(null)}>
                      <span className="linha-pos"><span className="visually-hidden">{pos}º</span></span>
                      <span className="linha-nome">
                        <strong>{c.nome}</strong>
                        <span>{c.uf}</span>
                        {coladaEm(c) && (
                          <span className="colada" title={`Colada em ${coladaEm(c)}: faz parte da mesma mancha urbana (arranjo populacional do IBGE)`}>
                            <Link2 {...ICON_SMALL} /><span className="visually-hidden">colada em {coladaEm(c)}</span>
                          </span>
                        )}
                      </span>
                      {!mapa && (
                        <span className="faixa-cats">
                          {CATEGORIAS.map((k) => {
                            const v = r.categorias[k.id];
                            return <i key={k.id} className={tomDe(v, cmp.cortes.categorias[k.id])} title={`${k.nome}: ${notaParcial(v)}`} />;
                          })}
                        </span>
                      )}
                      <span className="linha-nota num">{notaFinal(r.final)}</span>
                    </button>
                    <button
                      type="button"
                      className={`btn-icone marcar${marcada ? ' marcada' : ''}`}
                      aria-pressed={marcada}
                      disabled={cheio}
                      title={marcada ? `Tirar ${c.nome} da comparação` : cheio ? `Já há ${MAX_LADO_A_LADO} cidades na comparação` : `Adicionar ${c.nome} à comparação`}
                      aria-label={marcada ? `Tirar ${c.nome} da comparação` : `Adicionar ${c.nome} à comparação`}
                      onClick={() => cmp.escolher(code)}
                    >
                      {marcada ? <Check {...ICON} /> : <Plus {...ICON} />}
                    </button>
                  </li>
                );
              })}
                </ol>
              </li>
              ))}
            </ol>
          ) : (
            <p className="vazio">
              Nenhuma cidade com esse nome{regiao ? ` no ${regiao}` : ''}.{' '}
              <button type="button" className="link" onClick={() => { setBusca(''); setRegiao(null); setSemColadas(false); }}>Limpar a busca</button>
            </p>
          )}

          {!mapa && (
            <p className="apoio legenda-tons">
              Os quadradinhos são as doze categorias, quatro de cada grupo, na ordem do painel de pesos. A cor compara com a média das cidades em cada categoria: verde-escuro é muito acima da média, laranja é muito abaixo.
            </p>
          )}
        </section>

        {/* o mapa vem depois da lista na ordem do teclado; na tela larga fica à direita, na estreita em cima */}
        {mapa && <PainelMapa cmp={cmp} vista={vista} onCity={onCity} destaque={sobre} acesas={acesas} />}
      </div>

      <Creditos />
    </div>
  );
}
