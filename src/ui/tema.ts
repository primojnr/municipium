// Tema claro ou escuro (desde 2026-12-08, a pedido do dono). A escolha fica no navegador; sem escolha, segue o
// tema do sistema. O index.html aplica o tema antes de a tela aparecer, para não piscar claro.

import { useEffect, useState } from 'react';

export type Tema = 'claro' | 'escuro';

const CHAVE = 'municipium-tema';
const PEDE_ESCURO = '(prefers-color-scheme: dark)';

const guardado = (): Tema | null => {
  try {
    const t = localStorage.getItem(CHAVE);
    return t === 'claro' || t === 'escuro' ? t : null;
  } catch {
    return null;
  }
};
const doSistema = (): Tema => (matchMedia(PEDE_ESCURO).matches ? 'escuro' : 'claro');

/** O tema da tela e a troca (que fica guardada). */
export function useTema(): [Tema, () => void] {
  const [tema, setTema] = useState<Tema>(() => {
    const t = document.documentElement.dataset.tema;
    return t === 'claro' || t === 'escuro' ? t : guardado() ?? doSistema();
  });
  useEffect(() => {
    document.documentElement.dataset.tema = tema;
  }, [tema]);
  // sem escolha guardada, acompanha o sistema quando ele muda
  useEffect(() => {
    if (guardado()) return;
    const m = matchMedia(PEDE_ESCURO);
    const muda = () => {
      if (!guardado()) setTema(m.matches ? 'escuro' : 'claro');
    };
    m.addEventListener('change', muda);
    return () => m.removeEventListener('change', muda);
  }, []);
  const alternar = () =>
    setTema((t) => {
      const novo: Tema = t === 'escuro' ? 'claro' : 'escuro';
      try {
        localStorage.setItem(CHAVE, novo);
      } catch {
        // sem localStorage, a troca vale só até fechar a página
      }
      return novo;
    });
  return [tema, alternar];
}
