// Planificateur : tâches périodiques de l'API (objets silencieux, délai de réponse aux consignes et
// aux commandes d'orientation,
// expiration des demandes d'enrôlement et des certificats des objets).
import type { FastifyBaseLogger } from "fastify";
import type { DevicesService } from "./modules/devices/service";
import type { EnrollmentService } from "./modules/enrollment/service";
import type { SetpointsService } from "./modules/setpoints/service";
import type { TrackerService } from "./modules/tracker/service";

/** Fréquence de vérification : bien plus courte que les délais de 30 s et 60 s surveillés. */
export const SCHEDULER_PERIOD_MS = 10_000;

export function startScheduler(
  devices: DevicesService,
  setpoints: SetpointsService,
  logger: FastifyBaseLogger,
  now: () => Date = () => new Date(),
  enrollment?: EnrollmentService,
  tracker?: TrackerService,
): () => void {
  const tick = () => {
    const report = (error: unknown) => logger.error({ err: error }, "Erreur du planificateur");
    devices.checkSilence(now()).catch(report);
    setpoints
      .checkResponseTimeouts(now())
      .then((count) => {
        if (count > 0) logger.warn({ count }, "Consignes sans réponse de l'objet");
      })
      .catch(report);
    tracker
      ?.checkResponseTimeouts(now())
      .then((count) => {
        if (count > 0) logger.warn({ count }, "Commandes d'orientation sans réponse de l'objet");
      })
      .catch(report);
    // Demandes d'enrôlement et certificats échus (l'ACL du broker suit).
    enrollment?.expireStale().catch(report);
  };
  // Premier passage immédiat : rattrape les consignes restées `sent` pendant un arrêt de l'API.
  tick();
  const timer = setInterval(tick, SCHEDULER_PERIOD_MS);
  return () => clearInterval(timer);
}
