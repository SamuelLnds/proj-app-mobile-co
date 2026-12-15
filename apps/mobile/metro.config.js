// Configuration Metro : celle d'Expo (monorepo pnpm compris), avec une seule résolution forcée.
// Depuis la version 0.187, `three/build/three.cjs` n'est qu'une passerelle obsolète qui appelle
// `process.emitWarning` (absent de React Native) : son chargement est une erreur fatale en production.
// On résout donc `three` vers sa version ES, sans polyfill global ni changement des conditions des autres paquets (#140).
// Metro charge ce fichier en CommonJS : `require` est obligatoire ici (justification de la désactivation de la règle).
/* eslint-disable @typescript-eslint/no-require-imports */
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Le sous-chemin `build/` n'est pas exporté par `three` : on part du point d'entrée `require` (`build/three.cjs`)
// pour retrouver son dossier, qui contient aussi `three.module.js`.
const threeModulePath = path.join(path.dirname(require.resolve("three")), "three.module.js");

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "three") {
    return { type: "sourceFile", filePath: threeModulePath };
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
