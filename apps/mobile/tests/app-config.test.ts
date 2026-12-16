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
});
