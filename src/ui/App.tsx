// Fluxo do comparador. A tela inicial é o mapa do Brasil com as cidades, com dois caminhos: o ranking e o
// questionário ("Qual combina comigo"). Clicar numa cidade, no mapa ou no ranking, abre a tela dela.
// Cada tela tem o seu endereço (#/ranking, #/teste, #/cidade/código), então o voltar do navegador e do
// celular funciona. A bandeja da comparação fica no canto de toda tela; a comparação abre por cima.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CityScreen } from './CityScreen';
import { useComparacao } from './compare';
import { Bandeja, ComparacaoModal } from './Comparar';
import { Home } from './Home';
import { Questionario } from './Questionario';
import { RankingScreen } from './RankingScreen';
import { trocarDeTela } from './transicao';

type Rota = { tela: 'inicio' } | { tela: 'ranking' } | { tela: 'teste' } | { tela: 'cidade'; code: string };

function lerRota(): Rota {
  const h = window.location.hash.replace(/^#\/?/, '');
  if (h === 'ranking') return { tela: 'ranking' };
  if (h === 'teste') return { tela: 'teste' };
  const m = /^cidade\/(\d+)$/.exec(h);
  if (m) return { tela: 'cidade', code: m[1] };
  return { tela: 'inicio' };
}

/** Quão fundo a tela está no caminho: ir para uma mais rasa é voltar. */
const FUNDO: Record<Rota['tela'], number> = { inicio: 0, teste: 1, ranking: 2, cidade: 3 };

const endereco = (r: Rota) => (r.tela === 'inicio' ? '#/' : r.tela === 'cidade' ? `#/cidade/${r.code}` : `#/${r.tela}`);

export function App() {
  const cmp = useComparacao();
  const [rota, setRota] = useState<Rota>(lerRota);
  /** quantas telas o próprio app empilhou: voltar só usa o histórico do navegador quando há o que voltar */
  const [pilha, setPilha] = useState(0);
  /** comparação aberta por cima da tela */
  const [comparando, setComparando] = useState(false);

  // onde cada tela estava rolada: voltar (pelo botão do app ou do navegador) devolve a tela no mesmo ponto;
  // abrir uma tela pelo app começa do alto
  const rolagem = useRef(new Map<string, number>());
  const atual = useRef(endereco(rota));
  const indo = useRef(false);
  const tela = useRef(rota.tela);

  useEffect(() => {
    const mudou = () => {
      rolagem.current.set(atual.current, window.scrollY);
      const antes = tela.current;
      const nova = lerRota();
      atual.current = endereco(nova);
      tela.current = nova.tela;
      trocarDeTela(
        () => {
          setRota(nova);
          setComparando(false);
        },
        FUNDO[nova.tela] < FUNDO[antes],
        nova.tela === 'cidade',
      );
    };
    window.addEventListener('hashchange', mudou);
    return () => window.removeEventListener('hashchange', mudou);
  }, []);

  // a tela aberta pelo app começa do alto; a que volta, onde estava
  useLayoutEffect(() => {
    const y = indo.current ? 0 : rolagem.current.get(endereco(rota)) ?? 0;
    indo.current = false;
    window.scrollTo(0, y);
  }, [rota]);

  const ir = useCallback((r: Rota) => {
    setComparando(false);
    setPilha((n) => n + 1);
    indo.current = true;
    window.location.hash = endereco(r);
  }, []);
  const voltar = useCallback(() => {
    if (pilha > 0) {
      setPilha((n) => n - 1);
      window.history.back();
    } else window.location.hash = '#/';
  }, [pilha]);

  // cidade que não está no grupo (endereço velho): volta ao início
  const cidadeValida = rota.tela !== 'cidade' || cmp.cidades.some((c) => String(c.codigo) === rota.code);
  const abrirCidade = (code: string) => ir({ tela: 'cidade', code });

  return (
    <div className={`app${cmp.prefs.escolhidas.length ? ' com-bandeja' : ''}`}>
      {(rota.tela === 'inicio' || !cidadeValida) && (
        <Home cmp={cmp} onCity={abrirCidade} onRanking={() => ir({ tela: 'ranking' })} onQuiz={() => ir({ tela: 'teste' })} />
      )}

      {rota.tela === 'ranking' && (
        <RankingScreen cmp={cmp} onBack={voltar} onCity={abrirCidade} onQuiz={() => ir({ tela: 'teste' })} />
      )}

      {rota.tela === 'teste' && (
        <Questionario
          cmp={cmp}
          onBack={voltar}
          onRanking={() => ir({ tela: 'ranking' })}
          onMapa={() => ir({ tela: 'inicio' })}
          onLadoALado={() => setComparando(true)}
        />
      )}

      {rota.tela === 'cidade' && cidadeValida && (
        <CityScreen cmp={cmp} code={rota.code} onBack={voltar} />
      )}

      {comparando && cmp.prefs.escolhidas.length >= 2 ? (
        <ComparacaoModal cmp={cmp} onClose={() => setComparando(false)} onCity={abrirCidade} />
      ) : (
        <Bandeja cmp={cmp} onComparar={() => setComparando(true)} />
      )}
    </div>
  );
}
