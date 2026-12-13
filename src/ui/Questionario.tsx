// Questionário de estilo de vida, em tela própria: uma pergunta por vez, com respostas grandes e ícones;
// ao lado (embaixo, no celular), ao vivo, o peso de cada categoria e as cidades que mais combinam até ali.
// Com o mapa à vista (desde 2026-12-12), ele fica ao lado e pinta, ao vivo, a nota que as respostas dão, com a
// posição das cinco que mais combinam; o painel ao vivo desce para baixo das respostas.
// Algumas perguntas só aparecem quando fazem sentido (src/rank/lifestyle.ts). No fim, as respostas viram
// os pesos do ranking e aparecem as três que mais combinam, com os motivos.

import {
  Armchair, Baby, Ban, Bike, Brain, Briefcase, Building, Building2, Bus, CalendarClock, CalendarRange, Car, Check, CircleHelp, Clock,
  CloudRain, Coffee, Columns3, Drama, Dumbbell, Footprints, GraduationCap, HandCoins, HeartHandshake, Hospital, Hourglass, House,
  KeyRound, Laptop, ListOrdered, Map as MapaIcone, Minus, Moon, PiggyBank, Plane, PlaneTakeoff, RotateCcw, Route, Scale, School,
  Search, Shuffle, Siren, Sofa, Stethoscope, Store, Sun, Tag, Timer, TrafficCone, Trees, TrendingUp, User, Users, Wallet, Wind,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { cortesDoTopo } from '../rank/cores';
import { CATEGORIAS, nomeBom } from '../rank/indicators';
import { efeito, motivos, perguntasAtivas, pesosDoPerfil, type Opcao, type Respostas } from '../rank/lifestyle';
import { Creditos, Topo } from './Comum';
import { MAX_LADO_A_LADO, type Comparacao } from './compare';
import { ICONE_CATEGORIA } from './grupos';
import { ICON_SMALL } from './icons';
import { PainelMapa, vistaDe, type VistaMapa } from './Mapa';
import { notaFinal } from './Ranking';

const ICONES: Record<string, LucideIcon> = {
  'trabalho/presencial': Building2, 'trabalho/hibrido': House, 'trabalho/remoto': Laptop, 'trabalho/buscando': Search, 'trabalho/parado': Armchair,
  'trajeto/curto': Timer, 'trajeto/meia': Clock, 'trajeto/longo': Hourglass,
  'locomocao/carro': Car, 'locomocao/coletivo': Bus, 'locomocao/ativo': Bike, 'locomocao/menoscarro': Footprints, 'locomocao/misto': Shuffle,
  'casa/so': User, 'casa/casal': Users, 'casa/escola': School, 'casa/pequenos': Baby, 'casa/idosos': HeartHandshake,
  'escola/publica': Building, 'escola/particular': GraduationCap, 'escola/naosei': CircleHelp,
  'saude/pouco': Minus, 'saude/rotina': Stethoscope, 'saude/grave': Hospital, 'saude/mental': Brain,
  'morar/alugar': KeyRound, 'morar/comprar': House, 'morar/tenho': Check, 'morar/naosei': CircleHelp,
  'orcamento/sobra': PiggyBank, 'orcamento/certo': Wallet, 'orcamento/aperta': HandCoins,
  'troca/barata': Tag, 'troca/perto': Store, 'troca/depende': Scale,
  'viagem/nunca': Ban, 'viagem/ano': Plane, 'viagem/mes': PlaneTakeoff,
  'livre/sair': Coffee, 'livre/cultura': Drama, 'livre/esporte': Dumbbell, 'livre/natureza': Trees, 'livre/casa': Sofa,
  'clima/calor': Sun, 'clima/ar': Wind, 'clima/nada': Minus,
  'tempo/pouco': CalendarClock, 'tempo/muito': CalendarRange, 'tempo/naosei': CircleHelp,
  'incomoda/transito': TrafficCone, 'incomoda/violencia': Siren, 'incomoda/custo': Wallet, 'incomoda/parada': Moon,
  'incomoda/rua': Footprints, 'incomoda/chuva': CloudRain, 'incomoda/servicos': Hospital, 'incomoda/emprego': Briefcase,
  'incomoda/longe': Route, 'incomoda/casa': House,
};

const NOME_CATEGORIA = Object.fromEntries(CATEGORIAS.map((k) => [k.id, k.nome]));
const ORDEM_CATEGORIA = Object.fromEntries(CATEGORIAS.map((k, i) => [k.id, i]));
const lista = (ids: string[]) => ids.map((k) => NOME_CATEGORIA[k]).join(', ');

/** Quantas cidades aparecem no resultado (e vão para o lado a lado). */
const TOPO = 3;
/** Quantas aparecem no painel ao vivo. */
const AO_VIVO = 5;
const PESO_MAX = 3;

export function Questionario({ cmp, mapa, onMapa, onBack, onCity, onLadoALado, onRanking }: {
  cmp: Comparacao;
  /** o mapa ao lado, à vista ou não */
  mapa: boolean;
  onMapa: () => void;
  onBack: () => void;
  onCity: (code: string) => void;
  /** abre o lado a lado com as cidades do resultado */
  onLadoALado: () => void;
  onRanking: () => void;
}) {
  const [resp, setResp] = useState<Respostas>(() => cmp.prefs.perfil ?? {});
  const [passo, setPasso] = useState(0);
  const [fim, setFim] = useState(false);
  const ativas = perguntasAtivas(resp);
  const p = ativas[Math.min(passo, ativas.length - 1)];
  const marcadas = resp[p.id] ?? [];

  // o que as respostas até aqui fazem com a nota, sem mexer no ranking do usuário
  const pp = useMemo(() => pesosDoPerfil(resp), [resp]);
  const { simular } = cmp;
  const sim = useMemo(() => simular(pp), [simular, pp]);
  // o mapa pinta a nota simulada; no fim, a do ranking (as respostas já viraram os pesos)
  const vistaSim = useMemo<VistaMapa>(
    () => ({ ...sim, cortesFinal: cortesDoTopo(Object.values(sim.resultados).map((r) => r.final).filter((v): v is number => v !== null)) }),
    [sim],
  );
  const vistaFim = useMemo(() => vistaDe(cmp), [cmp]);
  const vista = fim ? vistaFim : vistaSim;

  const concluir = (r: Respostas) => {
    cmp.aplicarPerfil(r);
    setFim(true);
  };
  const avancar = (r: Respostas) => {
    // a lista pode mudar com a resposta (a escola aparece para quem tem filhos)
    const lista = perguntasAtivas(r);
    const i = lista.findIndex((x) => x.id === p.id);
    if (i + 1 >= lista.length) concluir(r);
    else setPasso(i + 1);
  };
  // a categoria de cada item, para mostrar embaixo da resposta o que ela passa a pesar
  const categoriaDe = useMemo(() => {
    const m = new Map(cmp.indicadores.map((i) => [i.id, i.categoria as string]));
    return (id: string) => m.get(id);
  }, [cmp.indicadores]);
  const efeitoDe = (o: Opcao) => {
    const e = efeito(o, categoriaDe);
    const ordena = (a: string, b: string) => (ORDEM_CATEGORIA[a] ?? 99) - (ORDEM_CATEGORIA[b] ?? 99);
    return { mais: e.mais.filter((k) => k in NOME_CATEGORIA).sort(ordena), menos: e.menos.filter((k) => k in NOME_CATEGORIA).sort(ordena) };
  };

  const marcar = (id: string) => {
    let lista: string[];
    if (p.max === 1) lista = [id];
    else if (marcadas.includes(id)) lista = marcadas.filter((x) => x !== id);
    else if (marcadas.length >= p.max) return;
    else lista = [...marcadas, id];
    const r = { ...resp, [p.id]: lista };
    setResp(r);
    if (p.max === 1) setTimeout(() => avancar(r), 180);
  };

  const ultima = passo + 1 >= ativas.length;

  return (
    <div className="tela quiz">
      <Topo onBack={() => (passo > 0 && !fim ? setPasso(passo - 1) : onBack())} titulo={fim ? 'Combinam com você' : 'Qual combina comigo'}>
        {!fim && (
          <span className="quiz-conta num" aria-label={`Pergunta ${passo + 1} de ${ativas.length}`}>
            {passo + 1} de {ativas.length}
          </span>
        )}
        <button type="button" className="btn" aria-pressed={mapa} title={mapa ? 'Esconder o mapa' : 'Mostrar o mapa ao lado, com as cidades que combinam'} onClick={onMapa}>
          <MapaIcone {...ICON_SMALL} /> Mapa
        </button>
      </Topo>

      {!fim && (
        <div className="quiz-trilha" aria-hidden="true">
          {ativas.map((q, i) => (
            <i key={q.id} className={i < passo ? 'feito' : i === passo ? 'agora' : ''} />
          ))}
        </div>
      )}

      <div className={`quiz-corpo${mapa ? ' com-mapa' : ''}`}>
        <section className="quiz-principal">
          {fim ? (
            <Resultado cmp={cmp} resp={resp} onRefazer={() => { setFim(false); setPasso(0); }} onRanking={onRanking} onLadoALado={onLadoALado} />
          ) : (
            <>
              <h2 className="quiz-pergunta">{p.titulo}</h2>
              <p className="quiz-dica">{p.dica}{p.max > 1 ? ` Até ${p.max}.` : ''}</p>
              <ul className={`opcoes${p.opcoes.length > 4 ? ' muitas' : ''}`}>
                {p.opcoes.map((o) => {
                  const Icone = ICONES[`${p.id}/${o.id}`] ?? Minus;
                  const on = marcadas.includes(o.id);
                  const e = efeitoDe(o);
                  const dica = [e.mais.length ? `Pesa mais: ${lista(e.mais)}.` : '', e.menos.length ? `Pesa menos: ${lista(e.menos)}.` : '']
                    .filter(Boolean).join(' ') || 'Não muda os pesos.';
                  return (
                    <li key={o.id}>
                      <button type="button" aria-pressed={on} className="opcao" title={dica} onClick={() => marcar(o.id)}>
                        <Icone size={26} strokeWidth={1.75} />
                        <span>{o.rotulo}</span>
                        {e.mais.length > 0 && (
                          <span className="opcao-efeito" aria-label={`Pesa mais: ${lista(e.mais)}`}>
                            {e.mais.map((k) => {
                              const I = ICONE_CATEGORIA[k];
                              return I ? <I key={k} {...ICON_SMALL} /> : null;
                            })}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <footer className="quiz-pe">
                <button type="button" className="btn" title="Sem resposta, esta pergunta não muda os pesos" onClick={() => avancar({ ...resp, [p.id]: [] })}>
                  Pular
                </button>
                {p.max > 1 && (
                  <button type="button" className="btn btn-tinta" onClick={() => avancar(resp)}>
                    {ultima ? 'Ver cidades' : 'Próxima'}
                  </button>
                )}
              </footer>
            </>
          )}
        </section>

        {!fim && (
          <aside className="quiz-vivo" aria-live="polite">
            <section>
              <h3>Combinam agora</h3>
              <ol className="vivo-cidades">
                {sim.ordem.slice(0, AO_VIVO).map((code) => {
                  const c = cmp.cidades.find((x) => String(x.codigo) === code)!;
                  const f = sim.resultados[code].final;
                  return (
                    <li key={code}>
                      <span className="num">{sim.posicao[code]}</span>
                      <strong>{c.nome}</strong>
                      <span className="uf">{c.uf}</span>
                      <em className="num">{notaFinal(f)}</em>
                    </li>
                  );
                })}
              </ol>
            </section>
            <section>
              <h3 title="Cada resposta multiplica o peso das categorias que importam para ela. 1 é o peso de partida; 0 tira a categoria da nota; 3 é o máximo.">
                O que pesa para você
              </h3>
              <ul className="vivo-pesos">
                {CATEGORIAS.map((k) => {
                  const w = pp.pesos[k.id] ?? 1;
                  const Icone = ICONE_CATEGORIA[k.id];
                  return (
                    <li key={k.id} className={w === 0 ? 'fora' : w > 1 ? 'mais' : ''}>
                      <Icone {...ICON_SMALL} />
                      <span>{k.curto}</span>
                      <i aria-label={`peso ${w}`}>
                        {Array.from({ length: PESO_MAX }, (_, j) => <b key={j} className={j < w ? 'cheio' : ''} />)}
                      </i>
                    </li>
                  );
                })}
              </ul>
            </section>
          </aside>
        )}

        {mapa && (
          <PainelMapa cmp={cmp} vista={vista} onCity={onCity} marcas={vista.ordem.slice(0, fim ? TOPO : AO_VIVO)} />
        )}
      </div>
      <Creditos />
    </div>
  );
}

function Resultado({ cmp, resp, onRefazer, onRanking, onLadoALado }: {
  cmp: Comparacao;
  resp: Respostas;
  onRefazer: () => void;
  onRanking: () => void;
  onLadoALado: () => void;
}) {
  const pp = pesosDoPerfil(resp);
  const topo = cmp.ordem.slice(0, TOPO);
  return (
    <>
      <ol className="combinam">
        {topo.map((code) => {
          const c = cmp.cidades.find((x) => String(x.codigo) === code)!;
          const f = cmp.resultados[code].final;
          return (
            <li key={code}>
              <span className="combinam-pos num">{cmp.posicao[code]}</span>
              <div className="combinam-texto">
                <h3>{c.nome} <span className="uf">{c.uf}</span></h3>
                <ul className="motivos">
                  {motivos(code, cmp.resultados, cmp.indicadores, pp).map((m) => (
                    <li key={m.indicador.id} title={`${m.indicador.dica}\n${m.pos}º entre ${m.de} cidades.`}>
                      <TrendingUp {...ICON_SMALL} />
                      <span>{nomeBom(m.indicador)}</span>
                      <small>{m.pos}º de {m.de}</small>
                    </li>
                  ))}
                </ul>
              </div>
              <span className="combinam-nota num" title="Nota de 0 a 100 com os pesos do seu perfil">{notaFinal(f)}</span>
            </li>
          );
        })}
      </ol>
      <p className="quiz-dica">As respostas já viraram os pesos do ranking. Dá para mudar cada peso lá.</p>
      <footer className="quiz-pe">
        <button type="button" className="btn" onClick={onRefazer}><RotateCcw {...ICON_SMALL} /> Refazer</button>
        <span className="cresce" />
        <button type="button" className="btn" onClick={onRanking}><ListOrdered {...ICON_SMALL} /> Ranking</button>
        <button
          type="button"
          className="btn btn-tinta"
          onClick={() => {
            cmp.setEscolhidas(topo.slice(0, MAX_LADO_A_LADO));
            onLadoALado();
          }}
        >
          <Columns3 {...ICON_SMALL} /> Comparar as {topo.length}
        </button>
      </footer>
    </>
  );
}
