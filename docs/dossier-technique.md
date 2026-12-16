# Dossier technique

Ce dossier montre, chiffres et essais à l'appui, que le système tient ses objectifs de performance et qu'il encaisse les pannes prévisibles sans fausse alerte ni perte de contrôle. L'architecture et les choix sont présentés dans la [synthèse](synthese-projet.md), la conception détaillée dans [`conception/`](conception/README.md), l'installation dans le [README](../README.md) et [`infra/README.md`](../infra/README.md), la sécurité dans le [dossier sécurité](dossier-securite.md).

## 1. Méthode de mesure

Les indicateurs sont tirés de la télémétrie que le système enregistre déjà : aucune table, aucune route ni aucune dépendance n'a été ajoutée pour les obtenir, seulement des requêtes en lecture sur les données existantes.

```powershell
pnpm perf:report -- --from 2026-12-15T09:00:00Z --to 2026-12-15T14:00:00Z --log api.log
```

- `--from`, `--to` : période étudiée (ISO 8601) ; par défaut, les dernières 24 heures.
- `--log` (facultatif) : journal de l'API au format JSON, pour les temps de réponse. Sur le VPS, l'API tourne sous systemd et son journal convient tel quel : `journalctl -u solar-api --since "2026-12-15 10:00" -o cat > /tmp/api.log`, puis `node infra/perf/report.mjs ... --log /tmp/api.log` depuis `/opt/solar`. En local, lancer l'API avec `NODE_ENV=production` pour qu'elle écrive du JSON.

La commande exécute [`infra/perf/indicators.sql`](../infra/perf/indicators.sql) avec `psql` dans le conteneur de la base (lecture seule), puis lit le journal avec [`infra/perf/report.mjs`](../infra/perf/report.mjs). Elle n'affiche aucun secret.

| Indicateur | Calcul | Attendu |
|---|---|---|
| Latence d'une consigne | `responded_at - created_at` de `setpoints`, par statut : médiane, 95e centile, maximum | Réponse de l'objet en moins de 30 s (`SETPOINT_RESPONSE_TIMEOUT_S`), en pratique dans la seconde |
| Régularité des mesures du site | Écart entre deux lignes successives de `site_measurements` : médiane, 95e centile, maximum ; part de mesures manquantes (écart de plus de 1,5 période) | 5 s (`SITE_MEASUREMENT_PERIOD_S`) |
| Régularité des mesures des panneaux | Même calcul sur `panel_measurements`, par panneau | 10 s (`PANEL_MEASUREMENT_PERIOD_S`) |
| Détection d'un objet hors ligne | Dernière mesure reçue du site, puis ouverture de l'alerte `device_offline` | Moins de 70 s (silence de 60 s et passage du planificateur toutes les 10 s) |
| Alertes | Nombre ouvert par type, encore actives, durée moyenne avant résolution | |
| Volume stocké | Lignes et taille de chaque hypertable (`hypertable_size`) | Rétention de 30 jours |
| Temps de réponse de l'API | `responseTime` du journal Fastify, par route : médiane et 95e centile | |

## 2. Résultats sur le VPS

Session du 15 décembre 2026, de 10 h à 15 h (heure de Paris) : API, base et broker sur le VPS ; objet du site joué d'abord par le simulateur, puis par l'ESP32 de Wokwi à partir de 14 h 22 ; app installée depuis l'APK.

| Indicateur | Valeur | Attendu |
|---|---|---|
| Latence des consignes | 2 consignes appliquées, 0,01 s chacune (objet joué par le simulateur, sur la même machine que l'API) | moins de 30 s |
| Écart entre mesures du site | 5,01 s en médiane, 5,03 s au 95e centile ; 10 % de mesures manquantes, dues aux bascules entre simulateur et ESP32 et aux redémarrages de Wokwi (écart maximal 309 s) | 5 s |
| Écart entre mesures des panneaux | 10,00 s en médiane, 10,01 s au 95e centile, 1,6 % manquantes (20 panneaux, 25 600 mesures) | 10 s |
| Détection d'un objet hors ligne | 3,9 s et 2,2 s : arrêt de Wokwi, signalé aussitôt par le Last Will du broker, sans attendre les 60 s de silence | moins de 70 s |
| Temps de réponse de l'API | Lectures : médiane de 4,7 à 12 ms, 95e centile sous 71 ms (`GET /v1/sites/{id}` 10,2 ms et 70,5 ms ; `GET /v1/sites/{id}/panels` 29,4 ms et 52,8 ms) ; `POST /v1/auth/login` 194 ms en médiane (hachage argon2id, lent par choix) ; `POST /v1/enrollments/{id}/accept` 284 ms en médiane (signature du certificat et rechargement du broker) | |
| Volume | `panel_measurements` 25 600 lignes, 3,7 MB ; `site_measurements` 2 338 lignes, 808 kB | |

Le journal montre aussi des requêtes de robots à la recherche de fichiers sensibles (`/.env`, `/.git/HEAD`, `/backup.sql`…) : toutes reçoivent une 404 en moins de 2 ms, l'API ne servant aucun fichier.

**Commande d'orientation des panneaux avec l'ESP32 de Wokwi : avant et après correction.**

| | Mesure |
|---|---|
| Avant | 85 s, passée par « sans réponse » au bout de 30 s. La boucle du firmware était bloquée par la vérification périodique de son certificat auprès de l'API : 34 s à plus de 60 s de calcul TLS toutes les 30 s, l'ESP32 émulé vérifiant lentement la chaîne ECDSA P-384 de Caddy |
| Correction | Contrôle du certificat sur événement, après 3 refus du broker, avec un contrôle de secours toutes les heures ([D039](journal/decisions/D039-controle-du-certificat-sur-evenement.md)) ; enrôlement par une seule connexion HTTPS et certificat RSA 2048 sur Caddy ([D040](journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md)) |
| Après | Non mesuré à ce jour ; la boucle n'est plus interrompue en fonctionnement normal |

**Point de comparaison.** Une première session locale, le 27 novembre (poste Windows, Docker Desktop, sans Wokwi), donnait déjà 5,04 s et 10,01 s d'écart médian entre mesures, 65 s pour détecter un objet hors ligne sans Last Will (révocation de l'objet simulé) et 2,3 ms de réponse médiane pour `GET /v1/health`. Le déploiement sur le VPS n'a pas dégradé la régularité des mesures, et le Last Will a divisé le délai de détection par plus de quinze.

**Reste à mesurer** : la latence d'une consigne envoyée depuis l'app à l'ESP32 de Wokwi, pendant la démonstration.

## 3. Robustesse

Chaque panne prévisible a une détection, un comportement attendu et au moins un test automatisé qui le vérifie. Les noms de tests sont ceux du code.

| Panne | Détection | Comportement | Vérification |
|---|---|---|---|
| L'objet se déconnecte | Le broker publie son Last Will `offline` | L'objet passe hors ligne, une alerte critique s'ouvre et notifie ; le pilotage est désactivé ; elle se ferme dès que l'objet republie | [`devices.test.ts`](../apps/api/src/modules/devices/devices.test.ts) « le Last Will d'un objet en ligne ouvre l'alerte », « le statut online d'un objet hors ligne résout l'alerte » ; essai sur le VPS : 2,2 et 3,9 s |
| L'objet se tait sans se déconnecter | Plus aucun message depuis 60 s (`DEVICE_SILENCE_TIMEOUT_S`) | Même comportement que ci-dessus | `devices.test.ts` « le planificateur passe hors ligne un objet silencieux depuis plus de 60 s » ; essai local : 65 s |
| Une consigne est envoyée à un objet hors ligne | État de l'objet en base | L'API refuse (409 `DEVICE_OFFLINE`) sans rien publier ; l'app désactive le bouton avec son message | [`setpoints.test.ts`](../apps/api/src/modules/setpoints/setpoints.test.ts) « refuse avec 409 DEVICE_OFFLINE si l'objet n'est pas en ligne » ; [`control.test.tsx`](../apps/mobile/tests/control.test.tsx) « objet hors ligne ou jamais vu : pilotage désactivé avec son message » |
| L'objet ne répond pas à une consigne | 30 s sans résultat (`SETPOINT_RESPONSE_TIMEOUT_S`) | La consigne passe « sans réponse », une alerte critique s'ouvre ; une réponse tardive reprend son statut et ferme l'alerte | `setpoints.test.ts` « passe en no_response une consigne sent depuis 30 s, pas avant », « no_response → réponse tardive : prend le statut de la réponse et résout l'alerte » |
| L'objet redémarre | Reconnexion au broker | Il retrouve la dernière consigne, gardée par le broker (message retained) | `setpoints.test.ts` « enregistre la consigne (sent), la publie en retained et répond 202 » ; côté objet, [`run-device.test.ts`](../tools/simulator/tests/run-device.test.ts) « à la connexion : publie online (retained, QoS 1), s'abonne aux consignes et aux commandes » |
| Un message MQTT est invalide | Validation par le schéma de `@solar/contracts` | Message ignoré et journalisé, jamais une cause d'arrêt, côté API comme côté objet | [`mqtt.test.ts`](../apps/api/src/mqtt/mqtt.test.ts) « ignore et journalise un message invalide (JSON illisible, format invalide, topic inconnu) sans lever d'erreur » ; `run-device.test.ts` « ignore avec un avertissement une consigne invalide, sans s'arrêter » |
| Un service de l'API échoue sur un message (base indisponible) | Erreur levée pendant le traitement | Erreur journalisée, le client MQTT continue | `mqtt.test.ts` « journalise l'erreur d'un service sans la propager » |
| Le broker tombe | Client MQTT de l'API déconnecté ; `GET /v1/health` renvoie `broker: down` | Aucune fausse alerte « objet hors ligne » : la détection de silence est suspendue, et le délai de 60 s repart de zéro au retour du broker ; l'app affiche un bandeau dédié | `devices.test.ts` « broker déconnecté : aucun objet hors ligne ni alerte, même après plus de 60 s de silence » ; [`broker-banner.test.tsx`](../apps/mobile/tests/broker-banner.test.tsx) ; essai sur le VPS ci-dessous |
| Le broker est injoignable pendant une acceptation d'enrôlement | Échec du rechargement des droits du broker | La décision est enregistrée, l'API répond 503 `BROKER_UNAVAILABLE` et l'app le signale | [`enrollment.test.ts`](../apps/api/src/modules/enrollment/enrollment.test.ts) « broker injoignable : décision enregistrée, réponse 503 BROKER_UNAVAILABLE, erreur journalisée » ; [`devices.test.tsx`](../apps/mobile/tests/devices.test.tsx) |
| Le téléphone n'a plus de réseau | État du réseau du téléphone | L'app affiche la dernière copie locale (SQLite) avec sa date, signale « Hors ligne » et désactive le pilotage | [`supervision.test.tsx`](../apps/mobile/tests/supervision.test.tsx) « affiche « Hors ligne » et la date des données, seulement sans réseau », « la date affichée est celle de la copie locale relue sans réseau » |
| L'horloge de l'objet dérive | Écart entre l'horodatage reçu et l'heure de réception | L'horodatage trop décalé est remplacé par l'heure de réception | [`measurements.test.ts`](../apps/api/src/modules/measurements/measurements.test.ts) « remplace un horodatage trop décalé par l'heure de réception » |

### Essai : coupure du broker sur le VPS

Essai du 16 décembre 2026 (13 h 56, heure de Paris), app sur le téléphone de test. Côté app, `GET /v1/health` est interrogé toutes les 5 s, au premier plan seulement ([`broker-status.ts`](../apps/mobile/src/api/broker-status.ts)) ; le bandeau « Broker MQTT indisponible » est distinct du bandeau « Hors ligne » du téléphone, et masqué quand celui-ci est affiché.

| Étape | Résultat |
|---|---|
| `docker compose stop mqtt` | Le client MQTT de l'API journalise `connect ECONNREFUSED 127.0.0.1:1883` puis « Reconnexion au broker MQTT » toutes les 5 s |
| `GET /v1/health`, 7 s après l'arrêt | `{"status":"degraded","database":"up","broker":"down"}` (HTTP 200 : l'API elle-même répond) |
| App, 7 s après l'arrêt | Bandeau « Broker MQTT indisponible — Données en pause : l'état des objets est inconnu » ([capture](preuves/broker-coupe-bandeau.png)) |
| Pendant 80 s de panne | Aucune alerte `device_offline` créée : la détection de silence est bien suspendue |
| `docker compose start mqtt` | L'API se reconnecte à la tentative suivante (« Connecté au broker MQTT », « Abonné aux topics de l'API »), le simulateur aussi ; `GET /v1/health` revient à `broker: up` en moins de 8 s ; le bandeau disparaît ([capture](preuves/broker-coupe-reprise.png)) |

## 4. Côté app : consommation réseau

Fréquences relevées dans le code ([`apps/mobile/src/api/hooks.ts`](../apps/mobile/src/api/hooks.ts)) et tailles des réponses mesurées avec la source `mock`, qui renvoie les mêmes objets que l'API (données de démonstration, 20 panneaux) :

| Requête | Écran | Période | Taille | Débit |
|---|---|---|---|---|
| `GET /v1/sites/{id}` | Supervision, Pilotage | 5 s (2 s pendant l'attente d'une consigne, 60 s au plus) | 1,1 kB | 12,7 kB/min |
| `GET /v1/sites/{id}/measurements` | Supervision (courbe 24 h) | 30 s | 13,6 kB (24 h), 9,2 kB (1 h) | 27,3 kB/min |
| `GET /v1/alerts?status=active` | Pastille de l'onglet Alertes, bandeau, écran Alertes | 5 s | 0,9 kB | 10,5 kB/min |
| `GET /v1/enrollments` | Supervision et Objets (exploitant seulement) | 5 s | 0,9 kB | 10,6 kB/min |
| `GET /v1/sites/{id}/panels` | Carte | 10 s | 4,8 kB | 28,7 kB/min |
| `GET /v1/panels/{id}` | Détail d'un panneau | 10 s | 0,3 kB | 1,7 kB/min |
| `GET /v1/health` | Bandeau du broker | 5 s | moins de 0,1 kB | |
| Courbe d'un panneau, historique des consignes, liste des sites | | au chargement seulement | | |

Expo Router garde montés les onglets déjà visités : app ouverte, un exploitant qui a parcouru tous les onglets consomme environ 90 kB par minute, soit environ 5,4 MB par heure. **En arrière-plan, rien** : TanStack Query suit l'état de l'app et suspend toute interrogation.

**Avec le flux d'événements** ([D037](journal/decisions/D037-flux-evenements-sse.md)), ces interrogations passent à 60 s tant que le flux est ouvert : l'app ne relit une donnée que lorsqu'un signal annonce son changement, et l'affiche moins de 2 s après sa réception par l'API (mesuré : 289 ms entre la publication MQTT d'une mesure et l'arrivée du signal, dont 250 ms de regroupement). Si le flux se coupe, les fréquences du tableau reprennent aussitôt.

Pistes d'économie restantes : interroger les demandes d'enrôlement toutes les 30 s plutôt que 5 s (une demande reste valable 30 min) ; ne rafraîchir la courbe de 24 h qu'au quart d'heure, son pas d'agrégation.
