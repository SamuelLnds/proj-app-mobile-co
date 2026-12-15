// Dernier état du suiveur de chaque site, conservé en mémoire (bonus #59, D038).
// Au redémarrage de l'API, il est relu grâce au message `tracker/state` retained du broker.
import type { TrackerState } from "@solar/contracts";

export interface TrackerStateStore {
  get: (siteCode: string) => TrackerState | null;
  set: (siteCode: string, state: TrackerState) => void;
}

export function createTrackerStateStore(): TrackerStateStore {
  const states = new Map<string, TrackerState>();
  return {
    get: (siteCode) => states.get(siteCode) ?? null,
    set: (siteCode, state) => {
      states.set(siteCode, state);
    },
  };
}
