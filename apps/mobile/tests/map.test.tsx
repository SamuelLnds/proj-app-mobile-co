import type { PanelSummary, User } from "@solar/contracts";
import { render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import MapScreen from "../app/(tabs)/map";
import { QueryProvider } from "../src/api";
import { AuthProvider } from "../src/auth/AuthProvider";
import { saveSession } from "../src/auth/session";
import { dataSource } from "../src/data";
import { ThemeProvider } from "../src/theme";

const OPERATOR: User = {
  id: "00000000-0000-4000-8002-000000000001",
  email: "operator@demo.local",
  name: "Exploitant démo",
  role: "operator",
};

const providers = (children: ReactNode) => (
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

beforeEach(async () => {
  await saveSession({
    token: "mock-operator",
    expiresAt: "2099-01-01T00:00:00.000Z",
    user: OPERATOR,
  });
});
afterEach(() => jest.restoreAllMocks());

describe("écran Carte : états", () => {
  it("annonce le chargement des panneaux", async () => {
    jest.spyOn(dataSource, "listPanels").mockReturnValue(new Promise(() => undefined));
    await render(providers(<MapScreen />));
    expect(await screen.findByText("Chargement des panneaux…")).toBeTruthy();
    expect(screen.queryByText(/Touchez un panneau/)).toBeNull();
  });

  it("explique un parc sans panneau, sans inviter à toucher un panneau", async () => {
    jest.spyOn(dataSource, "listPanels").mockResolvedValue([]);
    await render(providers(<MapScreen />));
    expect(await screen.findByText("Aucun panneau")).toBeTruthy();
    expect(screen.queryByText(/Touchez un panneau/)).toBeNull();
    expect(screen.queryByText("Chargement des panneaux…")).toBeNull();
  });

  it("explique l'absence de panneau positionné quand tous restent à placer", async () => {
    const detected = { id: "p1", code: "P21", name: "P21", placed: false } as PanelSummary;
    jest.spyOn(dataSource, "listPanels").mockResolvedValue([detected]);
    await render(providers(<MapScreen />));
    expect(await screen.findByText("Aucun panneau positionné")).toBeTruthy();
    expect(screen.queryByText(/Touchez un panneau/)).toBeNull();
  });

  it("nomme le premier choix de l'affichage « Plan »", async () => {
    await render(providers(<MapScreen />));
    expect(await screen.findByRole("radio", { name: "Plan" })).toBeTruthy();
  });
});
