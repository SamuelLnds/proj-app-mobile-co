import NetInfo from "@react-native-community/netinfo";
import { render, screen } from "@testing-library/react-native";
import { Text } from "react-native";

import { QueryProvider } from "../src/api";
import { Screen } from "../src/components";
import { dataSource } from "../src/data";
import { ThemeProvider } from "../src/theme";

const TITLE = "Broker MQTT indisponible";

function mockHealth(broker: "up" | "down") {
  return jest
    .spyOn(dataSource, "getHealth")
    .mockResolvedValue({ status: broker === "up" ? "ok" : "degraded", database: "up", broker });
}

function mockNetwork(isConnected: boolean) {
  jest
    .spyOn(NetInfo, "useNetInfo")
    .mockReturnValue({ isConnected } as ReturnType<typeof NetInfo.useNetInfo>);
}

async function renderScreen() {
  await render(
    <QueryProvider>
      <ThemeProvider>
        <Screen title="Essai" headerBelow={<Text>Sous le titre</Text>}>
          <Text>Contenu</Text>
        </Screen>
      </ThemeProvider>
    </QueryProvider>,
  );
}

describe("bandeau « Broker MQTT indisponible » (#145)", () => {
  afterEach(() => jest.restoreAllMocks());

  it("s'affiche quand /v1/health renvoie broker: down, avec son texte", async () => {
    mockNetwork(true);
    mockHealth("down");
    await renderScreen();
    expect(await screen.findByText(TITLE)).toBeTruthy();
    expect(screen.getByText(/l'état des objets est inconnu/)).toBeTruthy();
    // Il ne remplace pas le contenu de l'écran.
    expect(screen.getByText("Sous le titre")).toBeTruthy();
    expect(screen.getByText("Contenu")).toBeTruthy();
    // Distinct du bandeau réseau.
    expect(screen.queryByText("Hors ligne")).toBeNull();
  });

  it("ne s'affiche pas quand le broker est disponible", async () => {
    mockNetwork(true);
    const health = mockHealth("up");
    await renderScreen();
    expect(await screen.findByText("Contenu")).toBeTruthy();
    expect(health).toHaveBeenCalled();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("ne s'affiche pas quand le téléphone est hors ligne", async () => {
    mockNetwork(false);
    const health = mockHealth("down");
    await renderScreen();
    expect(await screen.findByText("Contenu")).toBeTruthy();
    expect(health).not.toHaveBeenCalled();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("ne s'affiche pas quand l'API est injoignable : on ne sait rien du broker", async () => {
    mockNetwork(true);
    jest.spyOn(dataSource, "getHealth").mockRejectedValue(new Error("injoignable"));
    await renderScreen();
    expect(await screen.findByText("Contenu")).toBeTruthy();
    expect(screen.queryByText(TITLE)).toBeNull();
  });
});
