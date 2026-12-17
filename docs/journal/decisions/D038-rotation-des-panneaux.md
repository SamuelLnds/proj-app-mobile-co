# D038 · Rotation des panneaux : suiveur d'un axe piloté par l'objet du site, commande séparée de la consigne

| | |
|---|---|
| **Date** | 2026-11-27 |
| **Statut** | Proposée |
| **Décideurs** | Samuel LANDAIS |
| **Liens** | Issue [#59](https://github.com/SamuelLnds/proj-app-mobile-co/issues/59) · [D003](D003-pilotage-batterie-reseau.md) · [D007](D007-objet-wokwi.md) · [Cartographie, section 6](../../conception/03-cartographie-technique.md) · [UML, section 8](../../conception/02-uml.md) |

## Contexte

Le bonus n°2 (étude de faisabilité, section 8) ajoute la rotation des panneaux : un servomoteur et deux photorésistances sur l'ESP32, une orientation automatique vers le soleil, et une commande de mode et de position de sécurité depuis l'app. Le critère d'acceptation exige que la position de sécurité soit **appliquée et confirmée par l'objet**. Il faut donc choisir le matériel simulé, le format des messages, l'endroit où vivent la commande et l'état, et la place de l'algorithme.

## Options étudiées

**Message de la commande**

| Critère | Topics séparés `tracker/command` et `tracker/state` | Champs ajoutés à `Setpoint` et `ControlState` |
|---|---|---|
| Compatibilité | Aucun message existant ne change (`v` reste à 1) | Changement du sens de `Setpoint` : un mode de suivi sans part de batterie |
| Confirmation | Identifiant propre à la commande | La réponse mêle batterie et orientation (une consigne « partielle » ne dit pas laquelle) |
| Travail | Deux schémas, deux topics, une ligne d'ACL de plus | Moins de schémas, mais toutes les règles de la consigne à revoir |

**Stockage**

| Critère | Table `tracker_commands` + état en mémoire | Table de commandes + table d'état | Tout en mémoire |
|---|---|---|---|
| Traçabilité (qui a demandé la position de sécurité) | Oui | Oui | Non |
| Cohérence avec l'existant | Même schéma que les consignes et l'état appliqué (`controlState`, en mémoire, relu grâce au retained) | Une table mise à jour à chaque degré | Perdu au redémarrage |

**Matériel simulé**

| Critère | Un suiveur d'un axe (est-ouest) pour tout le parc, sur l'objet du site | Un suiveur par panneau |
|---|---|---|
| Matériel Wokwi | 1 servomoteur, 2 photorésistances sur l'ESP32 existant | 20 servomoteurs, impossible sur un seul ESP32 |
| Conformité à D007 | Un seul ESP32 | Plusieurs boîtiers |

## Décision

- **Un suiveur d'un axe** pour tout le parc, piloté par l'objet du site : servomoteur (angle de −60° à l'est à +60° à l'ouest) et deux photorésistances, est et ouest.
- Deux modes, `tracking` (suivi du soleil) et `stow` (position de sécurité : panneaux à plat, 0°).
- Deux topics : `solar/{siteCode}/tracker/command` (API → objet, retained) et `solar/{siteCode}/tracker/state` (objet → API, retained).
- Une table `tracker_commands`, dont la commande passe à `applied` quand l'objet publie un état qui porte son identifiant, dans le mode demandé, et, pour `stow`, à 0°. Sans réponse sous 30 s, elle passe à `no_response`. L'état courant (mode, angle) reste en mémoire dans l'API, comme l'état appliqué de la consigne.

## Justification

Les topics séparés gardent intacts les messages et les règles de la consigne batterie / réseau, déjà vérifiés de bout en bout ; la confirmation porte sur une commande précise. La table de commandes donne l'historique et l'auteur, comme pour les consignes, sans écrire en base à chaque degré. Un seul suiveur respecte D007 et suffit à la démonstration ; la vue 3D (#58) incline tous les panneaux du même angle.

## Conséquences

- Documents : énumérations `tracker_mode` et `tracker_command_status`, table `tracker_commands` (01), séquence et diagramme d'états de la commande, algorithme du suiveur (02, sections 4.10, 5.5 et 8), topics, messages, route `POST /v1/sites/{id}/tracker-commands`, champs `currentTrackerCommand` et `trackerState` de `SiteDetail`, constantes (03), section « Orientation des panneaux » de l'écran Pilotage (05).
- Firmware : servomoteur sur GPIO 14 (signal PWM à 50 Hz, sans bibliothèque), photorésistances sur GPIO 36 et 39 (ADC1), logique pure dans `include/tracker.h`, testée sur le poste contre le simulateur.
- Simulateur : même algorithme (`src/device/tracker.ts`), éclairement des deux photorésistances déduit de la position simulée du soleil.
- ACL des objets : écriture sur `tracker/state`, lecture de `tracker/command`.
- Pas d'alerte pour une commande sans réponse : l'écran Pilotage affiche le résultat à l'exploitant qui vient de l'envoyer, comme le refus d'une consigne (D033).
- Une commande illisible est ignorée par l'objet (journal série) et finit en `no_response`.

## Sources

- <https://docs.wokwi.com/parts/wokwi-servo>
- <https://docs.wokwi.com/parts/wokwi-photoresistor-sensor>
