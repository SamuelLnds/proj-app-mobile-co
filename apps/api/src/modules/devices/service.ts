// Suivi du statut des objets (séquence 4.4 et diagramme 5.2 de l'UML).
import {
  DEVICE_OFFLINE_GRACE_S,
  DEVICE_SILENCE_TIMEOUT_S,
  type DeviceStatus,
} from "@solar/contracts";
import type { FastifyBaseLogger } from "fastify";
import type { DeviceRow, DevicesRepository } from "./repository";
import { nextDeviceStatus } from "./status";

export interface DevicesService {
  /**
   * Message du topic `status` (connexion de l'objet ou Last Will).
   * `retained` : message rejoué par le broker à l'abonnement, donc possiblement périmé : il ne
   * change ni le statut ni les alertes (seulement la version du firmware).
   * Un `offline` frais n'est appliqué qu'après `DEVICE_OFFLINE_GRACE_S`, et abandonné si l'API
   * perd le broker ou reçoit un message de l'objet entre-temps (#164).
   */
  recordStatus: (
    siteCode: string,
    message: DeviceStatus,
    receivedAt: Date,
    retained?: boolean,
  ) => Promise<void>;
  /** Tout autre message reçu de l'objet du site : il est en ligne. */
  recordActivity: (siteId: string, receivedAt: Date) => Promise<void>;
  /** Idem, pour un message dont on ne connaît que le code du site (état appliqué). */
  recordActivityForSiteCode: (siteCode: string, receivedAt: Date) => Promise<void>;
  /**
   * Passe hors ligne les objets silencieux ; renvoie ceux qui ont changé (planificateur).
   * Sans effet tant que le client MQTT de l'API est déconnecté, et pendant `DEVICE_SILENCE_TIMEOUT_S`
   * après sa reconnexion : un broker en panne n'est pas un objet hors ligne (#145).
   */
  checkSilence: (now: Date) => Promise<DeviceRow[]>;
}

/** Alertes liées au statut de l'objet, ouvertes et résolues par le moteur d'alertes. */
export interface DeviceAlerts {
  deviceOffline: (siteId: string) => Promise<void>;
  deviceOnline: (siteId: string, at: Date) => Promise<void>;
}

export function createDevicesService(
  repository: DevicesRepository,
  logger: FastifyBaseLogger,
  alerts: DeviceAlerts = { deviceOffline: async () => {}, deviceOnline: async () => {} },
  /** État de la connexion de l'API au broker (par défaut : toujours connecté). */
  isBrokerConnected: () => boolean = () => true,
): DevicesService {
  // Le planificateur observe l'état du broker à chaque passage : une coupure est détectée par
  // `brokerWasDown`, et le silence ne reprend qu'à `silenceResumesAt`.
  let brokerWasDown = false;
  let silenceResumesAt: Date | null = null;
  // Last Will `offline` en attente du délai de grâce, par identifiant d'objet.
  const pendingOffline = new Map<string, NodeJS.Timeout>();

  /** Un message frais de l'objet prouve qu'il est connecté : le Last Will en attente est périmé. */
  function cancelPendingOffline(device: DeviceRow, siteCode?: string) {
    const timer = pendingOffline.get(device.id);
    if (!timer) return;
    clearTimeout(timer);
    pendingOffline.delete(device.id);
    logger.info(
      { siteCode, siteId: device.siteId },
      "Last Will abandonné : l'objet a publié pendant le délai de grâce",
    );
  }

  async function applyOffline(deviceId: string, siteCode: string) {
    pendingOffline.delete(deviceId);
    if (!isBrokerConnected()) {
      // Un broker qui s'arrête publie le Last Will des clients connectés juste avant de couper.
      logger.warn(
        { siteCode },
        "Last Will abandonné : connexion au broker perdue pendant le délai",
      );
      return;
    }
    const device = await repository.findBySiteCode(siteCode);
    if (!device || device.id !== deviceId || device.status === "offline") return;
    const previous = device.status;
    await repository.update(device.id, { status: nextDeviceStatus(previous, "offline") });
    logger.info({ siteCode, from: previous, to: "offline" }, "Statut de l'objet modifié");
    await alerts.deviceOffline(device.siteId);
  }

  async function markSeen(device: DeviceRow | null, receivedAt: Date) {
    if (!device) return;
    cancelPendingOffline(device);
    const previous = device.status;
    await repository.update(device.id, {
      status: nextDeviceStatus(device.status, "message"),
      lastSeenAt: receivedAt,
    });
    // Seul un objet qui n'était pas en ligne peut avoir une alerte `device_offline` à résoudre.
    if (previous !== "online") await alerts.deviceOnline(device.siteId, receivedAt);
  }

  return {
    async recordStatus(siteCode, message, receivedAt, retained = false) {
      const device = await repository.findBySiteCode(siteCode);
      if (!device) {
        logger.warn({ siteCode }, "Statut ignoré : aucun objet pour ce site");
        return;
      }
      if (retained) {
        // Message rejoué à l'abonnement : peut dater d'avant une coupure. Seuls les messages frais
        // de l'objet décident du statut ; la règle de silence reprend la main sinon.
        logger.info(
          { siteCode, status: message.status },
          "Statut retained rejoué : statut de l'objet inchangé",
        );
        if (message.firmwareVersion) {
          await repository.update(device.id, {
            status: device.status,
            firmwareVersion: message.firmwareVersion,
          });
        }
        return;
      }
      if (message.status === "offline") {
        // Délai de grâce : le broker qui s'arrête publie les Last Will juste avant de couper l'API.
        if (device.status === "offline" || pendingOffline.has(device.id)) return;
        const timer = setTimeout(() => {
          applyOffline(device.id, siteCode).catch((error: unknown) =>
            logger.error({ err: error, siteCode }, "Erreur pendant l'application du Last Will"),
          );
        }, DEVICE_OFFLINE_GRACE_S * 1000);
        timer.unref();
        pendingOffline.set(device.id, timer);
        return;
      }
      cancelPendingOffline(device, siteCode);
      const previous = device.status;
      const status = nextDeviceStatus(previous, message.status);
      await repository.update(device.id, {
        status,
        lastSeenAt: receivedAt,
        ...(message.firmwareVersion && { firmwareVersion: message.firmwareVersion }),
      });
      if (status !== previous) {
        logger.info({ siteCode, from: previous, to: status }, "Statut de l'objet modifié");
        await alerts.deviceOnline(device.siteId, receivedAt);
      }
    },

    async recordActivity(siteId, receivedAt) {
      await markSeen(await repository.findBySiteId(siteId), receivedAt);
    },

    async recordActivityForSiteCode(siteCode, receivedAt) {
      await markSeen(await repository.findBySiteCode(siteCode), receivedAt);
    },

    async checkSilence(now) {
      if (!isBrokerConnected()) {
        if (!brokerWasDown) {
          logger.warn("Broker MQTT déconnecté : la détection des objets silencieux est suspendue");
        }
        brokerWasDown = true;
        return [];
      }
      if (brokerWasDown) {
        // Le silence des objets pendant la coupure ne prouve rien : le délai repart de zéro.
        brokerWasDown = false;
        silenceResumesAt = new Date(now.getTime() + DEVICE_SILENCE_TIMEOUT_S * 1000);
        logger.info(
          `Broker MQTT reconnecté : détection des objets silencieux reprise dans ${DEVICE_SILENCE_TIMEOUT_S} s`,
        );
      }
      if (silenceResumesAt) {
        if (now < silenceResumesAt) return [];
        silenceResumesAt = null;
      }
      const before = new Date(now.getTime() - DEVICE_SILENCE_TIMEOUT_S * 1000);
      const silent = await repository.findSilentOnline(before);
      for (const device of silent) {
        await repository.update(device.id, { status: nextDeviceStatus(device.status, "silence") });
        logger.warn({ siteId: device.siteId }, "Objet silencieux : passé hors ligne");
        await alerts.deviceOffline(device.siteId);
      }
      return silent;
    },
  };
}
