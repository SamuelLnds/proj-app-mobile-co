import { existsSync } from "node:fs";
import { join } from "node:path";

import config from "../app.config";

type PluginEntry = string | [string, Record<string, unknown>];

describe("app.config.ts", () => {
  it("conserve les classes d'expo-gl appelées par réflexion et par JNI dans le build R8 (#148)", () => {
    const plugins = (config.plugins ?? []) as PluginEntry[];
    const entry = plugins.find((p) => Array.isArray(p) && p[0] === "expo-build-properties");

    expect(entry).toBeDefined();
    const options = (entry as [string, { android: { extraProguardRules: string } }])[1];
    const rules = options.android.extraProguardRules;

    // Couvre le constructeur de GLView (réflexion) et GLContext.flush() (JNI).
    expect(rules).toContain("-keep class expo.modules.gl.** { *; }");
  });

  it("ne touche pas aux autres options de build Android", () => {
    const plugins = (config.plugins ?? []) as PluginEntry[];
    const entry = plugins.find((p) => Array.isArray(p) && p[0] === "expo-build-properties") as [
      string,
      { android: Record<string, unknown> },
    ];

    expect(Object.keys(entry[1].android)).toEqual(["extraProguardRules"]);
  });

  it("référence des images de logo qui existent dans le dépôt (#141)", () => {
    const root = join(__dirname, "..");
    const plugins = (config.plugins ?? []) as PluginEntry[];
    const splash = plugins.find((p) => Array.isArray(p) && p[0] === "expo-splash-screen") as [
      string,
      { image: string },
    ];
    const adaptive = config.android?.adaptiveIcon;
    const paths = [
      config.icon,
      splash[1].image,
      adaptive?.foregroundImage,
      adaptive?.backgroundImage,
      adaptive?.monochromeImage,
    ];

    for (const path of paths) {
      expect(path).toBeDefined();
      expect(existsSync(join(root, path as string))).toBe(true);
    }
  });
});
