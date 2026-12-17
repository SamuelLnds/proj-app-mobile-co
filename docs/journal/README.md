# Journal de projet

Ce dossier trace **les études menées, les comparaisons, les choix et leur justification**, tout au long du projet. Il alimente le dossier à rendre.

## Organisation

| Dossier | Contenu | Quand écrire |
|---|---|---|
| [`points/`](points/) | **Points d'étape** : synthèse datée de l'état du projet, des études menées et des décisions de la période | Au démarrage, à chaque jalon important, et à la fin du projet |
| [`decisions/`](decisions/) | **Fiches de décision** (une par décision) : contexte, options comparées, choix, conséquences | Dès qu'un choix engage le projet (technologie, périmètre, architecture, organisation) |
| [`../dossier-projet.md`](../dossier-projet.md) | **Dossier de projet** : partie technique et partie sécurité, mesures et preuves ([`../preuves/`](../preuves/)) | En fin de projet |

## Règles

1. **Une décision = une fiche**, numérotée dans l'ordre (`D001`, `D002`…), rédigée à partir du [modèle](decisions/_modele.md).
2. Une fiche n'est **jamais supprimée**. Si une décision est remise en cause, on crée une nouvelle fiche et on passe l'ancienne au statut « Remplacée par Dxxx ».
3. Chaque fiche compare **au moins deux options**, avec des critères explicites.
4. Les fiches sont relues en pull request comme du code.
5. Toute modification des documents de [conception](../conception/) qui découle d'une décision cite la fiche correspondante.

**Statuts possibles :** Proposée · Acceptée · Remplacée par Dxxx · Abandonnée.

## Points d'étape

| Date | Point | Résumé |
|---|---|---|
| 2026-11-06 | [Point de démarrage](points/2026-11-06-point-demarrage.md) (clos) | Choix du sujet, cadrage du périmètre, choix techniques, conception initiale |
| 2026-12-17 | [Point final](points/2026-12-17-point-final.md) (clos) | Réalisé face au prévu, décisions D022 à D043, bilan, pistes d'évolution |

## Index des décisions

| N° | Décision | Date | Statut |
|---|---|---|---|
| [D001](decisions/D001-sujet-parc-solaire.md) | Sujet : supervision et pilotage d'un parc solaire | 2026-11-06 | Acceptée |
| [D002](decisions/D002-perimetre-reduit.md) | Périmètre volontairement réduit, bonus après le socle | 2026-11-06 | Acceptée |
| [D003](decisions/D003-pilotage-batterie-reseau.md) | Pilotage par répartition batterie / réseau plutôt que par tracker | 2026-11-06 | Acceptée |
| [D004](decisions/D004-mode-restitution.md) | Ajout du mode « restitution » | 2026-11-06 | Acceptée |
| [D005](decisions/D005-framework-mobile.md) | Framework mobile : Expo / React Native | 2026-11-06 | Acceptée · notifications : push Expo rétabli par D030 (D029 remplacée) |
| [D006](decisions/D006-protocole-mqtt.md) | Protocole objet : MQTT 3.1.1 | 2026-11-06 | Acceptée |
| [D007](decisions/D007-objet-wokwi.md) | Objet : un seul ESP32 simulé dans Wokwi | 2026-11-06 | Acceptée |
| [D008](decisions/D008-broker-hivemq-cloud.md) | Broker : HiveMQ Cloud | 2026-11-06 | Remplacée par D023 |
| [D009](decisions/D009-base-timescaledb.md) | Base : PostgreSQL + TimescaleDB | 2026-11-06 | Acceptée |
| [D010](decisions/D010-api-rest-fastify.md) | API : REST avec Fastify, sans GraphQL | 2026-11-06 | Acceptée |
| [D011](decisions/D011-monorepo-contrats.md) | Monorepo pnpm et contrats Zod partagés | 2026-11-06 | Acceptée |
| [D012](decisions/D012-langue-du-code.md) | Code en anglais ; commentaires, documentation et textes affichés en français | 2026-11-06 | Acceptée |
| [D013](decisions/D013-vue-3d-bonus.md) | Vue 3D en bonus, avec React Three Fiber | 2026-11-06 | Acceptée |
| [D014](decisions/D014-stockage-local-sqlite.md) | Stockage local de l'app : SQLite, avec TanStack Query pour le réseau | 2026-11-06 | Acceptée |
| [D015](decisions/D015-emplacement-simulateur.md) | Le simulateur de panneaux est placé dans `tools/` | 2026-11-06 | Acceptée |
| [D016](decisions/D016-typographie-red-hat.md) | Typographie : famille Red Hat | 2026-11-06 | Acceptée |
| [D017](decisions/D017-icones-phosphor.md) | Icônes : Phosphor, via la bibliothèque React Native | 2026-11-06 | Remplacée en partie par D026 |
| [D018](decisions/D018-palette-et-themes.md) | Palette accessible, thèmes clair et sombre | 2026-11-06 | Acceptée |
| [D019](decisions/D019-outil-de-maquettage.md) | Outil de maquettage : design system et canevas intégrés à Claude | 2026-11-06 | Acceptée |
| [D020](decisions/D020-inventaire-des-panneaux.md) | Inventaire des panneaux : fichier de seed et rattachement automatique | 2026-11-06 | Acceptée |
| [D021](decisions/D021-regles-de-travail.md) | Règles de travail communes : CLAUDE.md, skills et flux Git (`develop` et `main`) | 2026-11-06 | Acceptée |
| [D022](decisions/D022-socle-par-agents.md) | Socle réalisé par des agents, sur une seule branche | 2026-11-06 | Acceptée |
| [D023](decisions/D023-broker-mosquitto-auto-heberge.md) | Broker : Mosquitto auto-hébergé, ESP32 de Wokwi relié par tunnel | 2026-11-06 | Acceptée |
| [D024](decisions/D024-objet-simule-et-connexion-wokwi.md) | Le simulateur joue l'objet du site ; connexion de Wokwi repoussée | 2026-11-06 | Acceptée |
| [D025](decisions/D025-integration-interface.md) | Intégration de l'interface sur données d'exemple, couche de données remplaçable | 2026-11-06 | Acceptée |
| [D026](decisions/D026-icones-phosphor-embarquees.md) | Icônes Phosphor embarquées dans le code de l'app | 2026-11-06 | Acceptée |
| [D027](decisions/D027-certificat-objet-et-enrolement.md) | Authentification de l'objet par certificat client, délivré à l'exécution par enrôlement | 2026-11-23 | Acceptée |
| [D028](decisions/D028-hebergement-vps.md) | Hébergement final sur un VPS | 2026-11-23 | Acceptée |
| [D029](decisions/D029-notifications-locales-et-ntfy.md) | Notifications : notifications locales dans l'app et serveur ntfy auto-hébergé, à la place du push Expo/Firebase | 2026-11-26 | Remplacée par D030 |
| [D030](decisions/D030-notifications-push-expo-et-locales.md) | Notifications : push Expo (Firebase) et notifications locales, à la place de ntfy | 2026-11-26 | Acceptée · notifications locales retirées par D033 |
| [D031](decisions/D031-tunnel-bore-pour-wokwi.md) | Connexion de l'ESP32 de Wokwi au broker par un tunnel TCP bore, en attendant le VPS | 2026-11-26 | Acceptée |
| [D032](decisions/D032-analyseur-json-minimal-du-firmware.md) | Analyseur JSON minimal dans le firmware, à la place d'ArduinoJson | 2026-11-26 | Acceptée |
| [D033](decisions/D033-regles-envoi-notifications-alerte.md) | Règles d'envoi des notifications d'alerte : aucune au premier plan, pas de push pour une consigne refusée | 2026-11-26 | Acceptée |
| [D034](decisions/D034-alertes-lues-par-telephone.md) | Alertes lues : état propre à chaque téléphone | 2026-11-26 | Acceptée |
| [D035](decisions/D035-signature-des-certificats-par-l-api.md) | Signature des certificats des objets par l'API (`@peculiar/x509`), base de données comme référence, seconde demande refusée | 2026-11-27 | Acceptée |
| [D036](decisions/D036-suppression-compte-par-anonymisation.md) | Suppression d'un compte par anonymisation, pour garder l'auteur des consignes | 2026-11-27 | Acceptée |
| [D037](decisions/D037-flux-evenements-sse.md) | Flux temps réel par Server-Sent Events, qui signale les changements à l'app (bonus #60) | 2026-11-27 | Acceptée |
| [D038](decisions/D038-rotation-des-panneaux.md) | Rotation des panneaux : un suiveur d'un axe sur l'objet du site, commande d'orientation séparée de la consigne (bonus #59) | 2026-11-27 | Proposée |
| [D039](decisions/D039-controle-du-certificat-sur-evenement.md) | Contrôle du certificat de l'objet : sur événement (refus du broker), avec un contrôle de secours toutes les heures au lieu de 30 s | 2026-12-15 | Acceptée |
| [D040](decisions/D040-connexion-https-conservee-et-certificat-rsa.md) | Enrôlement : connexion HTTPS conservée entre les requêtes et certificat RSA sur Caddy, pour supprimer les poignées de main TLS répétées | 2026-12-16 | Acceptée |
| [D041](decisions/D041-production-par-ensoleillement.md) | Production du site et des panneaux pilotée par l'ensoleillement ; le potentiomètre devient les pertes du site (0 à 80 %), les panneaux suivent la part du site | 2026-12-16 | Acceptée |
| [D042](decisions/D042-logo-repartition.md) | Logo « Répartition » : un bloc de production partagé entre batterie et réseau, pour l'icône et l'écran de démarrage | 2026-12-16 | Acceptée |

| [D043](decisions/D043-presence-autour-du-broker.md) | Présence de l'objet : statut retained rejoué ignoré et délai de grâce de 2 s avant d'appliquer un Last Will | 2026-12-17 | Acceptée |
