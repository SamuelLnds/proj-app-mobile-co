module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/tests/**/*.test.{ts,tsx}"],
  setupFilesAfterEnv: ["<rootDir>/tests/setup.ts"],
  // Le premier rendu d'un écran complet (fournisseurs, icônes, requêtes simulées) dépasse parfois
  // les 5 s par défaut sur les machines partagées de la CI : échecs aléatoires de devices.test.tsx.
  testTimeout: 15_000,
};
