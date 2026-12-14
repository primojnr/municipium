// Estado da comparação: as cidades, os pesos e indicadores que o usuário escolheu, os lugares que
// importam para ele, e as notas que saem disso. As escolhas ficam guardadas no navegador.

import { useCallback, useEffect, useMemo, useState } from 'react';
import dados from '../data/cidades.json';
import { confianca, type Confianca } from '../rank/confidence';
import { cortesDoGrupo, posicoes, type CortesGrupo } from '../rank/cores';
import { CATEGORIA_ANTIGA, CATEGORIAS, INDICADOR_ANTIGO, PESO_CATEGORIA, INDICADORES, indicadorLugar, tabela, type Cidade, type Indicador, type Lugar } from '../rank/indicators';
import { atualizarRespostas, pesosDoPerfil, type PesosPerfil, type Respostas } from '../rank/lifestyle';
import type { ResumoRegiao } from '../rank/profile';
import { pontuar, ranking, referencias, type Resultado } from '../rank/score';

const CHAVE = 'municipium:comparacao';

export interface Preferencias {
  pesos: Record<string, number>;
  /** peso de cada indicador dentro da categoria (vem do questionário); ausente = 1 */
  pesosInd: Record<string, number>;
  desligados: string[];
  lugares: Lugar[];
  /** até 4 cidades escolhidas para ver lado a lado */
  escolhidas: string[];
  /** respostas do questionário de estilo de vida (null = não respondeu) */
  perfil: Respostas | null;
  /** a estrutura das categorias em que os pesos foram guardados (ausente = antes das nove categorias; ver VERSAO) */
  versao?: number;
}

/** Quantas cidades cabem lado a lado. */
export const MAX_LADO_A_LADO = 4;

/**
 * 2 = as nove categorias de 2026-12-06 (Andar, Chegar, Encontrar…); 3 = Pagar, a décima, de 2026-12-07; 4 = o
 * tempo até um voo no lugar do aeroporto e dos destinos, também de 2026-12-07 (o questionário pesava esses dois);
 * 5 = a terra baixa, que "muitos anos" passou a puxar, ainda em 2026-12-07; 6 = os dias confortáveis no lugar
 * de dias sem calor, noites sem frio e dias sem abafamento, no mesmo dia (calor e frio viraram uma resposta);
 * 7 = as doze categorias de 2026-12-08 (Circular e Chegar, Estar a salvo e Resistir, Trabalhar); 8 = a área de
 * risco e a segurança da água em Estar a salvo, no mesmo dia ("enchente, deslizamento ou falta d’água" passou a
 * puxar os dois itens); 9 = os dias de ar seco em Respirar, também no mesmo dia ("Ar poluído ou seco" puxa o item);
 * 10 = os itens injustos fora da nota, em 2026-12-14 (as respostas que puxavam a distância até o centro, o ponto de
 * ônibus, a passagem, o IPTU, o CAPS e a UTI passaram a puxar o tem perto de casa e a UTI ao alcance); 11 = o roubo
 * em Estar a salvo, no mesmo dia ("Violência" puxa o item); 12 = a ladeira em Andar, também no mesmo dia ("A pé ou
 * de bicicleta", filhos pequenos e alguém idoso puxam o item).
 */
const VERSAO = 12;

const VAZIO: Preferencias = { pesos: {}, pesosInd: {}, desligados: [], lugares: [], escolhidas: [], perfil: null, versao: VERSAO };

/**
 * Pesos guardados com os ids de categoria antigos passam para os novos quando a categoria virou uma só; o peso
 * de categoria que se dividiu ou saiu da nota é esquecido.
 */
function pesosAtuais(pesos: Record<string, number>): Record<string, number> {
  const validas = new Set<string>(CATEGORIAS.map((k) => k.id));
  const novos: Record<string, number> = {};
  for (const [id, peso] of Object.entries(pesos)) {
    const novo = id in CATEGORIA_ANTIGA ? CATEGORIA_ANTIGA[id] : id;
    if (novo && validas.has(novo)) novos[novo] = peso;
  }
  return novos;
}

/** Ids de indicador antigos passam para os novos (Moradia passou a medir o que falta). */
const idAtual = (id: string) => INDICADOR_ANTIGO[id] ?? id;

function ler(): Preferencias {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE) ?? 'null');
    if (!p) return VAZIO;
    const codigos = new Set(CIDADES.map((c) => String(c.codigo)));
    // guardado numa estrutura anterior: quem respondeu o questionário tem os pesos refeitos pelas respostas
    // (que valem na estrutura nova); os outros, os pesos que passam para uma categoria só
    const refeitos = p.versao !== VERSAO && p.perfil ? pesosDoPerfil(p.perfil) : null;
    return {
      ...VAZIO,
      ...p,
      versao: VERSAO,
      perfil: p.perfil ? atualizarRespostas(p.perfil) : null,
      pesos: refeitos ? refeitos.pesos : pesosAtuais(p.pesos ?? {}),
      pesosInd: refeitos ? refeitos.pesosInd : Object.fromEntries(Object.entries(p.pesosInd ?? {}).map(([id, w]) => [idAtual(id), w])),
      desligados: (p.desligados ?? []).map(idAtual),
      escolhidas: (p.escolhidas ?? []).filter((x: string) => codigos.has(x)) };
  } catch {
    return VAZIO;
  }
}

export const CIDADES = dados.cidades as unknown as Cidade[];
export const DATA_DADOS = dados.gerado;
/** Números do Brasil e das regiões (mesorregiões) das cidades, para a leitura regional. */
export const BRASIL = (dados as unknown as { brasil: ResumoRegiao }).brasil;
export const REGIOES = (dados as unknown as { regioes: Record<string, ResumoRegiao> }).regioes ?? {};

export interface Comparacao {
  cidades: Cidade[];
  indicadores: Indicador[];
  resultados: Record<string, Resultado>;
  /** referência de cada indicador que dá nota: a média das 10% melhores do grupo (vale 100) */
  refs: Record<string, number>;
  /** códigos das cidades, da melhor para a pior */
  ordem: string[];
  /** posição de cada cidade, dividida por quem tem a mesma nota na tela (quatro com 78 são todas 1ª) */
  posicao: Record<string, number>;
  /** cortes das cores (acima ou abaixo do comum no grupo) da nota final, de cada categoria e de cada indicador */
  cortes: CortesGrupo;
  prefs: Preferencias;
  /** quanto dá para confiar na nota de cada cidade (dados que existem e quão recentes) */
  confiancas: Record<string, Confianca>;
  setPeso: (categoria: string, peso: number) => void;
  alternar: (indicador: string) => void;
  addLugar: (l: Lugar) => void;
  removerLugar: (id: string) => void;
  restaurar: () => void;
  /** põe ou tira uma cidade do lado a lado */
  escolher: (code: string) => void;
  setEscolhidas: (codes: string[]) => void;
  /** aplica as respostas do questionário (troca os pesos) */
  aplicarPerfil: (r: Respostas) => void;
  /** notas e ordem com outros pesos, sem mudar os do usuário (o questionário mostra ao vivo) */
  simular: (pp: PesosPerfil) => { resultados: Record<string, Resultado>; ordem: string[]; posicao: Record<string, number> };
}

// a confiança olha só os indicadores do comparador (os lugares do usuário são distâncias calculadas agora)
const CONFIANCAS: Record<string, Confianca> = Object.fromEntries(CIDADES.map((c) => [String(c.codigo), confianca(c, INDICADORES)]));

export function useComparacao(): Comparacao {
  const [prefs, setPrefs] = useState<Preferencias>(ler);
  useEffect(() => {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(prefs));
    } catch {
      // navegador sem armazenamento: as escolhas valem só até fechar
    }
  }, [prefs]);

  const indicadores = useMemo(() => [...INDICADORES, ...prefs.lugares.map(indicadorLugar)], [prefs.lugares]);
  const t = useMemo(() => tabela(CIDADES, indicadores), [indicadores]);
  const resultados = useMemo(
    () => pontuar(indicadores, t, { base: PESO_CATEGORIA, pesos: prefs.pesos, pesosIndicador: prefs.pesosInd, desligados: new Set(prefs.desligados) }),
    [indicadores, t, prefs.pesos, prefs.pesosInd, prefs.desligados],
  );
  const ordem = useMemo(() => ranking(resultados), [resultados]);
  const posicao = useMemo(() => posicoes(ordem, resultados), [ordem, resultados]);
  const refs = useMemo(() => referencias(indicadores, t), [indicadores, t]);
  const cortes = useMemo(() => cortesDoGrupo(resultados), [resultados]);
  const simular = useCallback(
    (pp: PesosPerfil) => {
      const r = pontuar(indicadores, t, { base: PESO_CATEGORIA, pesos: pp.pesos, pesosIndicador: pp.pesosInd });
      const o = ranking(r);
      return { resultados: r, ordem: o, posicao: posicoes(o, r) };
    },
    [indicadores, t],
  );

  const setPeso = useCallback((categoria: string, peso: number) => setPrefs((p) => ({ ...p, pesos: { ...p.pesos, [categoria]: peso } })), []);
  const alternar = useCallback(
    (id: string) =>
      setPrefs((p) => {
        // desligado pelo perfil (peso zero): ligar volta o peso para 1
        if (p.pesosInd[id] === 0) {
          const { [id]: _, ...resto } = p.pesosInd;
          return { ...p, pesosInd: resto, desligados: p.desligados.filter((x) => x !== id) };
        }
        return { ...p, desligados: p.desligados.includes(id) ? p.desligados.filter((x) => x !== id) : [...p.desligados, id] };
      }),
    [],
  );
  const addLugar = useCallback((l: Lugar) => setPrefs((p) => (p.lugares.some((x) => x.id === l.id) ? p : { ...p, lugares: [...p.lugares, l] })), []);
  const removerLugar = useCallback(
    (id: string) => setPrefs((p) => ({ ...p, lugares: p.lugares.filter((x) => x.id !== id), desligados: p.desligados.filter((x) => x !== `lugar:${id}`) })),
    [],
  );
  const restaurar = useCallback(() => setPrefs((p) => ({ ...VAZIO, lugares: p.lugares, escolhidas: p.escolhidas })), []);
  const escolher = useCallback(
    (code: string) =>
      setPrefs((p) =>
        p.escolhidas.includes(code)
          ? { ...p, escolhidas: p.escolhidas.filter((x) => x !== code) }
          : p.escolhidas.length >= MAX_LADO_A_LADO
            ? p
            : { ...p, escolhidas: [...p.escolhidas, code] },
      ),
    [],
  );
  const setEscolhidas = useCallback((codes: string[]) => setPrefs((p) => ({ ...p, escolhidas: codes.slice(0, MAX_LADO_A_LADO) })), []);
  const aplicarPerfil = useCallback(
    (r: Respostas) => setPrefs((p) => ({ ...p, perfil: r, desligados: [], ...pesosDoPerfil(r) })),
    [],
  );

  return { cidades: CIDADES, indicadores, resultados, refs, ordem, posicao, cortes, prefs, confiancas: CONFIANCAS, setPeso, alternar, addLugar, removerLugar, restaurar, escolher, setEscolhidas, aplicarPerfil, simular };
}

/** Todos os municípios do Brasil (código, nome, UF, lat, lon), para achar o lugar clicado no globo. */
export type Municipio = [number, string, string, number, number];
let municipios: Promise<Municipio[]> | null = null;
export function carregarMunicipios(): Promise<Municipio[]> {
  municipios ??= fetch(`${import.meta.env.BASE_URL}municipios.json`).then((r) => {
    if (!r.ok) throw new Error('lista de municípios');
    return r.json();
  });
  return municipios;
}

/** Sede de município mais perto de um ponto (só no Brasil: a mais de 60 km, nada). */
export function municipioMaisPerto(lista: Municipio[], lat: number, lon: number): Municipio | null {
  let best: Municipio | null = null, bd = Infinity;
  const k = Math.cos((lat * Math.PI) / 180);
  for (const m of lista) {
    const d = (m[3] - lat) ** 2 + ((m[4] - lon) * k) ** 2;
    if (d < bd) { bd = d; best = m; }
  }
  return Math.sqrt(bd) * 111 > 60 ? null : best;
}

/** "1º", "2º"… */
export const ordinal = (n: number) => `${n}º`;
