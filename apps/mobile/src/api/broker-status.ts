import { SITE_MEASUREMENT_PERIOD_S } from "@solar/contracts";
import { useQuery } from "@tanstack/react-query";

import { dataSource } from "../data";
import { useConnectivity } from "./connectivity";

/** Interrogation de `GET /v1/health` : au rythme des mesures du site. */
const HEALTH_REFRESH_MS = SITE_MEASUREMENT_PERIOD_S * 1000;

/**
 * Le broker MQTT de l'API est-il en panne (#145) ? Vrai seulement si l'API répond `broker: down`
 * et que le téléphone a du réseau : hors ligne, c'est le bandeau réseau qui s'affiche, et une
 * API injoignable ne dit rien du broker. La requête est interrogée au premier plan seulement
 * (le `focusManager` suspend `refetchInterval` en arrière-plan, #111) ; elle n'a pas de copie
 * locale, un ancien état « en panne » n'ayant aucun sens plus tard.
 */
export function useBrokerDown(): boolean {
  const { online } = useConnectivity();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => dataSource.getHealth(),
    enabled: online,
    refetchInterval: HEALTH_REFRESH_MS,
  });
  return online && !health.isError && health.data?.broker === "down";
}
