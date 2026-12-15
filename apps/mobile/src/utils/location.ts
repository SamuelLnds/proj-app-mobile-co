import type * as ExpoLocation from "expo-location";

import { dataSource } from "../data";

/** Position du téléphone, et précision annoncée (m). */
export type Position = { latitude: number; longitude: number; accuracy: number };

/** La localisation est refusée : l'écran propose alors de saisir la position à la main (#63). */
export class LocationRefusedError extends Error {
  constructor() {
    super(
      "La localisation est refusée. Autorisez-la dans Réglages › Applications › Solar › Autorisations, puis réessayez.",
    );
    this.name = "LocationRefusedError";
  }
}

/** Chargement de expo-location, remplaçable dans les tests (pas d'import dynamique avec jest). */
export const locationLoader = {
  load: (): Promise<typeof ExpoLocation> => import("expo-location"),
};

/**
 * Délai maximal d'attente de la position GPS (ms). Sans lui, en intérieur ou sans signal,
 * `getCurrentPositionAsync` n'aboutit jamais et le bouton reste bloqué en recherche.
 */
export const LOCATION_TIMEOUT_MS = 20_000;

/**
 * Position du téléphone pour placer ou ajouter un panneau (#62, #63, D020). Avec les données
 * d'exemple, elle est simulée près du site ; avec l'API, c'est la vraie position GPS
 * (expo-location, chargé à la demande).
 */
export async function locatePhone(site: {
  latitude: number;
  longitude: number;
}): Promise<Position> {
  if (dataSource.kind === "mock") {
    return { latitude: site.latitude - 0.00006, longitude: site.longitude + 0.0004, accuracy: 4 };
  }
  let Location: typeof ExpoLocation;
  try {
    // Chargé à la demande : une version de l'app sans ce module ne plante pas au démarrage.
    Location = await locationLoader.load();
  } catch {
    throw new Error("La localisation n'est pas disponible dans cette version de l'app.");
  }
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") throw new LocationRefusedError();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            "La position n'a pas pu être obtenue à temps. Le GPS capte mal en intérieur : réessayez à l'extérieur.",
          ),
        ),
      LOCATION_TIMEOUT_MS,
    );
  });
  const { coords } = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest }),
    timeout,
  ]).finally(() => clearTimeout(timer));
  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    accuracy: Math.round(coords.accuracy ?? 0),
  };
}
