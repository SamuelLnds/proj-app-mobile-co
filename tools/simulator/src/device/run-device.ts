// Entrées-sorties du mode objet du site : publication du statut, des mesures et de l'état, lecture des consignes
// et des commandes d'orientation (suiveur, bonus #59).
import {
  MESSAGE_VERSION,
  SITE_MEASUREMENT_PERIOD_S,
  SetpointSchema,
  setpointTopic,
  siteMeasurementsTopic,
  stateTopic,
  statusTopic,
  TrackerCommandSchema,
  trackerCommandTopic,
  trackerStateTopic,
  type ControlState,
  type DeviceStatus,
  type TrackerState,
} from "@solar/contracts";
import type { MqttClient } from "mqtt";
import { SiteDevice } from "./site-device";
import { Tracker } from "./tracker";

/** Version du firmware simulée, annoncée avec `online`. */
export const SIMULATED_FIRMWARE_VERSION = "simulator";
/** Période du tick de l'algorithme (s), comme l'ESP32. */
export const DEVICE_TICK_PERIOD_S = 1;

/** Le client MQTT réduit à ce dont le mode objet a besoin (facilite les tests). */
export type DeviceClient = Pick<MqttClient, "publish" | "subscribe" | "on" | "connected">;

/** Options de publication de `status` et `state` : retained, QoS 1. */
const RETAINED_QOS1 = { qos: 1, retain: true } as const;

/** Démarre le mode objet ; renvoie la fonction d'arrêt de la minuterie. */
export function startDeviceMode(
  client: DeviceClient,
  siteCode: string,
  now: () => Date = () => new Date(),
): () => void {
  const device = new SiteDevice();
  const tracker = new Tracker();
  const topics = {
    status: statusTopic(siteCode),
    measurements: siteMeasurementsTopic(siteCode),
    setpoint: setpointTopic(siteCode),
    state: stateTopic(siteCode),
    trackerCommand: trackerCommandTopic(siteCode),
    trackerState: trackerStateTopic(siteCode),
  };

  const publishState = (state: ControlState): void => {
    client.publish(topics.state, JSON.stringify(state), RETAINED_QOS1);
  };
  const publishTrackerState = (state: TrackerState): void => {
    client.publish(topics.trackerState, JSON.stringify(state), RETAINED_QOS1);
  };

  /** Lit un message JSON ; `null` (avec un avertissement) s'il est illisible. */
  const readJson = (payload: Buffer, label: string): unknown => {
    try {
      return JSON.parse(payload.toString());
    } catch {
      console.warn(`[simulator] ${label} ignorée : JSON invalide`);
      return null;
    }
  };

  // À chaque (re)connexion : annonce en ligne, abonnement aux consignes, état courant.
  client.on("connect", () => {
    const online: DeviceStatus = {
      v: MESSAGE_VERSION,
      status: "online",
      firmwareVersion: SIMULATED_FIRMWARE_VERSION,
    };
    client.publish(topics.status, JSON.stringify(online), RETAINED_QOS1);
    client.subscribe(topics.setpoint, { qos: 1 });
    client.subscribe(topics.trackerCommand, { qos: 1 });
    publishState(device.controlState(now()));
    publishTrackerState(tracker.state(now()));
  });

  client.on("message", (topic, payload) => {
    if (topic === topics.trackerCommand) {
      const json = readJson(payload, "Commande d'orientation");
      if (json === null) return;
      const parsed = TrackerCommandSchema.safeParse(json);
      if (!parsed.success) {
        console.warn(
          `[simulator] Commande d'orientation ignorée : ${parsed.error.issues[0]?.message ?? "format invalide"}`,
        );
        return;
      }
      publishTrackerState(tracker.receiveCommand(parsed.data, now()));
      return;
    }
    if (topic !== topics.setpoint) return;
    const json = readJson(payload, "Consigne");
    if (json === null) return;
    const parsed = SetpointSchema.safeParse(json);
    if (!parsed.success) {
      console.warn(
        `[simulator] Consigne ignorée : ${parsed.error.issues[0]?.message ?? "format invalide"}`,
      );
      return;
    }
    publishState(device.receiveSetpoint(parsed.data, now()));
  });

  let ticks = 0;
  const ticksPerMeasurement = SITE_MEASUREMENT_PERIOD_S / DEVICE_TICK_PERIOD_S;
  const timer = setInterval(() => {
    if (!client.connected) return;
    const changed = device.tick(DEVICE_TICK_PERIOD_S, now());
    if (changed) publishState(changed);
    const { hour, irradiance } = device.sun();
    const moved = tracker.tick(irradiance, hour, now());
    if (moved) publishTrackerState(moved);
    ticks += 1;
    if (ticks % ticksPerMeasurement === 0) {
      client.publish(topics.measurements, JSON.stringify(device.measurement(now())), { qos: 0 });
    }
  }, DEVICE_TICK_PERIOD_S * 1000);

  return () => clearInterval(timer);
}
