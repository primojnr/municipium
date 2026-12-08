// Tela inicial: a marca bem grande, uma frase, as duas ações (ranking e questionário), a legenda das
// faixas e o mapa do Brasil com um quadradinho por cidade. Passar o mouse numa cidade faz o quadradinho
// dela crescer com a posição e a nota; clicar abre a cidade.

import { ListOrdered, Sparkles } from 'lucide-react';
import { BotaoTema, Creditos } from './Comum';
import type { Comparacao } from './compare';
import { ICON } from './icons';
import { MapaCidades } from './Mapa';

/** O que cada cor da nota quer dizer: a distância dela até a maior nota (src/rank/cores.ts). */
const SENTIDO = ['Ótimas', 'Boas', 'Regulares', 'A desejar', 'Fracas'];

export function Home({ cmp, onCity, onRanking, onQuiz }: {
  cmp: Comparacao;
  onCity: (code: string) => void;
  onRanking: () => void;
  onQuiz: () => void;
}) {
  const total = cmp.cidades.length;
  const c = cmp.cortes.final;
  const faixas = c ? [`${c[0]} ou mais`, ...c.slice(1).map((v, i) => `${v} a ${c[i] - 1}`), `abaixo de ${c[c.length - 1]}`] : [];
  return (
    <div className="tela home">
      {/* o botão do tema fica na linha do título, encostado à direita */}
      <div className="home-marca">
        <h1 className="marca">Municipium</h1>
        <BotaoTema />
      </div>

      <section className="home-intro">
        <p className="lead">
          {total} cidades brasileiras comparadas com dados públicos: andar, chegar, morar, pagar, cuidar-se, estar a salvo e mais.
        </p>
        <div className="acoes">
          <button type="button" className="btn btn-tinta" onClick={onRanking}>
            <ListOrdered {...ICON} /> Ver ranking
          </button>
          <button type="button" className="btn btn-cor" onClick={onQuiz}>
            <Sparkles {...ICON} /> Qual combina comigo
          </button>
        </div>
        <ul
          className="legenda"
          aria-label="Cor de cada faixa de nota"
          title="A cor diz quanto a nota está abaixo da maior nota: Ótimas até 10% abaixo, Boas até 20%, Regulares até 30%, A desejar até 40%, Fracas o resto. Nota igual tem sempre a mesma cor; os cortes mudam quando as notas ou os pesos mudam."
        >
          {faixas.map((f, k) => (
            <li key={k}>
              <i className={`amostra faixa-${k}`} />
              <b>{SENTIDO[k]}</b> <span className="num">{f}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-mapa" aria-label="Mapa das cidades">
        <MapaCidades cmp={cmp} onCity={onCity} />
      </section>

      <Creditos />
    </div>
  );
}
