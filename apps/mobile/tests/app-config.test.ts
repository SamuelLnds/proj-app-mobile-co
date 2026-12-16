import config from "../app.config";

type PluginEntry = string | [string, Record<string, unknown>];

describe("app.config.ts", () => {
  it("conserve le constructeur de la GLView d'expo-gl dans le build R8 (#148)", () => {
    const plugins = (config.plugins ?? []) as PluginEntry[];
    const entry = plugins.find((p) => Array.isArray(p) && p[0] === "expo-build-properties");

    expect(entry).toBeDefined();
    const options = (entry as [string, { android: { extraProguardRules: string } }])[1];
    const rules = options.android.extraProguardRules;

    expect(rules).toMatch(/-keepclassmembers\s+class\s+expo\.modules\.gl\.GLView\s*\{/);
    expect(rules).toContain(
      "public <init>(android.content.Context, expo.modules.kotlin.AppContext);",
    );
  });

  it("ne touche pas aux autres options de build Android", () => {
    const plugins = (config.plugins ?? []) as PluginEntry[];
    const entry = plugins.find((p) => Array.isArray(p) && p[0] === "expo-build-properties") as [
      string,
      { android: Record<string, unknown> },
    ];

    expect(Object.keys(entry[1].android)).toEqual(["extraProguardRules"]);
  });
});
