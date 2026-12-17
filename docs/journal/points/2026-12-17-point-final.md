# Point final · 17 décembre 2026

> Dernier point d'étape du projet. Il compare le réalisé au prévu du [point de démarrage](2026-11-06-point-demarrage.md), récapitule les décisions prises depuis, dresse le bilan et liste les pistes d'évolution.
>
> **Statut : clos le 17 décembre 2026.** Le détail technique, les mesures et les preuves sont dans le [dossier de projet](../../dossier-projet.md).

## 1. Ce qui est livré

| Élément | État |
|---|---|
| Objet du site | ESP32 simulé dans Wokwi : capteurs, batterie, relais, algorithme de pilotage, enrôlement et TLS mutuel |
| Broker | Mosquitto auto-hébergé sur le VPS : TLS mutuel sur 8081 pour les objets, comptes et droits par client sur l'écoute locale |
| API | Fastify sur le VPS derrière Caddy (HTTPS) : mesures, consignes, alertes, enrôlement, flux d'événements, notifications push |
| Base | PostgreSQL + TimescaleDB, rétention de 30 jours |
| Application | APK Android (Expo) : supervision, carte des panneaux, pilotage, alertes, gestion des objets, mode hors ligne |
| Qualité | Lint, types et tests en CI sur chaque pull request ; 111 commits, 67 pull requests fusionnées, 95 issues fermées |
| Dossier | Dossier de projet en deux parties (technique, sécurité), preuves archivées dans `docs/preuves/` |

## 2. Écarts entre le prévu et le réalisé

| Prévu au démarrage | Réalisé | Raison |
|---|---|---|
| Broker managé (HiveMQ Cloud) | Mosquitto auto-hébergé ([D023](../decisions/D023-broker-mosquitto-auto-heberge.md)) | Droits par client et TLS mutuel indisponibles dans l'offre gratuite |
| Hébergement de démonstration à définir | VPS Debian durci ([D028](../decisions/D028-hebergement-vps.md)) | Un seul serveur pour le broker, l'API, la base et le simulateur |
| Objet authentifié par mot de passe | Certificat client délivré par enrôlement ([D027](../decisions/D027-certificat-objet-et-enrolement.md), [D035](../decisions/D035-signature-des-certificats-par-l-api.md), [D039](../decisions/D039-controle-du-certificat-sur-evenement.md)) | Aucun secret partagé dans le firmware ; révocation par objet |
| Notifications par serveur ntfy | Push Expo (Firebase) et notifications locales ([D029](../decisions/D029-notifications-locales-et-ntfy.md) puis [D030](../decisions/D030-notifications-push-expo-et-locales.md)) | Intégration native à l'application, sans application tierce |
| ArduinoJson dans le firmware | Analyseur JSON minimal ([D032](../decisions/D032-analyseur-json-minimal-du-firmware.md)) | Compilation et mémoire dans Wokwi |
| Production fixée par le simulateur | Production pilotée par l'ensoleillement, potentiomètre des pertes ([D041](../decisions/D041-production-par-ensoleillement.md)) | La valeur affichée suit le capteur de bout en bout |
| Interrogation périodique seule | Flux d'événements (SSE) en plus de l'interrogation ([D037](../decisions/D037-flux-evenements-sse.md)) | Données plus fraîches et moins de requêtes |

## 3. Décisions de la période

De D022 à D043, toutes acceptées sauf D029 (remplacée par D030) et D031 (tunnel provisoire, devenu inutile avec le VPS). Les plus structurantes :

- **Sécurité de l'objet** : enrôlement par empreinte, certificat signé par l'API, contrôle sur événement, certificat RSA côté Caddy pour Wokwi (D027, D035, D039, D040).
- **Temps réel** : SSE qui signale les changements à l'application (D037).
- **Robustesse** : présence de l'objet fiable autour d'un redémarrage du broker, statut retained rejoué ignoré et délai de grâce de 2 s (D043).
- **Données personnelles** : suppression d'un compte par anonymisation (D036), alertes lues propres à chaque téléphone (D034).
- **Fonctions bonus** : rotation des panneaux (D038).

## 4. Bilan

**Ce qui a fonctionné.** La conception écrite avant le code (modèle de données, UML, cartographie, issues) a servi de référence tout au long du projet ; les contrats partagés (`@solar/contracts`) ont évité toute divergence de format entre l'objet, l'API et l'application. Les essais en production sur le VPS ont révélé des défauts que les tests ne voyaient pas (Last Will publié par un broker qui s'arrête, statut retained périmé), corrigés ensuite.

**Ce qui a coûté.** L'émulation de l'ESP32 par Wokwi, environ deux fois plus lente que le temps réel : poignée de main TLS de plus de 30 s avec une chaîne ECDSA, latence des consignes de 1,5 à 9,5 s. Le passage de l'enrôlement à HTTPS a demandé plusieurs itérations.

**Limites connues.** L'ESP32 publie en QoS 0 ; aucune file de mesures sur l'objet ; pas de mise à jour du firmware à distance ; adresses IP conservées dans les journaux de l'API sans durée fixée.

## 5. Pistes d'évolution

1. Publier en QoS 1 depuis l'objet, avec un autre client MQTT dans le firmware.
2. Ajouter une file locale de mesures sur l'objet, renvoyée à la reconnexion.
3. Mettre à jour le firmware à distance par une OTA signée.
4. Sur un ESP32 réel : chiffrement de la flash, clé conservée et renouvellement automatique du certificat.
5. Fixer une durée de conservation des journaux, ou masquer les adresses IP.
6. Diffuser l'état du broker sur le flux d'événements pour supprimer la dernière interrogation fréquente.
