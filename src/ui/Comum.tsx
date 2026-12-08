// Peças comuns às telas: o topo (voltar, título, ações), os créditos das fontes e a busca de município
// para marcar os lugares que importam.

import { ArrowLeft, MapPin, Moon, Plus, Search, Sun, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { carregarMunicipios, type Comparacao, type Municipio } from './compare';
import { ICON, ICON_SMALL } from './icons';
import { useTema } from './tema';

/** Topo de toda tela que não é a inicial: voltar, a marca, o título e as ações à direita. */
export function Topo({ onBack, titulo, fixo, children }: { onBack: () => void; titulo?: ReactNode; fixo?: ReactNode; children?: ReactNode }) {
  return (
    <header className="topo">
      <button type="button" className="btn-icone" title="Voltar" aria-label="Voltar" onClick={onBack}>
        <ArrowLeft {...ICON} />
      </button>
      {titulo && <h1 className="topo-titulo">{titulo}</h1>}
      {fixo}
      <span className="cresce" />
      {children && <div className="topo-acoes">{children}</div>}
      <BotaoTema />
    </header>
  );
}

/** Troca entre o tema claro e o escuro. */
export function BotaoTema() {
  const [tema, alternar] = useTema();
  const rotulo = tema === 'escuro' ? 'Usar o tema claro' : 'Usar o tema escuro';
  return (
    <button type="button" className="btn-icone" title={rotulo} aria-label={rotulo} onClick={alternar}>
      {tema === 'escuro' ? <Sun {...ICON} /> : <Moon {...ICON} />}
    </button>
  );
}

/** Créditos das fontes de dados, no pé de toda tela. */
export function Creditos() {
  return (
    <footer className="creditos">
      Dados: IBGE (Censo 2022, grade estatística, MUNIC, malhas), INEP, Ministério da Saúde, DataSUS, Ipea, TSE, DIEESE, FipeZAP, Chaves na Mão, ANP,
      ANEEL, SINISA, Tesouro Nacional (SICONFI), ANAC, ANTAQ, Ministério do Turismo, MIDR (S2iD), Serviço Geológico do Brasil,
      ANA (Atlas Águas), MapBiomas, Natural Earth. Relevo: FABDEM (Universidade de Bristol, CC BY-NC-SA 4.0), sobre o Copernicus
      WorldDEM-30 © DLR e Airbus. Clima: ERA5 e CMIP6 via Open-Meteo, CAMS. Mapas e tempo de estrada (OSRM) da OpenStreetMap: © colaboradores do OpenStreetMap.
    </footer>
  );
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Lugares que importam: a pessoa procura um município pelo nome e ele entra como distância em Chegar (no
 * painel de pesos do ranking; desde 2026-12-08 o questionário não pergunta mais). Mostra os já marcados, com o botão de tirar.
 */
export function Lugares({ cmp }: { cmp: Comparacao }) {
  const [lista, setLista] = useState<Municipio[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [q, setQ] = useState('');
  const id = useId();
  useEffect(() => {
    carregarMunicipios().then(setLista, () => setFalhou(true));
  }, []);
  const achados = useMemo(() => {
    const t = semAcento(q.trim());
    if (!lista || t.length < 2) return [];
    const comeca = lista.filter((m) => semAcento(m[1]).startsWith(t));
    const contem = lista.filter((m) => !semAcento(m[1]).startsWith(t) && semAcento(m[1]).includes(t));
    return [...comeca, ...contem].slice(0, 6);
  }, [lista, q]);

  return (
    <div className="lugares">
      <label className="campo" htmlFor={id}>
        <Search {...ICON_SMALL} />
        <input
          id={id}
          type="search"
          placeholder={falhou ? 'A lista de municípios não carregou' : 'Procure um município'}
          disabled={falhou}
          value={q}
          autoComplete="off"
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      {achados.length > 0 && (
        <ul className="lugares-achados">
          {achados.map((m) => {
            const ja = cmp.prefs.lugares.some((l) => l.id === String(m[0]));
            return (
              <li key={m[0]}>
                <button
                  type="button"
                  disabled={ja}
                  onClick={() => {
                    cmp.addLugar({ id: String(m[0]), nome: m[1], lat: m[3], lon: m[4] });
                    setQ('');
                  }}
                >
                  <Plus {...ICON_SMALL} />
                  <span>{m[1]}</span>
                  <small>{m[2]}</small>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {cmp.prefs.lugares.length > 0 && (
        <ul className="lugares-marcados" aria-label="Lugares que importam">
          {cmp.prefs.lugares.map((l) => (
            <li key={l.id}>
              <MapPin {...ICON_SMALL} />
              <span>{l.nome}</span>
              <button type="button" className="btn-icone pequeno" title={`Tirar ${l.nome}`} aria-label={`Tirar ${l.nome}`} onClick={() => cmp.removerLugar(l.id)}>
                <X {...ICON_SMALL} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
