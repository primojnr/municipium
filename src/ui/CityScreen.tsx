// Uma cidade em tela cheia. No alto: o nome, os fatos básicos (cada um com ícone), a nota com a posição e
// a confiança, e o mapinha de onde ela fica (com o link para o OpenStreetMap). Depois as doze categorias,
// os diferenciais e a região. O detalhe (cada indicador, o clima mês a mês, o resto) fica em
// abas, para a tela não virar uma parede de números.

import {
  Ban, Check, ExternalLink, Landmark, Link2, LoaderCircle, Luggage, MapPinned, Mountain, Navigation2, Plus, ShieldQuestion,
  Thermometer, Umbrella, Users, Waves, Wind,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { compass, fetchClimate, type Climate } from '../data/climate';
import { explicarConfianca } from '../rank/confidence';
import { CATEGORIAS, coladaEm, formatar, GRUPOS, hierarquia, INDICADORES, mostrar, selos, type Cidade } from '../rank/indicators';
import { ClimateCharts } from './ClimateCharts';
import { Creditos, Topo } from './Comum';
import { MAX_LADO_A_LADO, REGIOES, type Comparacao } from './compare';
import { ICONE_CATEGORIA } from './grupos';
import { ICON, ICON_SMALL } from './icons';
import { MapaLocal } from './Mapa';
import { Diferenciais, Regiao } from './Profile';
import { faixaCidade, IndicatorRows, notaFinal, notaParcial, SEM_INFO, temInfo, tomDe } from './Ranking';

const n0 = (v: number) => Math.round(v).toLocaleString('pt-BR').replace('-', '−');

/**
 * Cidade turística: o turismo saiu da nota (para quem mora, muito visitante é também preço de temporada e
 * cidade cheia) e virou aviso. Aparece quando a cidade está no primeiro décimo do grupo em visitantes do
 * Brasil, visitantes estrangeiros ou empregos em hospedagem; a dica traz os números.
 */
function turistica(cidade: Cidade, todas: Cidade[]): string | null {
  const ids = ['visitas', 'turistasEstrangeiros', 'hospedagem'];
  const linhas: string[] = [];
  let destaque = false;
  for (const id of ids) {
    const i = INDICADORES.find((x) => x.id === id)!;
    const v = i.valor(cidade);
    if (!v) continue;
    const valores = todas.map((c) => i.valor(c)?.v).filter((x): x is number => x !== undefined).sort((a, b) => b - a);
    const corte = valores[Math.max(0, Math.ceil(valores.length / 10) - 1)];
    if (v.v >= corte) destaque = true;
    linhas.push(`${i.nome}: ${mostrar(i, v.v)} ${i.unidade} (${valores.indexOf(v.v) + 1}ª de ${valores.length})`);
  }
  return destaque
    ? `Cidade turística: está entre as que mais recebem visitantes para o tamanho dela. Fica fora da nota: para quem mora, turismo é também preço de visitante e temporada cheia.\n${linhas.join('\n')}\nFonte: Ministério do Turismo, Mapa do Turismo Brasileiro.`
    : null;
}

/** As abas do detalhe: os três grupos de categorias e duas que só informam. */
const ABAS = [
  ...GRUPOS.map((g) => ({ id: g.id as string, nome: g.nome })),
  { id: 'clima', nome: 'Clima' },
  { id: 'info', nome: 'Para saber' },
];

/** As colunas das notas por categoria, uma por grupo. */
const COLUNAS: string[][] = [['rua'], ['basico'], ['protecao']];

type Fato = { icone: typeof Users; rotulo: string; valor: string; dica: string };

/** Os indicadores de uma seção que só informa, em cartões com o número grande. */
function Cartoes({ cmp, code, categoria }: { cmp: Comparacao; code: string; categoria: string }) {
  // só os que não dão nota: os que dão aparecem nas linhas com a barra
  const cidade = cmp.cidades.find((x) => String(x.codigo) === code)!;
  return (
    <ul className="cartoes">
      {cmp.indicadores.filter((i) => i.categoria === categoria && i.direcao === 'info').map((i) => {
        const d = i.valor(cidade);
        return (
          <li key={i.id} className="cartao" title={d ? `${i.dica}\nFonte: ${d.fonte}${d.ano && !d.fonte.includes(d.ano) ? `, ${d.ano}` : ''}.${d.obs ? `\n${d.obs}` : ''}` : `${i.dica}\nNão há informação para esta cidade.`}>
            <span className="cartao-nome">{i.nome}</span>
            {d ? (
              <strong className="num">{mostrar(i, d.v)} <small>{i.unidade}</small></strong>
            ) : (
              <span className="sem-info">{SEM_INFO}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function CityScreen({ cmp, code, onBack }: {
  cmp: Comparacao;
  code: string;
  onBack: () => void;
}) {
  const cidade = cmp.cidades.find((x) => String(x.codigo) === code)!;
  const r = cmp.resultados[code];
  const k = cmp.confiancas[code];
  const pos = cmp.posicao[code];
  // quantas dividem a posição com ela (mesma nota na tela)
  const empate = cmp.ordem.filter((x) => cmp.posicao[x] === pos).length;
  const turismo = turistica(cidade, cmp.cidades);
  const faltas = selos(cidade);
  const regiao = cidade.regiao ? REGIOES[String(cidade.regiao)] : undefined;
  const v = (id: string) => {
    const d = cidade.valores[id];
    return d && typeof d.v === 'number' ? d.v : null;
  };
  const [aba, setAba] = useState('rua');
  const escolhida = cmp.prefs.escolhidas.includes(code);
  const cheio = !escolhida && cmp.prefs.escolhidas.length >= MAX_LADO_A_LADO;

  // o clima mês a mês vem do Open-Meteo na hora (é leve: só o ponto da sede), quando a aba abre
  const [clima, setClima] = useState<Climate | null | 'falhou'>(null);
  useEffect(() => {
    if (aba !== 'clima') return;
    let saiu = false;
    fetchClimate({ lat: cidade.lat, lon: cidade.lon }).then(
      (c) => !saiu && setClima(c),
      () => !saiu && setClima('falhou'),
    );
    return () => {
      saiu = true;
    };
  }, [aba, cidade.lat, cidade.lon]);
  const [mes, setMes] = useState(new Date().getMonth());

  // quando o cabeçalho da cidade sai de vista, a posição, o nome e a nota passam para o topo
  const cabeca = useRef<HTMLElement>(null);
  const [rolou, setRolou] = useState(false);
  useEffect(() => {
    const el = cabeca.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => setRolou(!e.isIntersecting && e.boundingClientRect.top < 0), { rootMargin: '-80px 0px 0px 0px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [code]);

  // outra cidade na mesma tela: volta para a primeira aba e para o alto
  useEffect(() => {
    setAba('rua');
    setClima(null);
    window.scrollTo(0, 0);
  }, [code]);

  const pop = v('pop');
  const hier = hierarquia(cidade);
  const alt = v('altitude'), mar = v('marKm');
  const fatos: Fato[] = [];
  if (pop !== null) fatos.push({ icone: Users, rotulo: 'População', valor: `${formatar(pop, 0)} hab.`, dica: 'Censo 2022' });
  if (hier) fatos.push({ icone: Landmark, rotulo: 'Papel na rede urbana', valor: hier, dica: 'Regiões de Influência das Cidades (IBGE, 2018)' });
  const colada = coladaEm(cidade), arr = cidade.arranjo;
  if (arr) {
    const conta = 'Leitos, restaurantes e cultura contam a mancha inteira: quem mora numa usa o que há na outra.';
    fatos.push(colada
      ? { icone: Link2, rotulo: 'Mancha urbana', valor: `Colada em ${colada}`, dica: `Faz parte do arranjo populacional de ${colada} (IBGE, REGIC 2018): ${arr.municipios} municípios tão ligados que funcionam como uma cidade só. ${conta}` }
      : { icone: Link2, rotulo: 'Mancha urbana', valor: `Centro de ${arr.municipios} municípios`, dica: `Núcleo do arranjo populacional de ${cidade.nome} (IBGE, REGIC 2018): ${arr.municipios} municípios tão ligados que funcionam como uma cidade só. ${conta}` });
  }
  if (regiao?.nome) fatos.push({ icone: MapPinned, rotulo: 'Região', valor: regiao.nome, dica: 'Mesorregião do IBGE' });
  if (alt !== null) fatos.push({ icone: Mountain, rotulo: 'Altitude', valor: `${n0(alt)} m`, dica: 'Altitude da sede no modelo de relevo Copernicus (90 m)' });
  if (mar !== null) fatos.push({ icone: Waves, rotulo: 'Até o litoral', valor: `${n0(mar)} km`, dica: 'Distância em linha reta da sede até a linha de costa' });

  const osm = `https://www.openstreetmap.org/?mlat=${cidade.lat.toFixed(4)}&mlon=${cidade.lon.toFixed(4)}#map=12/${cidade.lat.toFixed(4)}/${cidade.lon.toFixed(4)}`;

  return (
    <div className="tela cidade">
      <Topo
        onBack={onBack}
        fixo={rolou ? (
          <div className="topo-cidade">
            <span className={`selo-pos faixa-${faixaCidade(cmp, code)} num`}>{pos}º</span>
            <strong>{cidade.nome}</strong>
            <small>{cidade.uf}</small>
            <span className="topo-nota">nota <b className="num">{notaFinal(r.final)}</b></span>
          </div>
        ) : undefined}
      >
        <button
          type="button"
          className={`btn${escolhida ? ' escolhida' : ' btn-tinta'}`}
          aria-pressed={escolhida}
          disabled={cheio}
          title={cheio ? `Já há ${MAX_LADO_A_LADO} cidades na comparação` : escolhida ? 'Clique para tirar da comparação' : 'Junte de 2 a 4 cidades para comparar só elas'}
          onClick={() => cmp.escolher(code)}
        >
          {escolhida ? <Check {...ICON_SMALL} /> : <Plus {...ICON_SMALL} />} {escolhida ? 'Na comparação' : 'Adicionar à comparação'}
        </button>
      </Topo>

      <header className="cidade-cabeca" ref={cabeca}>
        <div className="cidade-titulo">
          <p className="cidade-uf">{cidade.uf}</p>
          <h1 className="cidade-nome">{cidade.nome}</h1>
          {(turismo || faltas.length > 0) && (
            <div className="selos">
              {turismo && (
                <p className="selo" title={turismo}>
                  <Luggage {...ICON_SMALL} /> Cidade turística
                </p>
              )}
              {/* o que a cidade não tem pesa na nota: selo laranja, a cor da nota fraca */}
              {faltas.map((f) => (
                <p key={f.selo} className="selo falta" title={f.texto}>
                  <Ban {...ICON_SMALL} /> {f.selo}
                </p>
              ))}
            </div>
          )}
          <ul className="fatos">
            {fatos.map((f) => (
              <li key={f.rotulo} title={f.dica}>
                <f.icone {...ICON} />
                <span className="fato-rotulo">{f.rotulo}</span>
                <span className="fato-valor">{f.valor}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className={`cidade-nota faixa-${faixaCidade(cmp, code)}`}>
          <div className="nota-grande" title={`Nota ${notaFinal(r.final)} de 100 (${r.final === null ? '–' : (Math.floor(r.final) / 10).toFixed(1).replace('.', ',')}, cortada para baixo): média geométrica das categorias e, dentro de cada uma, dos indicadores (um ponto fraco puxa a nota para baixo de verdade), cada indicador comparado com a média das 10% melhores cidades do grupo (quem passa dela fica com 100).`}>
            <span className="rotulo">Nota</span>
            <strong className="num">{notaFinal(r.final)}</strong>
            <span className="rotulo">de 100</span>
          </div>
          <div className="nota-pos" title={empate > 1 ? `Divide a posição com mais ${empate - 1}: a mesma nota na tela. A diferença entre elas é de décimos.` : undefined}>
            <span className="rotulo">Posição</span>
            <strong className="num">{pos}º</strong>
            <span className="rotulo">{empate > 1 ? `empatada com ${empate - 1}` : `de ${cmp.ordem.length}`}</span>
          </div>
          {k && (
            <div className="nota-conf" title={`Quanto dá para confiar na nota: os dados existem e são recentes?\n${explicarConfianca(k)}`}>
              <span className="rotulo"><ShieldQuestion {...ICON_SMALL} /> Confiança</span>
              <strong className="num">{Math.round(k.taxa * 100)}%</strong>
            </div>
          )}
        </div>

        <figure className="cidade-mapa">
          <MapaLocal lat={cidade.lat} lon={cidade.lon} nome={cidade.nome} faixa={faixaCidade(cmp, code)} />
          <figcaption>
            <a href={osm} target="_blank" rel="noreferrer">
              Abrir no mapa <ExternalLink {...ICON_SMALL} />
            </a>
          </figcaption>
        </figure>
      </header>

      <section className="categorias" aria-label="Nota de cada categoria">
        {COLUNAS.map((col) => (
          <div key={col.join()} className="categorias-coluna">
            {GRUPOS.filter((g) => col.includes(g.id)).map((g) => (
              <div key={g.id} className="categorias-grupo">
                <h2 className="grupo-nome">{g.nome}</h2>
                <ul>
                  {CATEGORIAS.filter((c) => c.grupo === g.id).map((c) => {
                    const Icone = ICONE_CATEGORIA[c.id];
                    const nota = r.categorias[c.id];
                    const peso = cmp.prefs.pesos[c.id] ?? 1;
                    // o que ninguém mediu não aumenta o peso do resto (score.ts): a categoria conta só a parte medida
                    const parte = r.cobertura?.[c.id] ?? 1;
                    const parcial = parte < 0.995 ? ` Nesta cidade ela pesa ${Math.round(parte * 100)}% do normal: parte dos itens ninguém mediu aqui, e isso não aumenta o peso dos outros.` : '';
                    return (
                      <li key={c.id}>
                        <button
                          type="button"
                          className={`categoria${peso === 0 ? ' fora' : ''}`}
                          title={`${c.pergunta}\n${peso === 0 ? 'Fora da nota (peso zero).' : `100 = estar entre as melhores do grupo (na média das 10% melhores ou acima) em todos os indicadores. É a média geométrica deles: um indicador fraco puxa a categoria para baixo.${parcial}`} Clique para ver os indicadores.`}
                          onClick={() => {
                            setAba(g.id);
                            document.getElementById('detalhe')?.scrollIntoView({ block: 'start' });
                          }}
                        >
                          <Icone {...ICON} />
                          <span className="categoria-nome">{c.nome}</span>
                          <strong className={`num tom-num ${tomDe(nota, cmp.cortes.categorias[c.id])}`}>{notaParcial(nota)}</strong>
                          <i className="barra"><b className={tomDe(nota, cmp.cortes.categorias[c.id])} style={{ transform: `scaleX(${nota ?? 0})` }} /></i>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        ))}
      </section>

      <section className="dupla">
        <div className="bloco"><Diferenciais cmp={cmp} code={code} /></div>
        <div className="bloco"><Regiao cmp={cmp} code={code} /></div>
      </section>

      <section className="detalhe" id="detalhe" aria-label="Detalhe">
        <div className="abas" role="tablist" aria-label="Partes do detalhe">
          {ABAS.map((a) => {
            const Icone = ICONE_CATEGORIA[a.id];
            return (
              <button
                key={a.id}
                type="button"
                role="tab"
                id={`aba-${a.id}`}
                aria-selected={aba === a.id}
                aria-controls="painel"
                onClick={() => setAba(a.id)}
              >
                {Icone && <Icone {...ICON} />} {a.nome}
              </button>
            );
          })}
        </div>
        <div className="painel" id="painel" role="tabpanel" aria-labelledby={`aba-${aba}`}>
          {GRUPOS.some((g) => g.id === aba) && (
            <div className="painel-colunas">
              {CATEGORIAS.filter((c) => c.grupo === aba).map((c) => {
                const Icone = ICONE_CATEGORIA[c.id];
                const nota = r.categorias[c.id];
                return (
                  <section key={c.id} className="painel-categoria">
                    <div className="painel-cabeca">
                      <h3><Icone {...ICON} /> <span>{c.nome}</span></h3>
                      <strong className={`num tom-num ${tomDe(nota, cmp.cortes.categorias[c.id])}`}>{notaParcial(nota)}</strong>
                    </div>
                    <p className="pergunta">{c.pergunta}</p>
                    <IndicatorRows cmp={cmp} code={code} categoria={c.id} parte="nota" />
                  </section>
                );
              })}
            </div>
          )}

          {aba === 'clima' && (
            <section className="painel-categoria largo">
              {clima && clima !== 'falhou' ? (
                <>
                  <ul className="fatos clima-fatos">
                    <li title="Média das máximas e mínimas do ano">
                      <Thermometer {...ICON} /><span className="fato-rotulo">Média do ano</span><span className="fato-valor">{n0(clima.tmean)} °C</span>
                    </li>
                    <li title="Chuva somada do ano, na média">
                      <Umbrella {...ICON} /><span className="fato-rotulo">Chuva</span><span className="fato-valor">{n0(clima.rain)} mm por ano</span>
                    </li>
                    <li title={`Vento predominante do ano: vem de ${compass(clima.windFrom)}, ${n0(clima.wind)} km/h em média`}>
                      <Wind {...ICON} /><span className="fato-rotulo">Vento</span>
                      <span className="fato-valor vento">
                        <Navigation2 size={16} strokeWidth={2.2} style={{ transform: `rotate(${clima.windFrom + 180}deg)` }} />
                        {compass(clima.windFrom)}, {n0(clima.wind)} km/h
                      </span>
                    </li>
                  </ul>
                  <p className="pergunta">Média de {clima.years} anos, mês a mês. Toque num mês para ver os números.</p>
                  <ClimateCharts c={clima} month={mes} onMonth={setMes} />
                </>
              ) : clima === 'falhou' ? (
                <p className="erro">O clima não carregou. Confira a conexão e abra a aba de novo.</p>
              ) : (
                <p className="carregando"><LoaderCircle {...ICON_SMALL} className="gira" /> Lendo o clima</p>
              )}
            </section>
          )}

          {aba === 'info' && (
            <div className="painel-info">
              <p className="pergunta">Números de cada área que ajudam a conhecer a cidade, mas não entram na nota. Passe o mouse para ver a fonte.</p>
              <Cartoes cmp={cmp} code={code} categoria="info" />
              <div className="painel-colunas">
                {CATEGORIAS.filter((c) => temInfo(cmp, c.id)).map((c) => {
                  const Icone = ICONE_CATEGORIA[c.id];
                  return (
                    <section key={c.id} className="painel-categoria">
                      <div className="painel-cabeca">
                        <h3><Icone {...ICON} /> <span>{c.nome}</span></h3>
                      </div>
                      <IndicatorRows cmp={cmp} code={code} categoria={c.id} parte="info" />
                    </section>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      <Creditos />
    </div>
  );
}
