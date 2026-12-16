# D042 · Logo : « Répartition », un bloc de production partagé entre batterie et réseau

| | |
|---|---|
| **Date** | 2026-12-16 |
| **Statut** | Acceptée |
| **Décideurs** | Le binôme |
| **Liens** | Issue [#141](https://github.com/SamuelLnds/proj-app-mobile-co/issues/141) · [Charte graphique, section 8](../../conception/05-charte-graphique.md) · [D018](D018-palette-et-themes.md) |

## Contexte

L'icône sur le téléphone, l'écran de démarrage et l'icône adaptative Android montraient encore les images du modèle Expo. Pour la livraison et la soutenance, l'app a besoin de sa propre identité, cohérente avec la charte (couleurs de flux `sun`, `primary`, `grid`, formes rectangulaires aux rayons de 6, 12 et 20 px, pas d'ombre). Contraintes : lisible à 48 px, reconnaissable en monochrome (icônes à thème d'Android 13+), tenable avec des aplats nets sans dégradé, dessinable à la main en SVG.

## Options étudiées

Douze pistes ont été dessinées puis comparées sur quatre critères : lisibilité à 48 px et en monochrome, cohérence avec la charte et l'app, lien avec le sujet (supervision et pilotage d'un parc solaire), simplicité de construction.

| Piste | Principe | Points forts | Limites |
|---|---|---|---|
| 01 · Répartition | Un grand bloc de production partagé en quatre petits blocs (batterie, réseau) | Trois couleurs de flux dans leur rôle exact, formes de la charte, 5 aplats très lisibles, déjà la marque de l'écran de connexion | Abstrait : le soleil n'est pas explicite |
| 02 · Panneau sous le soleil | Panneau incliné et disque jaune | Lecture immédiate du sujet | Banal, détail (cellules) perdu à 48 px |
| 03 · Suiveur | Panneau sur son axe, rappel de la rotation (bonus #59) | Lien avec une fonction distinctive | Dépend d'un bonus, silhouette complexe |
| 04 · Soleil-éclair | Soleil stylisé traversé d'un éclair | Mémorable | Évoque l'énergie en général, pas le parc ; tracé hors des formes de la charte |
| 05 · Trois flux | Trois barres de couleurs de flux | Simple | Ressemble à un graphique générique |
| 06 · Horizon | Demi-disque sur une ligne d'horizon | Doux, explicite | Perd les couleurs batterie et réseau |
| 07 · Jauge | Anneau de jauge partiellement rempli | Cohérent avec les jauges de l'app | Évoque n'importe quelle mesure |
| 08 · Capteur connecté | Soleil avec ondes de connexion | Dit la partie objet connecté | Complexe, fin à petite taille |
| 09 · Module | Un module solaire en perspective | Reconnaissable | Perspective et cellules fines, mauvais rendu en monochrome |
| 10 · Répartition circulaire | Disque partagé en secteurs de couleurs | Proche de 01 | Évoque un graphique en camembert, formes hors charte |
| 11 · Soleil de modules | Rayons faits de petits modules | Explicite et original | Trop de détails pour 48 px |
| 12 · Cellule hexagonale | Alvéole de cellule photovoltaïque | Distinctif | Forme absente du reste de l'app |

## Décision

Retenir la piste 01 « Répartition » : cinq rectangles arrondis sur une grille de 100 (un bloc `sun` de 34 × 72, deux blocs `primary` en haut à droite, deux blocs `grid` en bas à droite). La construction exacte est dans la charte, section 8.

## Justification

- **Couleurs au rôle exact** : `sun` produit, `primary` va vers la batterie, `grid` va vers le réseau, comme sur l'écran Pilotage. Le logo dit ce que fait l'app : répartir la production.
- **Cohérence** : formes rectangulaires aux rayons de la charte, comme les jauges et les cartes ; c'est l'évolution de la marque déjà présente sur l'écran de connexion, donc aucune rupture.
- **Lisibilité** : cinq aplats nets, sans détail fin, très lisibles à 48 px ; en monochrome, la taille du bloc de production suffit à le distinguer des quatre autres.
- **Simplicité** : cinq `rect` en SVG, reproductibles à l'identique dans React Native avec des `View` aux jetons du thème.

## Conséquences

- Limite assumée : le logo est abstrait, le soleil n'y figure pas explicitement. Le nom de l'app et l'écran de connexion portent le sujet.
- Sources SVG (claire, sombre, monochrome) dans `apps/mobile/assets/brand/` ; images Expo (icône, icône adaptative, écran de démarrage, favicon) régénérées dans `apps/mobile/assets/images/`, plus aucune image du modèle Expo.
- Écran de démarrage identique en thème clair et sombre (logo sombre sur `#0e161b`), pour éviter le faible contraste du jaune sur fond clair (1,7:1).
- `BrandMark` de l'écran de connexion alignée sur la géométrie du logo.
- Restent à vérifier sur téléphone, avec l'APK `preview` reconstruit : rendu de l'icône sous les masques rond et carré, icône monochrome à thème, écran de démarrage.

## Sources

- Charte graphique du projet, sections 2 et 4.
- Règles d'icône adaptative Android (zone sûre de 66 %).
