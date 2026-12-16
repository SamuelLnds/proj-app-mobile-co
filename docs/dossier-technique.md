# Dossier technique

Ce dossier rassemble les éléments techniques du projet pour la soutenance. La conception détaillée reste dans [`conception/`](conception/README.md) et les choix dans le [journal des décisions](journal/README.md). Ce dossier ne couvre que la performance et la robustesse côté app. Les autres parties existent ailleurs (#55, terminée) : installation et exploitation dans le [README](../README.md) et [`infra/README.md`](../infra/README.md), architecture et processus dans la [synthèse](synthese-projet.md) et la [cartographie technique](conception/03-cartographie-technique.md), sécurité dans le [dossier sécurité](dossier-securite.md).

## Performance

Indicateurs tirés de la télémétrie que le système enregistre déjà ([#110](conception/04-besoins-fonctionnels.md)) : aucune table, aucune route ni aucune dépendance n'a été ajoutée, seulement des requêtes en lecture sur les données existantes.

### Recalculer les indicateurs

```powershell
pnpm perf:report -- --from 2026-11-27T10:00:00Z --to 2026-11-27T11:00:00Z --log api.log
```

- `--from`, `--to` : période étudiée (ISO 8601) ; par défaut, les dernières 24 heures.
- `--log` (facultatif) : journal de l'API au format JSON, pour les temps de réponse. Fastify écrit du JSON hors développement : lancer l'API avec `NODE_ENV=production` et rediriger sa sortie, par exemple `$env:NODE_ENV="production"; pnpm --filter api dev > api.log`. Sur le VPS (#54), l'API tourne sous systemd et son journal convient tel quel : `journalctl -u solar-api --since "2026-12-15 10:00" -o cat > /tmp/api.log`, puis `node infra/perf/report.mjs ... --log /tmp/api.log` depuis `/opt/solar`.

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

### Valeurs mesurées

Session locale du 27 novembre 2026 (poste de développement Windows, Docker Desktop, API et simulateur en mode objet du site, enrôlé par certificat, sans Wokwi ni tunnel), sur la journée :

| Indicateur | Valeur | Attendu |
|---|---|---|
| Écart entre mesures du site | 5,04 s en médiane et au 95e centile, aucune manquante (session courte, 5 mesures) | 5 s |
| Écart entre mesures des panneaux | 10,01 s en médiane, 10,02 s au 95e centile, aucune manquante (20 panneaux, environ 4 000 mesures) | 10 s |
| Détection d'un objet hors ligne | 65 s, après la révocation de l'objet simulé | moins de 70 s |
| Temps de réponse de l'API | `GET /v1/health` 2,3 ms (médiane), 8 ms (95e centile) ; `GET /v1/sites` sans jeton 0,7 ms ; `GET /v1/enrollments/{fingerprint}` 14 ms | |
| Volume | `panel_measurements` 4 080 lignes, 616 kB ; `site_measurements` 56 kB | |
| Latence des consignes | aucune consigne sur la période | moins de 30 s |

**Limites** : cette session est courte et locale. Les valeurs à présenter seront celles d'une session de démonstration sur le VPS (#54), avec l'ESP32 de Wokwi et des consignes envoyées depuis l'app, recalculées par la même commande. Avec Wokwi, l'écart entre mesures du site sera plus grand que 5 s : l'ESP32 est simulé plus lentement que le temps réel (environ 50 %, voir le README du firmware).

Session sur le VPS du 15 décembre 2026, de 10 h à 15 h (heure de Paris) : API, base et broker déployés (#54), objet du site joué d'abord par le simulateur, puis par l'ESP32 de Wokwi à partir de 14 h 22, app installée depuis l'APK `preview`.

| Indicateur | Valeur | Attendu |
|---|---|---|
| Latence des consignes | 2 consignes appliquées, 0,01 s chacune (objet joué par le simulateur, sur la même machine que l'API) | moins de 30 s |
| Écart entre mesures du site | 5,01 s en médiane, 5,03 s au 95e centile ; 10 % de mesures manquantes, dues aux bascules entre simulateur et ESP32 et aux redémarrages de Wokwi (écart maximal 309 s) | 5 s |
| Écart entre mesures des panneaux | 10,00 s en médiane, 10,01 s au 95e centile, 1,6 % manquantes (20 panneaux, 25 600 mesures) | 10 s |
| Détection d'un objet hors ligne | 3,9 s et 2,2 s : arrêt de Wokwi, signalé aussitôt par le message de dernière volonté (Last Will) du broker, sans attendre les 60 s de silence | moins de 70 s |
| Commande d'orientation (bonus #59) | 85 s pour l'ESP32 de Wokwi, passée par `no_response` au bout de 30 s : la boucle du firmware est ralentie par Wokwi et par la vérification de son certificat (34 à plus de 60 s de calcul TLS toutes les 30 s ; contrôle désormais sur événement et toutes les heures en secours, [D039](journal/decisions/D039-controle-du-certificat-sur-evenement.md), #143 ; enrôlement par une seule connexion HTTPS et certificat RSA 2048 sur Caddy, [D040](journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md), #150) | |
| Temps de réponse de l'API | médiane de 4,7 à 12 ms et 95e centile sous 71 ms pour les lectures (`GET /v1/sites/{id}` 10,2 ms et 70,5 ms ; `GET /v1/sites/{id}/panels` 29,4 ms et 52,8 ms) ; `POST /v1/auth/login` 194 ms en médiane (hachage argon2id, voulu lent) ; `POST /v1/enrollments/{id}/accept` 284 ms en médiane (signature du certificat et rechargement du broker) | |
| Volume | `panel_measurements` 25 600 lignes, 3,7 MB ; `site_measurements` 2 338 lignes, 808 kB | |

Le journal montre aussi des requêtes de robots à la recherche de fichiers sensibles (`/.env`, `/.git/HEAD`, `/backup.sql`…) : toutes reçoivent une 404 en moins de 2 ms, l'API ne servant aucun fichier.

**Reste à mesurer** : une consigne envoyée depuis l'app à l'ESP32 de Wokwi pendant la démonstration (#56), pour une latence de bout en bout avec le vrai objet.

### Côté app : interrogations de l'API

Fréquences relevées dans le code ([`apps/mobile/src/api/hooks.ts`](../apps/mobile/src/api/hooks.ts)) et tailles des réponses mesurées avec la source `mock`, qui renvoie les mêmes objets que l'API (données de démonstration, 20 panneaux) :

| Requête | Écran | Période | Taille | Débit |
|---|---|---|---|---|
| `GET /v1/sites/{id}` | Supervision, Pilotage | 5 s (2 s pendant l'attente d'une consigne, 60 s au plus) | 1,1 kB | 12,7 kB/min |
| `GET /v1/sites/{id}/measurements` | Supervision (courbe 24 h) | 30 s | 13,6 kB (24 h), 9,2 kB (1 h) | 27,3 kB/min |
| `GET /v1/alerts?status=active` | Pastille de l'onglet Alertes, bandeau, écran Alertes | 5 s | 0,9 kB | 10,5 kB/min |
| `GET /v1/enrollments` | Supervision et Objets (exploitant seulement) | 5 s | 0,9 kB | 10,6 kB/min |
| `GET /v1/sites/{id}/panels` | Carte | 10 s | 4,8 kB | 28,7 kB/min |
| `GET /v1/panels/{id}` | Détail d'un panneau | 10 s | 0,3 kB | 1,7 kB/min |
| Courbe d'un panneau, historique des consignes, liste des sites | | au chargement seulement | | |

Expo Router garde montés les onglets déjà visités : app ouverte, un exploitant qui a parcouru tous les onglets consomme environ 90 kB par minute, soit environ 5,4 MB par heure. **En arrière-plan, rien** : TanStack Query suit l'état de l'app et suspend toute interrogation (#111).

**Avec le flux d'événements** (bonus #60, [D037](journal/decisions/D037-flux-evenements-sse.md)), ces interrogations passent à 60 s tant que le flux est ouvert : l'app ne relit une donnée que lorsqu'un signal annonce son changement, et l'affiche moins de 2 s après sa réception par l'API (mesuré : 289 ms entre la publication MQTT d'une mesure et l'arrivée du signal, dont 250 ms de regroupement). Si le flux se coupe, les fréquences du tableau reprennent aussitôt.

Pistes d'économie, non retenues pour le socle : interroger les demandes d'enrôlement toutes les 30 s plutôt que 5 s (une demande reste valable 30 min) ; ne rafraîchir la courbe de 24 h qu'au quart d'heure, son pas d'agrégation ; ne pas interroger les onglets masqués ; un flux poussé (bonus #60) supprimerait l'essentiel de ces interrogations.

### Robustesse : disponibilité du broker (#145)

Une panne du broker et une panne de l'objet ne se détectent ni ne s'affichent de la même façon. L'API suspend la détection de silence tant que son client MQTT est déconnecté, et `GET /v1/health` renvoie alors `broker: down`. Au retour du broker, le délai de 60 s repart de zéro : aucun objet n'est déclaré hors ligne avant `DEVICE_SILENCE_TIMEOUT_S` de silence depuis la reconnexion.

Côté app, `GET /v1/health` est interrogé toutes les 5 s au premier plan seulement (`SITE_MEASUREMENT_PERIOD_S`, `apps/mobile/src/api/broker-status.ts`, #111) et alimente le bandeau « Broker MQTT indisponible » (`BrokerBanner`), distinct du bandeau « Hors ligne » du téléphone, masqué quand celui-ci est hors ligne. Cette interrogation s'ajoute aux requêtes du tableau précédent. Essai sur le VPS le 16 décembre 2026 (13 h 56, heure de Paris), app sur le téléphone de test, geste décrit dans le [scénario de démonstration](scenario-demonstration.md) :

| Étape | Résultat |
|---|---|
| `docker compose stop mqtt` | Le client MQTT de l'API journalise `connect ECONNREFUSED 127.0.0.1:1883` puis « Reconnexion au broker MQTT » toutes les 5 s |
| `GET /v1/health`, 7 s après l'arrêt | `{"status":"degraded","database":"up","broker":"down"}` (HTTP 200 : l'API elle-même répond) |
| App, 7 s après l'arrêt | Bandeau « Broker MQTT indisponible — Données en pause : l'état des objets est inconnu » ([capture](preuves/broker-coupe-bandeau.png)) |
| Pendant 80 s de panne | Aucune alerte `device_offline` créée (0 ligne dans le journal de l'API) : la détection de silence est bien suspendue |
| `docker compose start mqtt` | L'API se reconnecte à la tentative suivante (« Connecté au broker MQTT », « Abonné aux topics de l'API »), le simulateur aussi ; `GET /v1/health` revient à `broker: up` en moins de 8 s ; le bandeau disparaît ([capture](preuves/broker-coupe-reprise.png)) |
