// Nome da região mais próxima de um ponto, pelo Nominatim (OpenStreetMap). Serve só de rótulo:
// o jogo não usa a cidade real, só sabe "perto de onde" o jogador está.
// Regra do serviço: no máximo um pedido por segundo, então os pedidos esperam a vez.

import type { LatLon } from './geo';

let last = 0;

export interface NearName {
  /** Lugar mais próximo (cidade, vila ou município). */
  name: string | null;
  /** Estado e país, quando houver. */
  region: string | null;
}

interface NominatimReverse {
  address?: Record<string, string>;
  name?: string;
}

/** Extrai um rótulo curto da resposta do Nominatim. */
export function pickNames(json: NominatimReverse): NearName {
  const a = json.address ?? {};
  const name = a.city ?? a.town ?? a.village ?? a.municipality ?? a.hamlet ?? a.county ?? json.name ?? null;
  const region = [a.state, a.country].filter(Boolean).join(', ') || null;
  return { name: name || null, region };
}

export async function nearName(p: LatLon, signal?: AbortSignal): Promise<NearName> {
  const wait = Math.max(0, last + 1100 - Date.now());
  last = Date.now() + wait;
  if (wait) await new Promise((r) => setTimeout(r, wait));
  if (signal?.aborted) throw new DOMException('cancelado', 'AbortError');
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=pt-BR&lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Nominatim respondeu ${res.status}`);
  return pickNames(await res.json());
}
