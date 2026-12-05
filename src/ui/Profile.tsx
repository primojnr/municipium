// Perfil da cidade na tela dela: os diferenciais (onde se destaca e onde fica para trás no grupo, e para
// que lado pende a economia) e a região (mesorregião do IBGE) com seus potenciais e desafios.

import { Factory, Landmark, Store, TrendingDown, TrendingUp, Wheat, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { formatar, mostrar, nomeBom } from '../rank/indicators';
import { destaques, leituraRegiao, pesoNaRegiao, posicoes, vocacao, type Fato, type Posicao } from '../rank/profile';
import { BRASIL, REGIOES, ordinal, type Comparacao } from './compare';
import { ICON_SMALL } from './icons';

const SETOR_ICONE: Record<string, LucideIcon> = { agro: Wheat, industria: Factory, servicos: Store };

function LinhaPosicao({ p, nome, forte }: { p: Posicao; nome: string; forte: boolean }) {
  const i = p.indicador;
  const Icone = forte ? TrendingUp : TrendingDown;
  return (
    <li
      className={forte ? 'up' : 'down'}
      title={`${nome} está em ${ordinal(p.pos)} entre ${p.de} cidades em ${i.nome.toLowerCase()}: ${mostrar(i, p.v)} ${i.unidade}.\n${i.dica}`}
    >
      <Icone {...ICON_SMALL} />
      <span className="fact-label">{forte ? nomeBom(i) : i.nome}</span>
      <span className="fact-val">{ordinal(p.pos)}<small>de {p.de}</small></span>
    </li>
  );
}

function LinhaFato({ f, icone }: { f: Fato; icone?: LucideIcon }) {
  const Icone = icone ?? (f.lado === 'potencial' ? TrendingUp : TrendingDown);
  return (
    <li className={f.lado === 'potencial' ? 'up' : 'down'} title={f.dica}>
      <Icone {...ICON_SMALL} />
      <span className="fact-label">{f.rotulo}</span>
      <span className="fact-val">{f.valor}</span>
    </li>
  );
}

/** Onde a cidade se destaca e onde fica para trás entre as comparadas, e a vocação da economia. */
export function Diferenciais({ cmp, code }: { cmp: Comparacao; code: string }) {
  const cidade = cmp.cidades.find((x) => String(x.codigo) === code)!;
  const { fortes, fracos } = useMemo(
    () => destaques(posicoes(code, cmp.cidades, cmp.indicadores.filter((i) => !cmp.prefs.desligados.includes(i.id)), cmp.resultados)),
    [code, cmp.cidades, cmp.indicadores, cmp.resultados, cmp.prefs.desligados],
  );
  const voc = BRASIL ? vocacao(cidade, BRASIL) : [];
  if (!fortes.length && !fracos.length && !voc.length) return null;
  return (
    <section className="section">
      <h3 className="label" title="Os indicadores em que a cidade está entre as primeiras ou as últimas do grupo comparado, e os setores que pesam na economia dela bem mais que no Brasil">
        Diferenciais
      </h3>
      <ul className="facts">
        {fortes.map((p) => <LinhaPosicao key={p.indicador.id} p={p} nome={cidade.nome} forte />)}
        {voc.map((f) => <LinhaFato key={f.id} f={f} icone={SETOR_ICONE[f.id]} />)}
        {fracos.map((p) => <LinhaPosicao key={p.indicador.id} p={p} nome={cidade.nome} forte={false} />)}
      </ul>
    </section>
  );
}

const milhoes = (v: number) =>
  v >= 1e6 ? `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : `${Math.round(v / 1000).toLocaleString('pt-BR')} mil`;

/** A região da cidade: tamanho, quanto a cidade pesa nela e o que a região tem de forte e de difícil. */
export function Regiao({ cmp, code }: { cmp: Comparacao; code: string }) {
  const cidade = cmp.cidades.find((x) => String(x.codigo) === code)!;
  const r = cidade.regiao ? REGIOES[String(cidade.regiao)] : undefined;
  if (!r || !BRASIL) return null;
  const fatos = leituraRegiao(r, BRASIL);
  const peso = pesoNaRegiao(cidade, r);
  const potenciais = fatos.filter((f) => f.lado === 'potencial');
  const desafios = fatos.filter((f) => f.lado === 'desafio');
  return (
    <section className="section">
      <h3 className="label" title="Mesorregião do IBGE: o conjunto de municípios em volta, com a mesma história econômica e geográfica. Números somados de todos os municípios dela, comparados com o Brasil.">
        <Landmark {...ICON_SMALL} /> Região
      </h3>
      <div className="region-name">
        <strong>{r.nome}</strong>
        <span className="mono">{r.uf}, {r.municipios} municípios, {milhoes(r.pop)} hab.</span>
      </div>
      {peso && (
        <div className="metrics">
          <div className="metric" title={`${cidade.nome} tem ${formatar(peso.pop, 0)}% da população da região (Censo 2022)`}>
            <span className="label">População</span>
            <strong>{formatar(peso.pop, 0)}<small>% da região</small></strong>
          </div>
          <div className="metric" title={`${cidade.nome} produz ${formatar(peso.pib, 0)}% do PIB da região (IBGE, PIB dos Municípios, ${r.anoPib ?? ''})`}>
            <span className="label">Economia</span>
            <strong>{formatar(peso.pib, 0)}<small>% da região</small></strong>
          </div>
        </div>
      )}
      {potenciais.length > 0 && (
        <>
          <span className="label">Potenciais</span>
          <ul className="facts">{potenciais.map((f) => <LinhaFato key={f.id} f={f} icone={SETOR_ICONE[f.id]} />)}</ul>
        </>
      )}
      {desafios.length > 0 && (
        <>
          <span className="label">Desafios</span>
          <ul className="facts">{desafios.map((f) => <LinhaFato key={f.id} f={f} />)}</ul>
        </>
      )}
    </section>
  );
}
