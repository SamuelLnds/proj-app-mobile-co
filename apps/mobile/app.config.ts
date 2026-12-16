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

// Règles R8 propres à la vue 3D (#148). `SimpleViewManagerWrapper` (expo-modules-core) instancie la
// vue d'un module Expo par réflexion, avec le constructeur (Context, AppContext). La règle de
// conservation d'expo-modules-core ne couvre que les classes dérivées d'`ExpoView` ; la `GLView`
// d'expo-gl dérive de `TextureView`, donc R8 supprimait son constructeur (jamais appelé
// directement) et l'app plantait au montage de la vue. On ne conserve que ce constructeur, sans
// désactiver la minification ni protéger tout le paquet `expo.modules.gl`.
export const glViewProguardRules = [
  "-keepclassmembers class expo.modules.gl.GLView {",
  "    public <init>(android.content.Context, expo.modules.kotlin.AppContext);",
  "}",
].join("\n");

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
      backgroundColor: "#E6F4FE",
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
        backgroundColor: "#208AEF",
        image: "./assets/images/splash-icon.png",
        imageWidth: 76,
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
