// Questionário de estilo de vida, em tela própria: uma pergunta por vez, com respostas grandes e ícones;
// ao lado (embaixo, no celular), ao vivo, o peso de cada categoria e as cidades que mais combinam até ali.
// Algumas perguntas só aparecem quando fazem sentido (src/rank/lifestyle.ts). No fim, as respostas viram
// os pesos do ranking e aparecem as três que mais combinam, com os motivos.

import {
  Armchair, Baby, Ban, Bike, Building, Building2, Bus, CalendarClock, CalendarRange, Car, Check, CircleHelp, Coffee, Columns3,
  Cpu, Drama, Dumbbell, Factory, GraduationCap, HandCoins, HeartHandshake, Hospital, House, KeyRound, Laptop, ListOrdered, Map as MapaIcone,
  MapPin, Minus, PiggyBank, Plane, PlaneTakeoff, RotateCcw, School, Search, ShieldCheck, Shuffle, Snowflake, Sofa, Stethoscope,
  Store, Sun, Trees, TrendingUp, User, Users, Wallet, Wind, type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { CATEGORIAS, nomeBom } from '../rank/indicators';
import { motivos, perguntasAtivas, pesosDoPerfil, type Respostas } from '../rank/lifestyle';
import { Creditos, Lugares, Topo } from './Comum';
import { MAX_LADO_A_LADO, type Comparacao } from './compare';
import { ICONE_CATEGORIA } from './grupos';
import { ICON_SMALL } from './icons';
import { notaFinal } from './Ranking';

const ICONES: Record<string, LucideIcon> = {
  'trabalho/presencial': Building2, 'trabalho/hibrido': House, 'trabalho/remoto': Laptop, 'trabalho/buscando': Search, 'trabalho/parado': Armchair,
  'area/tecnologia': Cpu, 'area/profissional': Stethoscope, 'area/negocio': Store, 'area/industria': Factory, 'area/nenhuma': Minus,
  'orcamento/sobra': PiggyBank, 'orcamento/certo': Wallet, 'orcamento/aperta': HandCoins,
  'morar/alugar': KeyRound, 'morar/comprar': House, 'morar/tenho': Check, 'morar/naosei': CircleHelp,
  'casa/so': User, 'casa/casal': Users, 'casa/escola': School, 'casa/pequenos': Baby, 'casa/idosos': HeartHandshake,
  'escola/publica': Building, 'escola/particular': GraduationCap, 'escola/naosei': CircleHelp,
  'locomocao/carro': Car, 'locomocao/coletivo': Bus, 'locomocao/ativo': Bike, 'locomocao/misto': Shuffle,
  'viagem/nunca': Ban, 'viagem/ano': Plane, 'viagem/mes': PlaneTakeoff,
  'perto/sim': MapPin, 'perto/nao': Minus,
  'livre/sair': Coffee, 'livre/cultura': Drama, 'livre/esporte': Dumbbell, 'livre/natureza': Trees, 'livre/casa': Sofa,
  'clima/calor': Sun, 'clima/frio': Snowflake, 'clima/ar': Wind, 'clima/nada': Minus,
  'tempo/pouco': CalendarClock, 'tempo/muito': CalendarRange, 'tempo/naosei': CircleHelp,
  'prioridade/seguranca': ShieldCheck, 'prioridade/custo': Wallet, 'prioridade/perto': MapPin, 'prioridade/oportunidade': TrendingUp,
  'prioridade/saude': Hospital, 'prioridade/educacao': GraduationCap, 'prioridade/cuidada': Building,
};

/** Quantas cidades aparecem no resultado (e vão para o lado a lado). */
const TOPO = 3;
/** Quantas aparecem no painel ao vivo. */
const AO_VIVO = 5;
const PESO_MAX = 3;

export function Questionario({ cmp, onBack, onLadoALado, onRanking, onMapa }: {
  cmp: Comparacao;
  onBack: () => void;
  /** abre o lado a lado com as cidades do resultado */
  onLadoALado: () => void;
  onRanking: () => void;
  onMapa: () => void;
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
  // "sim" em "precisa ficar perto de algum lugar" abre a busca de município: não avança sozinho
  const ficaParado = (id: string) => p.id === 'perto' && id === 'sim';

  const marcar = (id: string) => {
    let lista: string[];
    if (p.max === 1) lista = [id];
    else if (marcadas.includes(id)) lista = marcadas.filter((x) => x !== id);
    else if (marcadas.length >= p.max) return;
    else lista = [...marcadas, id];
    const r = { ...resp, [p.id]: lista };
    setResp(r);
    if (p.max === 1 && !ficaParado(id)) setTimeout(() => avancar(r), 180);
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
      </Topo>

      {!fim && (
        <div className="quiz-trilha" aria-hidden="true">
          {ativas.map((q, i) => (
            <i key={q.id} className={i < passo ? 'feito' : i === passo ? 'agora' : ''} />
          ))}
        </div>
      )}

      <div className="quiz-corpo">
        <section className="quiz-principal">
          {fim ? (
            <Resultado cmp={cmp} resp={resp} onRefazer={() => { setFim(false); setPasso(0); }} onRanking={onRanking} onMapa={onMapa} onLadoALado={onLadoALado} />
          ) : (
            <>
              <h2 className="quiz-pergunta">{p.titulo}</h2>
              <p className="quiz-dica">{p.dica}{p.max > 1 ? ` Até ${p.max}.` : ''}</p>
              <ul className={`opcoes${p.opcoes.length > 4 ? ' muitas' : ''}`}>
                {p.opcoes.map((o) => {
                  const Icone = ICONES[`${p.id}/${o.id}`] ?? Minus;
                  const on = marcadas.includes(o.id);
                  return (
                    <li key={o.id}>
                      <button type="button" aria-pressed={on} className="opcao" onClick={() => marcar(o.id)}>
                        <Icone size={26} strokeWidth={1.75} />
                        <span>{o.rotulo}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {p.id === 'perto' && marcadas.includes('sim') && (
                <div className="quiz-lugares">
                  <h3>Quais lugares?</h3>
                  <Lugares cmp={cmp} />
                </div>
              )}
              <footer className="quiz-pe">
                <button type="button" className="btn" title="Sem resposta, esta pergunta não muda os pesos" onClick={() => avancar({ ...resp, [p.id]: [] })}>
                  Pular
                </button>
                {(p.max > 1 || ficaParado(marcadas[0] ?? '')) && (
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
      </div>
      <Creditos />
    </div>
  );
}

function Resultado({ cmp, resp, onRefazer, onRanking, onMapa, onLadoALado }: {
  cmp: Comparacao;
  resp: Respostas;
  onRefazer: () => void;
  onRanking: () => void;
  onMapa: () => void;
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
        <button type="button" className="btn" onClick={onMapa}><MapaIcone {...ICON_SMALL} /> Mapa</button>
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
