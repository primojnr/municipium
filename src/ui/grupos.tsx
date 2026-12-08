// Os grupos de categorias (a rua, o básico, a proteção) e o ícone de cada categoria. Os grupos só
// organizam a leitura; a nota final continua a média das categorias.

import {
  Briefcase, Building2, Bus, CloudSun, Footprints, GraduationCap, HeartPulse, House, Info, LifeBuoy, Plane, Route,
  ShieldCheck, Umbrella, Users, Wallet, Wind,
  type LucideIcon,
} from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { CATEGORIAS, GRUPOS } from '../rank/indicators';

export type Categoria = (typeof CATEGORIAS)[number];

/** Nome do grupo de uma categoria. */
export const nomeGrupo = (k: Categoria) => GRUPOS.find((g) => g.id === k.grupo)!.nome;

/** Ícone de cada grupo, de cada categoria e das seções que só informam. */
export const ICONE_CATEGORIA: Record<string, LucideIcon> = {
  rua: Route,
  basico: Building2,
  protecao: Umbrella,
  andar: Footprints,
  circular: Bus,
  encontrar: Users,
  ligacao: Plane,
  morar: House,
  pagar: Wallet,
  trabalhar: Briefcase,
  aprender: GraduationCap,
  cuidar: HeartPulse,
  salvo: ShieldCheck,
  resistir: LifeBuoy,
  respirar: Wind,
  clima: CloudSun,
  info: Info,
};

/** Itens de uma lista de categorias, com o nome do grupo antes de cada grupo. */
export function listaPorGrupo(item: (k: Categoria) => ReactNode) {
  return GRUPOS.map((g) => (
    <Fragment key={g.id}>
      <li className="grupo-label">{g.nome}</li>
      {CATEGORIAS.filter((k) => k.grupo === g.id).map(item)}
    </Fragment>
  ));
}
