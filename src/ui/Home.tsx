// Tela inicial (refeita em 2026-12-12, a pedido do dono): por cima do palco (o mapa deitado, com as luzes das
// cidades, Palco.tsx), só o nome, "Ver ranking" e "Qual combina comigo"; as fontes ficam guardadas num botão no
// canto. A frase com o número de cidades saiu ("meio brega"). O mapa daqui não se mexe com o mouse: ele vira o
// painel do ranking e do questionário. Segue o tema escolhido (o botão fica ao lado do nome): no escuro é noite
// e as luzes brilham; no claro, o papel, e as luzes na cor da nota.

import { ListOrdered, Sparkles } from 'lucide-react';
import { BotaoTema, Creditos } from './Comum';
import { ICON } from './icons';

export function Home({ onRanking, onQuiz, fase }: {
  onRanking: () => void;
  onQuiz: () => void;
  /** saindo: o palco está voando para o painel; chegando: está voltando dele */
  fase?: 'saindo' | 'chegando';
}) {
  return (
    <div className={`home${fase ? ` ${fase}` : ''}`} inert={fase === 'saindo' ? true : undefined}>
      <h1 className="marca"><span>Municipium</span></h1>
      <div className="home-tema"><BotaoTema /></div>
      {/* o vão entre o nome e os botões: o palco encaixa o mapa deitado nele */}
      <div className="home-vao" aria-hidden="true" />
      <div className="home-acoes">
        <button type="button" className="btn btn-tinta" onClick={onRanking}>
          <ListOrdered {...ICON} /> Ver ranking
        </button>
        <button type="button" className="btn btn-cor" onClick={onQuiz}>
          <Sparkles {...ICON} /> Qual combina comigo
        </button>
      </div>
      <details className="home-fontes">
        <summary>Fontes dos dados</summary>
        <Creditos />
      </details>
    </div>
  );
}
