// Mapa vetorial do OpenStreetMap servido pelo OpenFreeMap (sem chave, sem limite, esquema OpenMapTiles).
// Traz costa, rios, lagos, nomes de lugares, ruas, prédios e uso do solo, até o zoom 14.
// Dados © colaboradores do OpenStreetMap; o crédito precisa aparecer na tela.

import { PbfReader } from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';
import { worldPixel, type LatLon } from './geo';
import { TILE, type TileRange } from './terrarium';

export const VECTOR_MAX_ZOOM = 14;
const TILEJSON = 'https://tiles.openfreemap.org/planet';

let template: Promise<string> | null = null;

/** Endereço dos blocos (a versão do mapa muda toda semana, então vem do TileJSON). */
function tileTemplate(): Promise<string> {
  if (!template) {
    template = fetch(TILEJSON)
      .then((r) => {
        if (!r.ok) throw new Error(`OpenFreeMap respondeu ${r.status}`);
        return r.json();
      })
      .then((j: { tiles: string[] }) => j.tiles[0])
      .catch((e) => {
        template = null;
        throw e;
      });
  }
  return template;
}

/** Bloco vetorial; null se não existe (mar aberto sem nada, por exemplo). */
export async function fetchVectorTile(z: number, x: number, y: number, signal?: AbortSignal): Promise<VectorTile | null> {
  const url = (await tileTemplate()).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  const res = await fetch(url, { signal });
  if (res.status === 404 || res.status === 204) return null;
  if (!res.ok) throw new Error(`OpenFreeMap respondeu ${res.status}`);
  return new VectorTile(new PbfReader(new Uint8Array(await res.arrayBuffer())));
}

/** Blocos que cobrem uma caixa geográfica num zoom. */
export function rangeForBounds(b: { south: number; west: number; north: number; east: number }, zoom: number): TileRange {
  const nw = worldPixel({ lat: b.north, lon: b.west }, zoom);
  const se = worldPixel({ lat: b.south, lon: b.east }, zoom);
  return {
    zoom,
    x0: Math.floor(nw.x / TILE),
    x1: Math.floor(se.x / TILE),
    y0: Math.floor(nw.y / TILE),
    y1: Math.floor(se.y / TILE),
  };
}

/** Converte um ponto do bloco (0..extent) para latitude/longitude. */
export function tilePointToLatLon(z: number, x: number, y: number, px: number, py: number, extent: number): LatLon {
  const n = 2 ** z;
  const lon = ((x + px / extent) / n) * 360 - 180;
  const yy = (y + py / extent) / n;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * yy))) * 180) / Math.PI;
  return { lat, lon };
}

/** Nome em português quando o OpenStreetMap tem, senão o nome local. */
export function labelName(p: Record<string, unknown>): string | null {
  const v = p['name:pt'] ?? p['name'] ?? p['name:latin'];
  return typeof v === 'string' && v.trim() ? v : null;
}
