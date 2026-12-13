// Fluxo do comparador. A tela inicial é o palco: o mapa do Brasil deitado, com uma luz em cada cidade, e dois
// caminhos, o ranking e o questionário ("Qual combina comigo"). O ranking e o questionário têm o mapa num
// painel ao lado (o botão Mapa mostra ou esconde, e a escolha fica no navegador); com ele à vista, abrir um dos
// dois faz o palco voar até o painel, e voltar faz o contrário (Palco.tsx). Clicar numa cidade, no mapa ou no
// ranking, abre a tela dela. Cada tela tem o seu endereço (#/ranking, #/teste, #/cidade/código), então o voltar
// do navegador e do celular funciona. A bandeja da comparação fica no canto de toda tela; a comparação abre por cima.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { semMovimento } from './abrir';
import { CityScreen } from './CityScreen';
import { useComparacao } from './compare';
import { Bandeja, ComparacaoModal } from './Comparar';
import { Home } from './Home';
import { mapaInteiro } from './Mapa';
import { Palco } from './Palco';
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

/** O voo do palco entre a tela inicial e o painel do mapa de uma das telas com mapa. */
interface Voo { sentido: 'ida' | 'volta'; tela: 'ranking' | 'teste' }
const comMapa = (t: Rota['tela']): t is 'ranking' | 'teste' => t === 'ranking' || t === 'teste';

/** O mapa ao lado do ranking e do questionário: ligado ou não, guardado no navegador; sem escolha, só na tela larga. */
const CHAVE_MAPA = 'municipium-mapa';
function useMapa(): [boolean, () => void] {
  const [ligado, setLigado] = useState(() => {
    try {
      const v = localStorage.getItem(CHAVE_MAPA);
      if (v === '1' || v === '0') return v === '1';
    } catch {
      /* sem armazenamento */
    }
    return window.matchMedia('(min-width: 70rem)').matches;
  });
  const alternar = useCallback(() => {
    setLigado((v) => {
      try {
        localStorage.setItem(CHAVE_MAPA, v ? '0' : '1');
      } catch {
        /* sem armazenamento: vale até fechar */
      }
      return !v;
    });
  }, []);
  return [ligado, alternar];
}

export function App() {
  const cmp = useComparacao();
  const [rota, setRota] = useState<Rota>(lerRota);
  const [mapa, alternarMapa] = useMapa();
  const mapaAgora = useRef(mapa);
  mapaAgora.current = mapa;
  const [voo, setVoo] = useState<Voo | null>(null);
  const vooAgora = useRef<Voo | null>(null);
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
      // da tela inicial ao ranking ou ao questionário, com o mapa à vista, o palco voa até o painel; voltando, o
      // contrário (a tela de antes fica embaixo do palco até ele cobrir tudo)
      const ida = antes === 'inicio' && comMapa(nova.tela);
      const volta = nova.tela === 'inicio' && comMapa(antes) && !!document.querySelector('.painel-mapa');
      if (!semMovimento() && mapaAgora.current && (ida || volta)) {
        if (ida) mapaInteiro();
        const v: Voo = { sentido: ida ? 'ida' : 'volta', tela: (ida ? nova.tela : antes) as Voo['tela'] };
        vooAgora.current = v;
        setVoo(v);
        setRota(nova);
        setComparando(false);
        return;
      }
      vooAgora.current = null;
      setVoo(null);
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

  // a tela aberta pelo app começa do alto; a que volta, onde estava. No voo de volta à tela inicial, o ranking
  // fica parado embaixo do palco.
  useLayoutEffect(() => {
    if (vooAgora.current?.sentido === 'volta') return;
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

  // enquanto o palco voa, o painel do mapa fica escondido: o palco desenha o lugar dele
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('voando', !!voo);
  }, [voo]);
  const pousou = useCallback(() => {
    vooAgora.current = null;
    setVoo(null);
  }, []);

  // cidade que não está no grupo (endereço velho): volta ao início
  const cidadeValida = rota.tela !== 'cidade' || cmp.cidades.some((c) => String(c.codigo) === rota.code);
  const abrirCidade = (code: string) => ir({ tela: 'cidade', code });
  const naInicial = rota.tela === 'inicio' || !cidadeValida;
  const ficaNoVoo = (t: Voo['tela']) => voo?.sentido === 'volta' && voo.tela === t;

  return (
    <div className={`app${cmp.prefs.escolhidas.length ? ' com-bandeja' : ''}`}>
      {(naInicial || voo) && <Palco cmp={cmp} modo={voo ? voo.sentido : 'casa'} onFim={pousou} />}

      {(naInicial || voo?.sentido === 'ida') && (
        <Home
          fase={voo ? (voo.sentido === 'ida' ? 'saindo' : 'chegando') : undefined}
          onRanking={() => ir({ tela: 'ranking' })}
          onQuiz={() => ir({ tela: 'teste' })}
        />
      )}

      {(rota.tela === 'ranking' || ficaNoVoo('ranking')) && (
        <RankingScreen cmp={cmp} mapa={mapa} onMapa={alternarMapa} onBack={voltar} onCity={abrirCidade} onQuiz={() => ir({ tela: 'teste' })} />
      )}

      {(rota.tela === 'teste' || ficaNoVoo('teste')) && (
        <Questionario
          cmp={cmp}
          mapa={mapa}
          onMapa={alternarMapa}
          onBack={voltar}
          onCity={abrirCidade}
          onRanking={() => ir({ tela: 'ranking' })}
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
