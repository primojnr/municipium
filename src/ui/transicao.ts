// A troca de tela com movimento (View Transitions do navegador): indo adiante, a tela nova entra pela
// direita; voltando (pelo app ou pelo navegador), pela esquerda. Abrir uma cidade pelo mapa tem a sua
// própria transição (abrir.ts). Sem o recurso, ou para quem pede menos animação, a tela só troca.

import { flushSync } from 'react-dom';
import { expandindo, montar, semMovimento } from './abrir';

let ultima = 0;

/** `trocar` muda o estado do React; `volta` diz o sentido; `cidade`, se a tela que chega é a de uma cidade. */
export function trocarDeTela(trocar: () => void, volta: boolean, cidade: boolean) {
  if (expandindo()) return flushSync(trocar);
  if (semMovimento()) return trocar();
  const raiz = document.documentElement;
  const esta = ++ultima;
  raiz.classList.remove('vai', 'volta');
  raiz.classList.add(volta ? 'volta' : 'vai');
  if (cidade && !volta) montar();
  const t = document.startViewTransition(() => flushSync(trocar));
  // transição pulada (outra troca por cima, janela mudando de tamanho): a tela já trocou
  t.ready.catch(() => {});
  t.finished.finally(() => {
    // uma troca mais nova já cuida das próprias classes
    if (esta === ultima) raiz.classList.remove('vai', 'volta');
  });
}
