# D013 · Vue 3D en bonus, avec React Three Fiber

| | |
|---|---|
| **Date** | 2026-11-06 |
| **Statut** | Acceptée |
| **Décideurs** | À compléter |
| **Liens** | [Étude de faisabilité](../../etude-faisabilite-parc-solaire.md), section 8 |

## Contexte

Un membre du groupe souhaite une visualisation 3D du parc. Elle n'est pas attendue par le module et peut consommer beaucoup de temps.

## Options étudiées

| Critère | three.js dans l'app (React Three Fiber + `expo-gl`) | Carte « 2,5D » (polygones extrudés) | 3D sur un tableau de bord web | Unity ou Cesium |
|---|---|---|---|---|
| Lien avec les données en direct | Fort (scène générée depuis la base) | Moyen | Fort | Possible |
| Effort | Moyen | Faible | Moyen + deuxième front-end | Très élevé |
| Reste dans l'app mobile | Oui | Oui | Non | Oui |
| Performances sur téléphone | À surveiller | Bonnes | Sans objet | Lourdes |

## Décision

Vue 3D en **bonus n°1**, réalisée avec **React Three Fiber** dans un écran dédié de l'app, **après** le socle, une fois les écrans du parc terminés.

## Justification

L'option la plus cohérente avec la stack (React) et la plus liée aux données. Le statut de bonus protège le socle.

## Conséquences

- Panneaux générés à partir des positions en base, colorés selon leur statut ; aucune modélisation 3D manuelle.
- La 3D n'apporte aucune information exclusive (accessibilité).
- Si le budget est dépassé, on s'arrête là où on en est.

## Suivi (#58, 2026-11-27)

- Réalisée comme troisième vue de l'écran Carte (« Plan », « 3D », « Liste ») plutôt qu'un écran à part : la sélection d'un panneau et sa fiche restent les mêmes que dans le plan.
- Paquets : `three` 0.187, `@react-three/fiber` 9.8 (version native), `expo-gl`, ainsi que `expo-asset` et `expo-file-system` qu'elle demande. La scène est chargée à la demande : une version de l'app construite sans `expo-gl` affiche un message et renvoie vers le plan et la liste au lieu de planter.
- Panneaux en boîtes simples (1,7 m × 1 m, inclinés de 30°), placés en mètres depuis le centre du parc, couleurs des jetons de la charte selon le statut. Le lecteur d'écran reçoit un résumé (nombre de panneaux, en alerte, sans données) et est renvoyé vers la vue Liste.
- La fluidité sur le téléphone de test avec les 20 panneaux reste à vérifier sur l'appareil.

## Suivi (#140, 2026-12-15)

- Cause : dans l'APK de production, l'ouverture de la vue 3D levait `TypeError: undefined is not a function`. `@react-three/fiber/native` (version CommonJS) fait `require('three')`, que Metro résout vers `three/build/three.cjs`. Depuis la version 0.187, ce fichier est une passerelle obsolète dont la première instruction est `process.emitWarning`, absente de React Native (présente sous Node, d'où des tests verts). Une erreur levée à l'initialisation d'un module étant fatale en production, le `SceneBoundary` ne pouvait pas l'intercepter.
- Correction : `apps/mobile/metro.config.js` (configuration Expo par défaut) résout l'import `three` vers `three/build/three.module.js`, sans polyfill global ni changement des conditions de résolution des autres paquets. Un test Jest vérifie cette résolution et la délégation des autres modules.

## Suivi (#148, 2026-12-16)

- Cause : la vue 3D plantait encore dans l'APK de production, cette fois côté natif : `IllegalStateException: Didn't find a correct constructor for class ht1` dans `SimpleViewManagerWrapper.createViewInstance`. `expo-gl` 58.0.4 déclare `class GLView(context: Context, appContext: AppContext) : TextureView(context)` ; `SimpleViewManagerWrapper` retrouve ce constructeur par réflexion. La règle de conservation d'`expo-modules-core` (`android/proguard-rules.pro`) ne protège que les constructeurs des classes dérivées d'`ExpoView`, ce qui n'est pas le cas de `GLView`. R8, actif en production, renomme la classe (`ht1`) et supprime son constructeur, jamais appelé directement.
- Correction : plugin `expo-build-properties` (version du SDK 58) dans `apps/mobile/app.config.ts`, option `android.extraProguardRules` avec `-keepclassmembers class expo.modules.gl.GLView { public <init>(android.content.Context, expo.modules.kotlin.AppContext); }`. Règle minimale choisie plutôt que `-keep class expo.modules.gl.** { *; }` : seul ce constructeur est lu par réflexion, la classe peut rester renommée (le wrapper la reçoit en objet `Class`), et le reste du paquet reste minifié. La minification et les autres options du build ne changent pas.
- Vérification : un test Jest contrôle la présence du plugin et de la règle ; `expo prebuild` écrit bien la règle dans `android/app/proguard-rules.pro`.
- Essai sur le téléphone avec cette règle minimale (APK du 16 décembre) : l'erreur du constructeur a disparu, mais l'app plante un cran plus loin, `JNI DETECTED ERROR IN APPLICATION: mid == null in call to CallVoidMethodV from expo.modules.gl.cpp.EXGL.EXGLContextPrepare`. Le code natif d'expo-gl (`EXGLJniApi.cpp`) appelle `GLContext.flush()` par son nom (`GetMethodID(..., "flush", "()V")`), méthode qu'R8 avait renommée. Plutôt que de découvrir un point d'entrée par APK, la règle devient `-keep class expo.modules.gl.** { *; }` : le paquet est petit, et toute la partie appelée par réflexion ou par JNI est ainsi conservée. Essai sur le téléphone avec cette règle (APK du 16 décembre, v2) : la vue 3D s'ouvre avec ses panneaux, l'appui sur un panneau affiche sa fiche, et `adb logcat -b crash` reste vide, sur onze ouvertures (bouton 3D, relance sur la vue mémorisée, installation fraîche, ouverture une à quatre secondes après le démarrage).
- Point resté ouvert : juste après l'installation de cette APK, une ouverture a planté une fois avec une erreur JavaScript (`TypeError: undefined is not a function`) pendant le chargement du module d'événements de `@react-three/fiber`. Elle ne s'est plus reproduite, ni avec cette APK ni avec une APK de diagnostic qui journalisait chaque étape du chargement ; la cause n'est pas identifiée. La limite d'erreur de la vue 3D ne l'attrape pas, car Metro signale comme fatale une erreur levée pendant l'initialisation d'un module.

## Sources

- <https://r3f.docs.pmnd.rs>
