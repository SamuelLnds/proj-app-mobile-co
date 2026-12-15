import { dataSource } from "../src/data";
import { LOCATION_TIMEOUT_MS, locatePhone, locationLoader } from "../src/utils/location";

const mocked = {
  Accuracy: { Highest: 6 },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
};

const site = { latitude: 47.25, longitude: -1.55 };

beforeEach(() => {
  jest.spyOn(locationLoader, "load").mockResolvedValue(mocked as never);
  jest.replaceProperty(dataSource, "kind", "api" as never);
  mocked.requestForegroundPermissionsAsync.mockResolvedValue({ status: "granted" } as never);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("localisation du téléphone", () => {
  it("renvoie la position arrondie quand le GPS répond", async () => {
    mocked.getCurrentPositionAsync.mockResolvedValue({
      coords: { latitude: 47.2501, longitude: -1.5502, accuracy: 4.4 },
    } as never);
    await expect(locatePhone(site)).resolves.toEqual({
      latitude: 47.2501,
      longitude: -1.5502,
      accuracy: 4,
    });
  });

  it("échoue avec un message clair si le GPS ne répond pas dans le délai maximal", async () => {
    jest.useFakeTimers();
    mocked.getCurrentPositionAsync.mockReturnValue(new Promise(() => undefined));
    const result = locatePhone(site);
    const assertion = expect(result).rejects.toThrow(/pas pu être obtenue à temps/);
    await jest.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS);
    await assertion;
  });
});
