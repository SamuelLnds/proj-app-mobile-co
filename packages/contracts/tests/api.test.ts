import { describe, expect, it } from "vitest";
import {
  AcceptEnrollmentRequestSchema,
  AlertsQuerySchema,
  EnrollmentRequestSchema,
  EnrollmentSchema,
  EnrollmentStatusResponseSchema,
  FingerprintParamsSchema,
  CreateSetpointRequestSchema,
  ERROR_HTTP_STATUS,
  ErrorCodeSchema,
  ErrorResponseSchema,
  MeasurementQuerySchema,
  PageQuerySchema,
  PanelDetailSchema,
  ROUTES,
  SetpointRecordSchema,
  UpdatePanelRequestSchema,
} from "../src/index";

describe("consigne (POST /v1/sites/{id}/setpoints)", () => {
  const parse = (body: unknown) => CreateSetpointRequestSchema.safeParse(body).success;

  it("refuse batteryShare absente en mode manual", () => {
    expect(parse({ mode: "manual" })).toBe(false);
    expect(parse({ mode: "manual", batteryShare: null })).toBe(false);
  });

  it("accepte batteryShare en mode manual", () => {
    expect(parse({ mode: "manual", batteryShare: 70 })).toBe(true);
    expect(parse({ mode: "manual", batteryShare: 0 })).toBe(true);
    expect(parse({ mode: "manual", batteryShare: 100 })).toBe(true);
  });

  it("refuse batteryShare présente dans les autres modes", () => {
    expect(parse({ mode: "automatic", batteryShare: 50 })).toBe(false);
    expect(parse({ mode: "discharge", batteryShare: 0 })).toBe(false);
  });

  it("accepte l'absence de batteryShare dans les autres modes", () => {
    expect(parse({ mode: "automatic" })).toBe(true);
    expect(parse({ mode: "discharge", batteryShare: null })).toBe(true);
  });

  it("refuse un batteryShare non multiple de 10 ou hors bornes", () => {
    for (const batteryShare of [5, 55, 101, 110, -10, 12.5]) {
      expect(parse({ mode: "manual", batteryShare })).toBe(false);
    }
  });
});

describe("mise à jour d'un panneau (PATCH /v1/panels/{id})", () => {
  const parse = (body: unknown) => UpdatePanelRequestSchema.safeParse(body).success;

  it("accepte un champ seul ou une position complète", () => {
    expect(parse({ name: "Rangée A, panneau 7" })).toBe(true);
    expect(parse({ ratedPowerW: 250 })).toBe(true);
    expect(parse({ latitude: 47.25, longitude: -1.55 })).toBe(true);
  });

  it("exige latitude et longitude ensemble", () => {
    expect(parse({ latitude: 47.25 })).toBe(false);
    expect(parse({ longitude: -1.55 })).toBe(false);
  });

  it("refuse un corps vide et des valeurs invalides", () => {
    expect(parse({})).toBe(false);
    expect(parse({ name: "" })).toBe(false);
    expect(parse({ ratedPowerW: 0 })).toBe(false);
    expect(parse({ latitude: 91, longitude: 0 })).toBe(false);
    expect(parse({ latitude: 0, longitude: 181 })).toBe(false);
  });
});

describe("pagination et courbes", () => {
  it("applique les valeurs par défaut et les bornes de limit", () => {
    expect(PageQuerySchema.parse({}).limit).toBe(20);
    expect(PageQuerySchema.parse({ limit: "100" }).limit).toBe(100);
    expect(PageQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(PageQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
  });

  it("valide les paramètres de alerts", () => {
    expect(AlertsQuerySchema.safeParse({ status: "active" }).success).toBe(true);
    expect(AlertsQuerySchema.safeParse({ status: "closed" }).success).toBe(false);
  });

  it("limite l'écart des courbes à 7 jours et l'intervalle aux valeurs prévues", () => {
    const base = { from: "2026-11-01T00:00:00Z", to: "2026-11-08T00:00:00Z", interval: "1h" };
    expect(MeasurementQuerySchema.safeParse(base).success).toBe(true);
    expect(MeasurementQuerySchema.safeParse({ ...base, to: "2026-11-08T00:00:01Z" }).success).toBe(
      false,
    );
    expect(MeasurementQuerySchema.safeParse({ ...base, to: "2026-10-31T00:00:00Z" }).success).toBe(
      false,
    );
    expect(MeasurementQuerySchema.safeParse({ ...base, interval: "2m" }).success).toBe(false);
  });
});

describe("objets renvoyés", () => {
  it("accepte une consigne en vigueur", () => {
    const record = {
      id: "0b8f3c1e-5d1a-4a53-9a0e-2f4b7c9d1e22",
      mode: "manual",
      requestedBatteryShare: 70,
      status: "partial",
      appliedBatteryShare: 55,
      rejectionReason: "charge_limit",
      author: { id: "7d9f0a6c-3f6e-4f3b-8d52-1a2b3c4d5e6f", name: "Alice" },
      createdAt: "2026-11-20T10:16:00Z",
      respondedAt: "2026-11-20T10:16:01Z",
    };
    expect(SetpointRecordSchema.safeParse(record).success).toBe(true);
  });

  it("accepte un panneau non positionné", () => {
    const panel = {
      id: "0b8f3c1e-5d1a-4a53-9a0e-2f4b7c9d1e22",
      code: "P07",
      name: "P07",
      latitude: null,
      longitude: null,
      placed: false,
      source: "discovered",
      status: "no_data",
      latestProduction: null,
      latestTemperature: null,
      ratedPowerW: 200,
      expectedProduction: null,
      activeAlerts: [],
    };
    expect(PanelDetailSchema.safeParse(panel).success).toBe(true);
  });
});

describe("erreurs", () => {
  it("accepte l'exemple de la section 7.1", () => {
    const example = {
      error: {
        code: "DEVICE_OFFLINE",
        message: "L'objet du site est hors ligne, la consigne ne peut pas être envoyée.",
        details: null,
      },
    };
    expect(ErrorResponseSchema.safeParse(example).success).toBe(true);
  });

  it("refuse un code inconnu", () => {
    const unknown = { error: { code: "BOOM", message: "x", details: null } };
    expect(ErrorResponseSchema.safeParse(unknown).success).toBe(false);
  });

  it("associe chaque code à son code HTTP", () => {
    expect(ErrorCodeSchema.options).toHaveLength(13);
    expect(ERROR_HTTP_STATUS).toEqual({
      UNAUTHENTICATED: 401,
      INVALID_CREDENTIALS: 401,
      FORBIDDEN: 403,
      NOT_FOUND: 404,
      DEVICE_OFFLINE: 409,
      PANEL_CODE_TAKEN: 409,
      ENROLLMENT_PENDING: 409,
      INVALID_ENROLLMENT_STATE: 409,
      INVALID_REQUEST: 422,
      INVALID_CSR: 422,
      TOO_MANY_ATTEMPTS: 429,
      INTERNAL_ERROR: 500,
      BROKER_UNAVAILABLE: 503,
    });
  });
});

describe("table des routes (section 7.2)", () => {
  it("couvre les 25 routes avec méthode, chemin et rôle", () => {
    const summary = Object.values(ROUTES).map((r) => `${r.method} ${r.path} ${r.role}`);
    expect(summary).toEqual([
      "GET /v1/health none",
      "POST /v1/auth/login none",
      "GET /v1/auth/me viewer",
      "POST /v1/push-tokens viewer",
      "DELETE /v1/push-tokens/{token} viewer",
      "GET /v1/sites viewer",
      "GET /v1/sites/{id} viewer",
      "GET /v1/sites/{id}/measurements viewer",
      "GET /v1/sites/{id}/panels viewer",
      "GET /v1/panels/{id} viewer",
      "POST /v1/sites/{id}/panels operator",
      "PATCH /v1/panels/{id} operator",
      "DELETE /v1/panels/{id} operator",
      "GET /v1/panels/{id}/measurements viewer",
      "POST /v1/sites/{id}/setpoints operator",
      "GET /v1/sites/{id}/setpoints viewer",
      "POST /v1/sites/{id}/tracker-commands operator",
      "GET /v1/alerts viewer",
      "GET /v1/events viewer",
      "POST /v1/enrollments none",
      "GET /v1/enrollments/{fingerprint} none",
      "GET /v1/enrollments operator",
      "POST /v1/enrollments/{id}/accept operator",
      "POST /v1/enrollments/{id}/reject operator",
      "POST /v1/enrollments/{id}/revoke operator",
    ]);
  });

  it("donne un schéma de réponse à tout sauf aux 204", () => {
    for (const route of Object.values(ROUTES)) {
      expect(route.response === null).toBe(route.status === 204);
    }
  });
});

describe("enrôlement des objets (/v1/enrollments)", () => {
  const CSR = "-----BEGIN CERTIFICATE REQUEST-----\nMIIB...\n-----END CERTIFICATE REQUEST-----\n";
  const FINGERPRINT = "a".repeat(64);

  it("accepte une demande avec un nom d'objet et un CSR PEM", () => {
    expect(
      EnrollmentRequestSchema.safeParse({ deviceName: "device-site01", csr: CSR }).success,
    ).toBe(true);
  });

  it("refuse un nom invalide, un CSR absent, autre chose qu'un CSR ou trop long", () => {
    const parse = (body: unknown) => EnrollmentRequestSchema.safeParse(body).success;
    expect(parse({ deviceName: "Device Site", csr: CSR })).toBe(false);
    expect(parse({ deviceName: "device-site01" })).toBe(false);
    expect(parse({ deviceName: "device-site01", csr: "-----BEGIN CERTIFICATE-----" })).toBe(false);
    expect(parse({ deviceName: "device-site01", csr: CSR + "x".repeat(5000) })).toBe(false);
  });

  it("n'accepte qu'une empreinte SHA-256 hexadécimale en minuscules", () => {
    expect(FingerprintParamsSchema.safeParse({ fingerprint: FINGERPRINT }).success).toBe(true);
    expect(FingerprintParamsSchema.safeParse({ fingerprint: "A".repeat(64) }).success).toBe(false);
    expect(FingerprintParamsSchema.safeParse({ fingerprint: "a".repeat(63) }).success).toBe(false);
  });

  it("donne 8 h par défaut au certificat et refuse plus de 168 h", () => {
    expect(AcceptEnrollmentRequestSchema.parse({})).toEqual({ ttlHours: 8 });
    expect(AcceptEnrollmentRequestSchema.safeParse({ ttlHours: 168 }).success).toBe(true);
    expect(AcceptEnrollmentRequestSchema.safeParse({ ttlHours: 169 }).success).toBe(false);
    expect(AcceptEnrollmentRequestSchema.safeParse({ ttlHours: 0 }).success).toBe(false);
  });

  it("accepte l'état renvoyé à l'objet, avec ou sans certificat", () => {
    const pending = {
      fingerprint: FINGERPRINT,
      status: "pending",
      pendingExpiresAt: "2026-11-27T10:30:00.000Z",
      certificate: null,
      certificateExpiresAt: null,
    };
    expect(EnrollmentStatusResponseSchema.safeParse(pending).success).toBe(true);
    expect(EnrollmentStatusResponseSchema.safeParse({ ...pending, status: "done" }).success).toBe(
      false,
    );
  });

  it("accepte une demande vue par l'app et refuse un numéro de série invalide", () => {
    const enrollment = {
      id: "00000000-0000-4000-8000-000000000001",
      deviceName: "device-site01",
      fingerprint: FINGERPRINT,
      status: "active",
      requestedAt: "2026-11-27T10:00:00.000Z",
      pendingExpiresAt: "2026-11-27T10:30:00.000Z",
      decidedAt: "2026-11-27T10:05:00.000Z",
      decidedBy: { id: "00000000-0000-4000-8000-000000000002", name: "Exploitant" },
      serialNumber: "0123456789abcdef0123456789abcdef",
      certificateExpiresAt: "2026-11-27T18:05:00.000Z",
      revokedAt: null,
    };
    expect(EnrollmentSchema.safeParse(enrollment).success).toBe(true);
    expect(EnrollmentSchema.safeParse({ ...enrollment, serialNumber: "12" }).success).toBe(false);
  });
});
