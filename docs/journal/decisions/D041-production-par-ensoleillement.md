# D041 · Production du site et des panneaux pilotée par l'ensoleillement, potentiomètre en pertes

| | |
|---|---|
| **Date** | 2026-12-16 |
| **Statut** | Acceptée |
| **Décideurs** | Le binôme |
| **Liens** | Issue [#152](https://github.com/SamuelLnds/proj-app-mobile-co/issues/152) · [UML, section 7](../../conception/02-uml.md) · [Cartographie, sections 5.4, 5.5 et 8](../../conception/03-cartographie-technique.md) · [D038](D038-rotation-des-panneaux.md) |

## Contexte

Mesures de Wokwi du 16/12/2026 : le site affichait **4 000 W** pour **55 W/m²**, alors que les 20 panneaux produisaient environ 11 W chacun, soit **221 W** au total. Deux entrées indépendantes fabriquaient des chiffres incohérents :

- le firmware tirait la production du site **uniquement du potentiomètre** (de 0 à 4 000 W), sans lien avec la photorésistance ;
- le simulateur des panneaux la tirait **uniquement de l'ensoleillement** de la dernière mesure du site (ensoleillement × 200 / 1 000, à ± 5 %), sans lien avec le potentiomètre ;
- le simulateur en mode objet calculait déjà la production d'après l'ensoleillement : le firmware divergeait de l'implémentation de référence.

## Options étudiées

| Critère | A. Lumière = production, potentiomètre = pertes | B. Potentiomètre = production, panneaux calés sur le site | C. Deux curseurs indépendants, alerte « production faible » comme seul lien |
|---|---|---|---|
| Cohérence physique | Oui : une seule chaîne, la production ne dépasse jamais ce que le soleil permet | Non : 4 000 W possibles dans le noir | Non (état actuel) |
| Manipulation en démo | Un curseur (la lumière) de 0 à 4 000 W ; le potentiomètre montre une baisse de rendement | Deux curseurs à régler ensemble pour rester crédible | Idem |
| Alerte « production faible » | Déclenchée naturellement par les pertes (production < 70 % de l'attendue) | Obtenue en baissant le potentiomètre sous la lumière | Idem |
| Changement de contrat MQTT | Aucun | Aucun | Aucun |

Pour les panneaux, deux voies sous l'option A :

| Critère | Part du site (production / 20) | Même formule (ensoleillement × pertes) |
|---|---|---|
| Format MQTT | Inchangé : le simulateur lit déjà la mesure du site | Les pertes doivent être transmises (nouveau champ ou nouveau topic) |
| Panne simulée du site (bouton) | Suivie automatiquement | À transmettre aussi |
| Code | Une division | Contrat, API, firmware, simulateur |

## Décision

La **lumière pilote toute la production** ; le **potentiomètre représente les pertes du site** (encrassement, ombrage).

```
production du site = clamp(DEMO_SITE_PEAK_POWER_W × ensoleillement / 1 000 × (1 − pertes), 0, DEMO_SITE_PEAK_POWER_W)
                     puis ÷ FAULT_PRODUCTION_DIVISOR si la panne simulée est active
pertes             = position du potentiomètre × DEMO_SITE_MAX_LOSS_PCT   (0 % à 80 %)
```

Dans le code, `DEMO_SITE_PEAK_POWER_W / 1 000` est `DEMO_SITE_PRODUCTION_FACTOR` (4,0 W par W/m²). `DEMO_SITE_MAX_LOSS_PCT = 80` est partagée (`@solar/contracts`, `config.h`, vérifiée par le test du firmware). Les pertes valent 0 par défaut dans le simulateur en mode objet, qui n'a pas de potentiomètre.

Chaque **panneau** produit la **part du site** : production du site / `SEED_PANEL_COUNT` (20), à ± 5 %, lue dans la dernière mesure du site. Aucun format échangé ne change.

## Justification

- **Une seule chaîne physique** : sans soleil, pas de production ; avec le curseur de lumière seul, la démo passe de 0 à 4 000 W. Le potentiomètre n'intervient que pour montrer une baisse de rendement, qui ouvre l'alerte de production faible sans autre réglage (la production attendue de l'API est ensoleillement × facteur du site, donc le rapport vaut 1 − pertes).
- **Plafond de 80 %** : un encrassement réel dépasse rarement quelques dizaines de pour cent, et un ombrage massif en laisse encore une part ; surtout, le site garde 20 % de sa production, donc un potentiomètre à fond ne se confond pas avec la nuit ou une coupure. Les pertes dépassent le seuil d'alerte (30 %) bien avant le maximum, ce qui laisse de la marge pour la démonstration.
- **Part du site pour les panneaux** : c'est la voie qui ne change aucun contrat et suit seule les pertes et la panne simulée, sans que les panneaux sachent ce qui a baissé. À la puissance crête, la part vaut `DEFAULT_PANEL_RATED_POWER_W` (200 W), valeur nominale d'un panneau du seed (test).

## Conséquences

- La production du site est bornée à la crête : au-delà de 1 000 W/m² elle ne monte plus, alors que la production attendue de l'API continue de croître. Le rapport passe sous 70 % à partir d'environ 1 430 W/m², hors de portée du curseur de Wokwi (plein soleil à 100 000 lux, soit 1 000 W/m²).
- **Panneaux de `FAULTY_PANELS`** : un panneau en panne produit sa part divisée par 5, donc la somme des panneaux passe sous la production du site. Écart assumé : il représente une perte au niveau du panneau, pas du site.
- **`EXTRA_PANELS`** : les panneaux supplémentaires produisent la même part ; la somme dépasse un peu le site.
- **Décalage** : les panneaux suivent la dernière mesure du site reçue (toutes les 5 s) et publient toutes les 10 s : la somme peut retarder d'un cycle sur le site.
- **Suiveur (bonus #59, D038)** : il n'agit ni sur l'ensoleillement mesuré (photorésistance du site), ni sur la production, ni dans le firmware, ni dans le simulateur. Aucun changement ; une orientation qui ferait varier la production serait une évolution à décider séparément.
- Le montage Wokwi (`diagram.json`) ne change pas. Le schéma annoté `docs/conception/montage-wokwi.png` est à mettre à jour (rôle du potentiomètre).
- Documents mis à jour : UML (section 7), cartographie technique, README du firmware, README du dépôt, synthèse, étude de faisabilité (section 6), scénario de démonstration.

## Suivi (#156, 2026-12-16)

- Réglages de départ de Wokwi rendus réalistes dans `diagram.json` : lumière du site à 50 000 lux (500 W/m², au lieu de 500 lux, soit 5 W/m²) et potentiomètre à 14 % de pertes (`value` 179 sur 1023), valeur courante des calculateurs de production pour l'encrassement, les câbles et l'onduleur. Sans toucher à rien, le site produit environ 1 720 W au démarrage.
- La note du potentiomètre du schéma annoté cite désormais des exemples de pertes et l'effet sur la production. Les scénarios de pilotage du README du firmware, qui supposent des pertes nulles, demandent toujours de ramener le potentiomètre à 0 %.
