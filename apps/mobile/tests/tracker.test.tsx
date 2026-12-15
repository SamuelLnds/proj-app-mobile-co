import type { SiteDetail, TrackerCommandRecord, TrackerState, User } from "@solar/contracts";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import ControlScreen from "../app/(tabs)/control";
import { QueryProvider } from "../src/api";
import { AuthProvider } from "../src/auth/AuthProvider";
import { saveSession } from "../src/auth/session";
import { describeAngle } from "../src/components";
import { dataSource } from "../src/data";
import { MockDataSource } from "../src/data/mock/MockDataSource";
import { ThemeProvider } from "../src/theme";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE_ID = id(1);
const OPERATOR: User = {
  id: id(10),
  email: "operator@demo.local",
  name: "Exploitant",
  role: "operator",
};
const VIEWER: User = { id: id(11), email: "viewer@demo.local", name: "Lecteur", role: "viewer" };

const trackerState = (overrides: Partial<TrackerState> = {}): TrackerState => ({
  v: 1,
  commandId: null,
  mode: "tracking",
  angle: 25,
  timestamp: "2026-11-27T10:00:00.000Z",
  ...overrides,
});

const command = (overrides: Partial<TrackerCommandRecord> = {}): TrackerCommandRecord => ({
  id: id(600),
  mode: "stow",
  status: "sent",
  author: { id: OPERATOR.id, name: OPERATOR.name },
  createdAt: "2026-11-27T10:16:00.000Z",
  respondedAt: null,
  ...overrides,
});

function site(overrides: Partial<SiteDetail> = {}): SiteDetail {
  return {
    id: SITE_ID,
    code: "SITE01",
    name: "Parc de démo",
    latitude: 47.25,
    longitude: -1.55,
    deviceStatus: "online",
    latestMeasurement: null,
    activeAlertCount: 0,
    peakPowerW: 4000,
    batteryCapacityWh: 10000,
    maxChargePowerW: 3000,
    currentSetpoint: null,
    controlState: null,
    currentTrackerCommand: null,
    trackerState: trackerState(),
    deviceLastSeenAt: null,
    ...overrides,
  };
}

const providers = (children: React.ReactNode) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}
  >
    <QueryProvider>
      <AuthProvider>
        <ThemeProvider>{children}</ThemeProvider>
      </AuthProvider>
    </QueryProvider>
  </SafeAreaProvider>
);

async function open(user: User, detail: SiteDetail) {
  await saveSession({ token: "t", expiresAt: "2099-01-01T00:00:00.000Z", user });
  jest.spyOn(dataSource, "listSites").mockResolvedValue([detail]);
  const getSite = jest.spyOn(dataSource, "getSite").mockResolvedValue(detail);
  jest.spyOn(dataSource, "listSetpoints").mockResolvedValue({ items: [], next: null });
  await render(providers(<ControlScreen />));
  return getSite;
}

afterEach(() => jest.restoreAllMocks());

describe("orientation des panneaux sur l'écran Pilotage (#59)", () => {
  it("affiche le mode et l'angle du suiveur", async () => {
    await open(OPERATOR, site());
    expect(await screen.findByText("Orientation des panneaux")).toBeTruthy();
    expect(screen.getByText("Panneaux inclinés de 25° vers l'ouest.")).toBeTruthy();
    expect(screen.getByText("Suivi du soleil")).toBeTruthy();
  });

  it("envoie la position de sécurité, puis annonce la confirmation de l'objet", async () => {
    const getSite = await open(OPERATOR, site());
    const create = jest.spyOn(dataSource, "createTrackerCommand").mockResolvedValue(command());
    const stow = await screen.findByRole("button", { name: "Position de sécurité" });
    await waitFor(() => expect(stow.props.accessibilityState?.disabled).toBeFalsy());
    // Le mode en vigueur ne se commande pas une seconde fois.
    expect(
      screen.getByRole("button", { name: "Suivre le soleil" }).props.accessibilityState?.disabled,
    ).toBe(true);

    getSite.mockResolvedValue(
      site({
        currentTrackerCommand: command({
          status: "applied",
          respondedAt: "2026-11-27T10:16:01.000Z",
        }),
        trackerState: trackerState({ commandId: id(600), mode: "stow", angle: 0 }),
      }),
    );
    await fireEvent.press(stow);
    await waitFor(() => expect(create).toHaveBeenCalledWith(SITE_ID, { mode: "stow" }));
    expect(await screen.findByText("Position de sécurité confirmée par l'objet")).toBeTruthy();
    expect(screen.getByText("Panneaux à plat (0°).")).toBeTruthy();
  });

  it("commande en attente : boutons verrouillés et message d'attente", async () => {
    await open(OPERATOR, site({ currentTrackerCommand: command() }));
    expect(await screen.findByText(/En attente de la confirmation de l'objet\./)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Position de sécurité" }).props.accessibilityState
        ?.disabled,
    ).toBe(true);
  });

  it("lecteur : l'état est visible, sans bouton de commande", async () => {
    await open(VIEWER, site());
    expect(await screen.findByText("Panneaux inclinés de 25° vers l'ouest.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Position de sécurité" })).toBeNull();
  });

  it("décrit l'angle en toutes lettres", () => {
    expect(describeAngle(-12)).toBe("inclinés de 12° vers l'est");
    expect(describeAngle(0)).toBe("à plat (0°)");
  });
});

describe("source de données d'exemple (#59)", () => {
  it("applique la position de sécurité après la réponse simulée de l'objet", async () => {
    let now = Date.UTC(2026, 10, 27, 10, 0, 0);
    const mock = new MockDataSource("normal", () => now, 0);
    await mock.login({ email: "operator@demo.local", password: "demo" });
    const { id: siteId } = (await mock.listSites())[0]!;
    const sent = await mock.createTrackerCommand(siteId, { mode: "stow" });
    expect(sent.status).toBe("sent");
    expect((await mock.getSite(siteId)).currentTrackerCommand?.status).toBe("sent");

    now += 2000;
    const detail = await mock.getSite(siteId);
    expect(detail.currentTrackerCommand).toMatchObject({ id: sent.id, status: "applied" });
    expect(detail.trackerState).toMatchObject({ commandId: sent.id, mode: "stow", angle: 0 });
  });

  it("refuse la commande quand l'objet est hors ligne", async () => {
    const mock = new MockDataSource("device_offline", Date.now, 0);
    await mock.login({ email: "operator@demo.local", password: "demo" });
    const { id: siteId } = (await mock.listSites())[0]!;
    await expect(mock.createTrackerCommand(siteId, { mode: "stow" })).rejects.toMatchObject({
      code: "DEVICE_OFFLINE",
    });
  });
});
