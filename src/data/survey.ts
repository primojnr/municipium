// Levantamento do ponto marcado no globo: relevo e água da área inicial e da região, tudo junto.
// Começa assim que o jogador marca o ponto, então quando ele confirma o lugar já está pronto.
// Marcar outro ponto cancela o levantamento anterior.

import { fetchClimate, type Climate } from './climate';
import type { LatLon } from './geo';
import { addWater, HORIZON_HALF, loadRelief, MAX_RADIUS, readLayer, START_RADIUS, type Layer } from './place';
import type { TerrainStats } from './stats';

export interface SurveyState {
  center: LatLon;
  /** Área inicial, jogável. */
  detail: Layer | null;
  /** Arredores, 50 km de lado. */
  horizon: Layer | null;
  /** Leitura da área inicial e da área até onde a cidade pode crescer. */
  stats: TerrainStats | null;
  region: TerrainStats | null;
  /** Clima de dez anos (chega depois do terreno; null enquanto não chegou ou se falhou). */
  climate: Climate | null;
  climateFailed: boolean;
  progress: string;
  error: string | null;
}

/** Zoom do mapa do OpenStreetMap para a água: 14 traz córregos; 11 basta para 50 km. */
const DETAIL_WATER_ZOOM = 14;
const HORIZON_WATER_ZOOM = 11;

export class Survey {
  private readonly ctrl = new AbortController();
  state: SurveyState;

  constructor(center: LatLon, private readonly onChange: (s: SurveyState) => void) {
    this.state = { center, detail: null, horizon: null, stats: null, region: null, climate: null, climateFailed: false, progress: 'Lendo o terreno…', error: null };
    void this.run();
    fetchClimate(center, this.ctrl.signal).then(
      (climate) => this.set({ climate }),
      () => this.set({ climateFailed: true }),
    );
  }

  cancel(): void {
    this.ctrl.abort();
  }

  private set(patch: Partial<SurveyState>): void {
    if (this.ctrl.signal.aborted) return;
    this.state = { ...this.state, ...patch };
    this.onChange(this.state);
  }

  /** Relevo e depois água; se a água falhar, fica o mar tirado do relevo. */
  private async layer(half: number, zoom: number): Promise<Layer> {
    const relief = await loadRelief(this.state.center, half);
    try {
      return await addWater(relief, this.state.center, zoom, this.ctrl.signal);
    } catch {
      return { ...relief, waterSource: 'falhou' };
    }
  }

  private async run(): Promise<void> {
    try {
      const [detail, horizon] = await Promise.all([this.layer(START_RADIUS, DETAIL_WATER_ZOOM), this.layer(HORIZON_HALF, HORIZON_WATER_ZOOM)]);
      this.set({ detail, horizon, stats: readLayer(detail), region: readLayer(horizon, MAX_RADIUS), progress: '' });
    } catch (e) {
      this.set({ error: e instanceof Error ? e.message : 'O terreno não carregou.' });
    }
  }
}
