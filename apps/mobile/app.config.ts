import { existsSync } from "node:fs";

import type { ExpoConfig } from "expo/config";

// URL de base de l'API REST, lue au moment du build (variable visible dans l'app).
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000/v1";

// Configuration Firebase (FCM) du push Expo, propre au projet Firebase du binôme (D030) : variable
// d'environnement EAS de type fichier `GOOGLE_SERVICES_JSON` (le build y trouve le chemin du
// fichier), sinon `google-services.json` local s'il existe. Sans fichier, le build reste possible
// mais l'app n'obtient pas de jeton push (voir README.md).
const googleServicesFile =
  process.env.GOOGLE_SERVICES_JSON ??
  (existsSync("./google-services.json") ? "./google-services.json" : undefined);

// Règle R8 propre à la vue 3D (#148). expo-gl est appelé par son nom depuis du code qu'R8 ne voit
// pas : `SimpleViewManagerWrapper` (expo-modules-core) retrouve par réflexion le constructeur
// (Context, AppContext) de `GLView`, qui dérive de `TextureView` et non d'`ExpoView` (seule classe
// couverte par la règle d'expo-modules-core), et le code natif (`EXGLJniApi.cpp`) appelle
// `GLContext.flush()` par JNI. R8 supprimait ou renommait ces membres, jamais appelés directement :
// l'app plantait au montage de la vue, puis à la préparation du contexte GL. On conserve tout le
// paquet `expo.modules.gl`, petit, plutôt que membre par membre ; la minification reste active.
export const glViewProguardRules = "-keep class expo.modules.gl.** { *; }";

const config: ExpoConfig = {
  name: "Solar",
  // Organisation Expo qui porte le projet EAS (membres, identifiants, variables).
  owner: "solar-m2dfs",
  slug: "solar",
  version: "0.0.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  // Schéma des liens ouvrant l'app
  scheme: "solar",
  userInterfaceStyle: "automatic",
  android: {
    package: "fr.solar.mobile",
    ...(googleServicesFile ? { googleServicesFile } : {}),
    adaptiveIcon: {
      // Fond `surface` du thème sombre (charte, section « Logo »).
      backgroundColor: "#0e161b",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    // Dossier sécurité (#51, analyse MobSF) : pas de sauvegarde Android des données de l'app (copie
    // locale des mesures, alertes lues), et aucune permission inutile ajoutée par les dépendances.
    allowBackup: false,
    blockedPermissions: [
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-notifications",
    "expo-sqlite",
    ["expo-build-properties", { android: { extraProguardRules: glViewProguardRules } }],
    [
      "expo-camera",
      {
        cameraPermission: "La caméra sert à lire le QR code d'un panneau pour l'ajouter au parc.",
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    [
      "expo-location",
      {
        locationWhenInUsePermission:
          "Solar utilise votre position pour placer un panneau sur la carte du parc.",
      },
    ],
    [
      "expo-splash-screen",
      {
        // Même écran de démarrage en thème clair et sombre : logo sombre sur `surface` sombre
        // (charte, section « Logo »).
        backgroundColor: "#0e161b",
        image: "./assets/images/splash-icon.png",
        imageWidth: 200,
      },
    ],
  ],
  extra: {
    apiUrl,
    // Projet EAS du binôme (expo.dev), utilisé par eas build et eas update
    eas: { projectId: "fb8b2b42-bc7f-476d-a96c-528db6e36d6a" },
  },
};

export default config;
