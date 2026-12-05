// Abrir uma cidade pelo mapa: a própria tela da cidade, já montada, cresce a partir da etiqueta até cobrir
// a tela, por cima do mapa (View Transitions do navegador), e os blocos dela entram um depois do outro. Onde o navegador não tem isso, abre direto.

const DURA = 420;
/** Quanto tempo os blocos da cidade levam para terminar de entrar (as regras .montando do CSS). */
export const MONTAGEM = 1000;
let abrindo = false;

/** A abertura pelo mapa está em andamento: a troca de tela não começa outra transição por cima. */
export const expandindo = () => abrindo;

export const semMovimento = () => !document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Liga a entrada em sequência dos blocos da cidade (as regras .montando do CSS). */
let desmontar = 0;
export function montar() {
  document.documentElement.classList.add('montando');
  window.clearTimeout(desmontar);
  desmontar = window.setTimeout(() => document.documentElement.classList.remove('montando'), MONTAGEM);
}

export function abrirExpandindo(origem: DOMRect, abrir: () => void) {
  if (abrindo) return;
  if (semMovimento()) return abrir();
  abrindo = true;

  const raiz = document.documentElement;
  raiz.classList.add('abrindo-cidade');
  montar();
  // o endereço muda e o React monta a tela logo depois; só então o navegador fotografa a tela nova
  const t = document.startViewTransition(
    () =>
      new Promise<void>((pronto) => {
        window.addEventListener('hashchange', () => window.setTimeout(pronto, 30), { once: true });
        abrir();
      }),
  );

  const { clientWidth: w } = raiz;
  const h = window.innerHeight;
  const recorte = `inset(${origem.top}px ${w - origem.right}px ${h - origem.bottom}px ${origem.left}px round 16px)`;
  t.ready
    .then(() => {
      raiz.animate(
        [{ clipPath: recorte }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }],
        { duration: DURA, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'both', pseudoElement: '::view-transition-new(root)' },
      );
    })
    // transição pulada pelo navegador: a tela já abriu, só não há movimento
    .catch(() => {});
  t.finished.finally(() => {
    raiz.classList.remove('abrindo-cidade');
    abrindo = false;
  });
}
