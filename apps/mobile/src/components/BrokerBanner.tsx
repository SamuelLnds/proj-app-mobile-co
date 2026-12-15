import { Banner } from "./primitives";

/**
 * Bandeau « Broker MQTT indisponible » (#145) : l'API ne reçoit plus rien des objets, leur état
 * est donc inconnu (ce n'est pas la même chose qu'un objet hors ligne). Le gabarit `Screen`
 * l'affiche quand `useBrokerDown()` est vrai ; il est distinct du bandeau « Hors ligne » (#37).
 */
export function BrokerBanner() {
  return (
    <Banner
      tone="warning"
      title="Broker MQTT indisponible"
      text="Données en pause : l'état des objets est inconnu."
    />
  );
}
