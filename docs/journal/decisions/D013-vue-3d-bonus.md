# D013 · Vue 3D en bonus, avec React Three Fiber

| | |
|---|---|
| **Date** | 2026-11-06 |
| **Statut** | Acceptée |
| **Décideurs** | Samuel LANDAIS |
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

## Suivi (#154, 2026-12-16)

- Vue 3D rendue immersive (bonus après #148) : elle montre ce que le plan ne montre pas, l'orientation des panneaux face au soleil et la répartition de la production entre batterie et réseau. Aucune nouvelle dépendance.
- **Gestes** par `PanResponder` de React Native : un doigt fait orbiter, deux doigts zooment (écart des doigts), un double appui revient à la vue de départ ; angle vertical (jamais sous le sol) et distance bornés (`src/utils/park-camera.ts`). Le `PanResponder` ne prend la main qu'après un glissement de quelques pixels ou à deux doigts : un appui court reste pour `onClick` de r3f et sélectionne toujours un panneau. Le double appui est suivi par les événements tactiles (`onTouchStart` et `onTouchEnd`), qui remontent sans prendre la main. La caméra rejoint sa cible par amortissement exponentiel, ce qui donne aussi l'arrivée animée à l'ouverture.
- **Soleil** (`park-sun.ts`) : arc simplifié de 6 h à 20 h (heure locale du téléphone), de nuit sous l'horizon ; l'intensité de la lumière directionnelle suit l'ensoleillement mesuré. **Ombres : simulées** (plan sombre décalé à l'opposé du soleil, plus long et plus pâle quand il est bas) plutôt que des shadow maps, dont la prise en charge par `expo-gl` n'est pas assurée et dont un échec serait un plantage natif impossible à tester ici.
- **Panneaux** : cadre, cellules (lignes en un seul objet), poteau et socle, géométries et matériaux partagés ; les suiveurs pivotent avec l'angle du site. Teinte des cellules selon la production du panneau (du gris au vert), alerte = panneau soulevé qui pulse (indice par le mouvement), sans données = grisé et translucide. L'inclinaison de 30° est corrigée : elle penchait vers le nord au lieu du sud.
- **Flux** (`park-flows.ts`) : conteneur de batterie dont le remplissage suit le niveau, poste réseau, particules dans trois `InstancedMesh` de 20 instances au plus (60 au total), animées dans `useFrame` sans état React. Sens et proportion d'après la dernière mesure : `batteryPower` > 0 = panneaux vers batterie, < 0 = batterie vers réseau, le reste de `gridPower` vient des panneaux ; la proportion est rapportée à la puissance crête du site.
- **Accessibilité** : le résumé lu par le lecteur d'écran ajoute le niveau de la batterie et le sens des flux ; la 3D n'apporte toujours aucune information exclusive. Aucun jeton de couleur ajouté (`sun`, `primary`, `grid`, `statusNormal`, `statusWarning`, `statusNodata`, `focus`, `mapGround`, etc.).
- **Passe visuelle (essai sur téléphone, thème sombre, 55 W/m²)** : le premier rendu était presque noir (éclairage proportionnel à la mesure), le sol et le soleil invisibles, les panneaux de profil. Corrections : éclairage de base fixe (ambiant 0,5 à 0,6 et hémisphérique 0,55 à 0,9 selon la seule position du soleil) ; la mesure ne règle plus que la lumière directionnelle, de 0,4 à 1,6. Nouveaux jetons `sky-day`, `sky-horizon`, `sky-dusk`, `sky-night`, `grass`, `solar-cell`, `solar-frame` dans les deux thèmes. Ciel en grande sphère inversée à couleurs de sommets, mélangé selon la hauteur du soleil (`skyMix`). Vue de départ plus haute et plus large (élévation minimale ≈ 15°, champ de 55°). Modules regroupés en tables de deux (4,5 m × 1,3 m), cellules bleu nuit métalliques qui brillent avec la production.
- **Disque solaire** : une caméra qui voit les faces des panneaux (tournés vers le sud) a le vrai soleil dans le dos, et une vue en plongée ne montre pas le ciel haut. Le disque du ciel garde donc la course est-ouest mais reste bas et dans le champ de la vue de départ (`skyDiscDirection`) ; la lumière et les ombres suivent le vrai soleil. Choix d'ambiance assumé, documenté ici.
- **Flux** (retour d'essai : particules trop rapides et cible peu claire) : câble visible au sol, de la couleur de sa destination et d'épaisseur croissante avec la puissance ; huit particules au plus par flux (24 au total), vitesse bornée de 0,07 à 0,16 parcours par seconde. Batterie (couvercle, bornes, graduations) et poste réseau (pylône, isolateurs) agrandis et **cliquables** : une fiche sous la vue (`EnergyCard`) donne niveau, sens et puissance de la batterie, ou injection et part de la production ; un seul élément (panneau, batterie ou réseau) est sélectionné à la fois.
- **Dernier essai (suiveur à -60°)** : la vue de départ se place du côté vers lequel regardent les faces (`homeAzimuth`, d'après le signe et la valeur de l'angle ; à plat, depuis le sud), suit l'angle tant que la caméra n'est pas touchée, et le double appui y revient. Distance calculée pour que la boîte englobante du parc, de la batterie et du poste réseau tienne dans le champ avec une marge (`fitDistance`), élévation de départ réduite (≈ 17°) pour montrer environ un cinquième de ciel ; disque solaire plus petit, halo discret, entièrement dans le cadre.
- **Suiveur mono-axe réaliste** : la table est à plat le long de l'axe nord-sud (plus d'inclinaison de 30° en plus de la rotation), portée par deux poteaux et un tube de torsion horizontal. L'axe est à la hauteur minimale qui garde 0,3 m de garde au sol à `TRACKER_MAX_ANGLE_DEG` (`minAxisHeight`, `park-tracker.ts`, testé) ; l'ombre simulée en tient compte.
- Reste à vérifier sur le téléphone : fluidité avec 20 panneaux en thèmes clair et sombre, confort des gestes, absence de conflit entre l'orbite et la sélection d'un panneau.

## Sources

- <https://r3f.docs.pmnd.rs>
