# Dossier sécurité

Revue de sécurité de la chaîne objet → broker → API → app. Pour chaque mesure : ce qui est en place et sa preuve (test automatisé, essai sur le système réel, configuration). Puis, pour chaque thème du chapitre 6 du module (« Sécuriser la chaîne »), ce qui est fait et pourquoi. Le cœur du travail est la sécurité de l'objet ([D027](journal/decisions/D027-certificat-objet-et-enrolement.md), [D035](journal/decisions/D035-signature-des-certificats-par-l-api.md)).

**L'essentiel, couche par couche :**

- **Objet** : aucun mot de passe. Il génère sa clé en mémoire au démarrage et obtient un certificat par enrôlement, que l'exploitant valide en comparant l'empreinte de la clé.
- **Broker** : exposé uniquement en TLS mutuel. Il exige un certificat signé par l'autorité du projet, non expiré et non révoqué, et limite chaque objet à ses propres topics.
- **API** : servie en HTTPS. JWT de 8 h, mots de passe en argon2id, 5 tentatives de connexion par minute, rôle vérifié sur chaque route, toute entrée validée par les schémas partagés.
- **App** : jeton dans le stockage chiffré du téléphone, aucune donnée personnelle dans les notifications, aucune logique de sécurité côté client.
- **Serveur** : pare-feu qui n'ouvre que trois ports, aucun secret dans le dépôt.

Les preuves viennent du poste de développement (le « laboratoire ») et du VPS de production ; la section 2.2 les compare.

## 1. Actifs et menaces

| Actif | Pourquoi il compte |
|---|---|
| Pilotage de la batterie (consignes) | Une consigne malveillante pourrait vider la batterie ou la saturer |
| Identité de l'objet (clé privée, certificat) | Qui la détient publie des mesures au nom du site et reçoit ses consignes |
| Clé de l'autorité des objets | Elle permet de fabriquer un certificat d'objet accepté par le broker : c'est le secret le plus sensible |
| Comptes de l'app (e-mail, mot de passe, JWT) | Le rôle exploitant donne le pilotage et la gestion des objets |
| Mesures et alertes | Fiabilité de la supervision ; aucune donnée personnelle |

Menaces (STRIDE, simple) sur chaque maillon :

| Maillon | Usurpation (S) | Altération (T) | Répudiation (R) | Divulgation (I) | Déni de service (D) | Élévation (E) |
|---|---|---|---|---|---|---|
| Objet → broker (8883 ; sur le VPS, publié sur 8081, Internet) | Faux objet : **refusé**, certificat signé par l'autorité des objets exigé | Messages modifiés : **TLS** | | Écoute : **TLS** | Inondation : droits limités par l'ACL ; pas de limite de débit sur le broker (limite) | Objet qui publie hors de ses topics : **ACL** |
| Enrôlement (objet → API) | Tiers qui demande un certificat au nom de l'objet : **empreinte comparée par l'exploitant** | Réponse modifiée : l'objet vérifie nom et clé du certificat reçu | Décision horodatée, auteur enregistré | Données publiques seulement (CSR, certificat) | Demandes en masse : **limite de débit**, expiration à 30 min, une seule demande en attente par objet | Nom commun **imposé par le serveur** |
| API ↔ broker (1883, local) | Écoute locale seulement, identifiant et mot de passe | | | | | Comptes limités par l'ACL |
| App → API (REST) | Vol de mot de passe : argon2id, **limite de 5 tentatives par minute** ; vol de jeton : JWT de 8 h dans le stockage chiffré | Entrées invalides : **validation Zod** | Consignes avec leur auteur | HTTPS sur le VPS (certificat Let's Encrypt RSA 2048 servi par Caddy, [D040](journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md)) ; HTTP en développement local | Limite de débit sur la connexion et l'enrôlement | Rôle **vérifié par l'API**, pas seulement masqué dans l'app |
| Base | Pas exposée hors de la machine (port de développement seulement) | Requêtes paramétrées (Drizzle) | | Mots de passe hachés, aucun secret en base | Rétention de 30 jours des mesures | |

## 2. Mesures en place et preuves

| Mesure | Preuve |
|---|---|
| Broker sans accès anonyme, un compte et des droits par client sur l'écoute locale 1883 | `infra/mosquitto/config/mosquitto.conf` (`listener_allow_anonymous false`) et `acl` ; publication anonyme sur 1883 refusée (vérifiée sur le broker) ; le compte `simulator` n'a aucun droit sur les topics de l'objet |
| **TLS mutuel sur l'écoute exposée 8883** (publiée sur 8081 sur le VPS) : refus sans certificat, avec un certificat expiré, d'une autre autorité ou révoqué ; droits limités par l'ACL, même sur une connexion ouverte | `pnpm mqtt:check-devices` : 7 vérifications sur 7 passent (sortie reproduite en section 2.1) |
| **Enrôlement** : aucun certificat avant l'acceptation, nom commun imposé, aucune clé privée échangée, lecteur refusé (403), demande expirée à 30 min, une seule demande en attente | `apps/api/src/modules/enrollment/enrollment.test.ts` (17 tests, dont « aucune requête ni réponse ne contient de clé privée ») ; vérification de bout en bout avec le simulateur et la base réelle : demande, acceptation, connexion, révocation, refus |
| Clé de l'objet générée sur l'objet, jamais transmise ; certificat reçu vérifié par l'objet | Firmware `src/device_identity.cpp` (mbedTLS) : essai sur le poste, CSR du firmware accepté par l'API avec la même empreinte, certificat à un autre nom refusé ; simulateur : `tests/enrollment.test.ts` |
| Clé de l'autorité des objets hors du broker et hors du dépôt | `infra/mosquitto/device-ca/` ignoré par Git, jamais monté dans le conteneur du broker (`docker-compose.yml`) ; lue par l'API au moment de signer, jamais journalisée (test « ni les logs la clé de l'autorité ») |
| Connexion à l'app par JWT de 8 h, refus d'un jeton absent, invalide, expiré ou d'un compte supprimé | `apps/api/src/modules/auth/auth.test.ts` |
| Mots de passe hachés en **argon2id**, même erreur pour un e-mail inconnu et un mauvais mot de passe | `apps/api/src/db/seed.ts`, `modules/auth/service.ts` ; tests du service d'authentification |
| Limite de 5 tentatives de connexion par minute et par adresse IP, et du débit des routes publiques de l'enrôlement | Tests « 429 TOO_MANY_ATTEMPTS » (connexion) et « limite les demandes à 10 par minute » (enrôlement) |
| **Rôle exploitant vérifié par l'API** pour les consignes, les panneaux et les objets | Tests 403 de `setpoints.test.ts`, `panels.test.ts`, `enrollment.test.ts` |
| **Double validation des consignes** : API (droits, bornes, objet en ligne), puis objet (limites de la batterie) | `setpoints.test.ts` (403, 409, 422) ; algorithme de l'objet comparé au simulateur, chaque ligne du tableau « statut renvoyé » (`tools/simulator/tests/firmware-control.test.ts`, exécuté en CI) |
| Historique des consignes avec leur auteur | `GET /v1/sites/{id}/setpoints` renvoie `author` ; test de l'historique |
| Validation de toute entrée : requêtes par les schémas Zod, message MQTT invalide ignoré et journalisé | Les 63 schémas ont un exemple accepté et un refusé (`packages/contracts/tests/all-schemas.test.ts`) ; `apps/api/src/mqtt/mqtt.test.ts` |
| **Aucun secret dans le dépôt ni dans l'historique** | `gitleaks` 8.30.1 sur tout l'historique Git (`gitleaks git . --log-opts="--all"`, 111 commits, toutes les branches, 16 décembre) : « no leaks found » (première analyse : 8.28, 66 commits, 27 novembre) ; fichiers `.env`, `secrets.h`, `device-ca/`, `generated/` ignorés par Git |
| Aucun secret dans le firmware ni dans le projet Wokwi | `secrets.h` ne contient plus ni mot de passe ni clé privée : hôte, port, adresse de l'API et certificat public |
| Aucune donnée personnelle dans les notifications ni dans les journaux | Tests « le message ne contient aucune donnée personnelle » et « le journal ne contient aucune donnée personnelle » (`notifications/push.test.ts`) |
| JWT dans le stockage chiffré du téléphone, jamais dans SQLite | `apps/mobile/src/auth/session.ts` (`expo-secure-store`) ; test « n'écrit jamais le jeton dans SQLite, seulement dans expo-secure-store » (`apps/mobile/tests/api-source.test.tsx`) |

### 2.1 Refus vérifiés côté objet (D027)

```
OK     Connexion sans certificat client refusée
OK     Connexion avec un certificat expiré refusée
OK     Connexion avec un certificat d'une autre autorité refusée
OK     Certificat valide device-site01 : connexion et publication sur son topic
OK     Certificat valide : aucune publication hors de ses droits (setpoint, autre site)
OK     Connexion déjà ouverte : publication acceptée avant le retrait de l'ACL, refusée après
OK     Certificat révoqué : reconnexion refusée
```

**Demande d'enrôlement non acceptée** : tant que l'exploitant n'a pas accepté, l'API ne renvoie aucun certificat (test « renvoie l'état sans certificat tant que la demande n'est pas acceptée ») et l'objet, sans certificat, est refusé par le broker (première ligne ci-dessus). Vérifié aussi de bout en bout avec le simulateur : demande en attente, objet hors ligne et sans mesure jusqu'à l'acceptation.

### 2.2 Laboratoire et production

| Sujet | Laboratoire (poste de développement) | Production (VPS) |
|---|---|---|
| Ports | 1883 (API et simulateur, machine locale, compte et ACL), 8883 (TLS mutuel), 3000 (API), 5432 (base, développement) | Entrée ouverte par le pare-feu nftables : **22** (SSH par clé), **443** (API derrière Caddy), **8081** (broker en TLS mutuel, 8883 dans le conteneur : le réseau de l'hébergeur filtre 8883). 1883, 3000 et 5432 ne répondent pas de l'extérieur (vérifié, section 5.2) |
| Chiffrement | MQTT en TLS (8883) ; API en HTTP simple ; tunnel `bore` en HTTP pour Wokwi | MQTT en TLS mutuel (8081) ; API et enrôlement en **HTTPS** (Caddy, certificat Let's Encrypt RSA 2048, D040) ; plus de tunnel pour la démonstration |
| Authentification des objets | Certificat par objet, signé par l'autorité des objets, ACL, révocation par liste (D027, D035) | Identique ; l'objet n'a pas de mot de passe |
| Authentification des utilisateurs | JWT de 8 h, mots de passe argon2id, 5 tentatives par minute | Identique ; comptes de démonstration créés avec des mots de passe choisis au déploiement |
| Secrets | `.env` ignorés par Git ; clé de l'autorité dans `infra/mosquitto/device-ca/` | Fichiers générés sur place en `0600`, appartenant à l'utilisateur `solar`, jamais affichés ; clé de l'autorité lisible par l'API seule ; secrets EAS pour Firebase |
| Exposition réseau | Docker Desktop, ports ouverts sur la machine du développeur | Un seul service par port exposé ; service systemd `solar-api`, Docker Compose (`db`, `mqtt`) liés à 127.0.0.1 sauf le broker ; pare-feu qui refuse tout le reste |
| Journalisation | Sortie console de l'API (lisible), sans donnée personnelle | Journal JSON de Fastify dans journald (`journalctl -u solar-api`), sans donnée personnelle ; les requêtes de robots y apparaissent en 404 |

Ce que le laboratoire ne prouve pas, la production le montre : la tenue du pare-feu et l'exposition réelle à Internet sont vérifiées par les essais de la section 5.2, et le chiffrement du port exposé par la capture de la section 5.3.

## 3. Au repos

| Donnée | Où | Protection | Pourquoi |
|---|---|---|---|
| JWT et profil de l'utilisateur | Téléphone, `expo-secure-store` | Chiffrés par le Keystore Android | Le jeton donne accès à l'API pendant 8 h |
| Copie locale des réponses de l'API, alertes lues | Téléphone, SQLite (`solar.db`) | **Non chiffrée** ; effacée à la déconnexion ; **exclue des sauvegardes Android** (`allowBackup: false`) | Elle ne contient que des mesures, des alertes et des panneaux du parc, sans donnée personnelle : chiffrer coûterait une dépendance native pour un gain faible |
| Clé privée de l'objet | ESP32, mémoire vive | Jamais écrite en flash ; nouvelle clé à chaque démarrage | Wokwi est public ; pas d'élément sécurisé (limite assumée par D027) |
| Clé de l'autorité des objets | Serveur, `infra/mosquitto/device-ca/` | Hors du dépôt, jamais monté dans le broker ; sur le VPS, lisible par l'API seule | Secret le plus sensible du projet |
| Mots de passe | Base, `users.password_hash` | argon2id | |
| Secrets du serveur (base, JWT, broker, Expo) | Variables d'environnement (`.env`, ignorés par Git) | Jamais versionnés (gitleaks) ; secrets EAS pour Firebase | |

## 4. Mise à jour du firmware

**Fait** : pas d'OTA. Dans Wokwi, le firmware est mis à jour par recompilation (`pio run`) et redémarrage de la simulation ; aucune voie de mise à jour à distance n'existe, donc aucune ne peut être détournée.

**Sur un ESP32 réel**, la voie retenue serait celle d'ESP-IDF : **démarrage sécurisé** (Secure Boot v2, seule une image signée par la clé du projet démarre), **chiffrement de la flash** (la clé privée de l'objet pourrait alors y être conservée), et **OTA signée** avec deux partitions et **retour arrière** automatique si la nouvelle image ne confirme pas son bon fonctionnement. La version du firmware est déjà publiée avec le statut `online` (`firmwareVersion`), ce qui permettrait de suivre le parc.

**Pourquoi** : Wokwi ne simule ni l'eFuse du démarrage sécurisé ni l'OTA. Écrire une mise à jour à distance qu'on ne peut pas tester ouvrirait une surface d'attaque sans bénéfice pour la démonstration.

## 5. Tests d'intrusion

### 5.1 Analyse statique de l'APK (MobSF)

MobSF (image Docker `opensecurity/mobile-security-framework-mobsf`, lancée sur le poste et liée à `127.0.0.1` : l'APK n'a été envoyée à aucun service extérieur). Deux analyses :

| | 27 novembre 2026 | 16 décembre 2026 |
|---|---|---|
| APK | `preview` compilée par EAS (commit `d9f5bb9`) | Compilée en local (commit `b5607d2` de la branche du logo, fusionnée dans `develop`), celle de la démonstration |
| Score | 46/100 | 42/100 |
| Points élevés | 2 | 4, dont 2 liés à la signature de débogage |
| Avertissements | 16 | 15 |
| Traqueurs | 0 | 0 |

La baisse du score vient uniquement de la signature : l'APK du 16 décembre, compilée en local, est signée avec la clé de débogage d'Android, alors qu'EAS signe avec une clé propre au projet. Les points de fond sont les mêmes, et les deux corrections annoncées après la première analyse sont confirmées.

| Point | Gravité | Analyse | Suite donnée |
|---|---|---|---|
| APK signée avec un certificat de débogage, algorithme SHA-1 | Élevée (deux points) | Nouveau le 16 décembre : effet de la compilation locale, choisie pour éviter la file d'attente d'EAS. La clé de débogage est publique : n'importe qui pourrait signer une fausse mise à jour de l'app | **Accepté** pour la démonstration (installation manuelle sur le téléphone de test). Pour une diffusion : compiler la version finale avec EAS ou une clé de publication du projet |
| Installable sur Android 7.0 (`minSdk` 24), version sans correctifs | Élevée | Valeur par défaut d'Expo SDK 58 ; l'app ne sert qu'au téléphone de test, récent | **Accepté**. Pour une diffusion réelle : relever `minSdk` (plugin `expo-build-properties`) |
| Chiffrement AES en mode CBC avec bourrage PKCS7 (oracle de bourrage) | Élevée | Code de `androidx.biometric`, tiré par `expo-secure-store` : il crée une clé de test pour savoir si la biométrie est disponible, sans chiffrer de données reçues. `expo-secure-store` chiffre le jeton en AES-GCM | **Faux positif dans une bibliothèque** |
| Données de l'app sauvegardées (`allowBackup=true`) | Avertissement le 27 novembre | La copie SQLite des mesures partait dans la sauvegarde Google | **Corrigé et confirmé** : `android.allowBackup: false` dans `app.config.ts`, le point n'apparaît plus |
| Permissions `SYSTEM_ALERT_WINDOW`, `READ/WRITE_EXTERNAL_STORAGE` | Avertissement le 27 novembre | Ajoutées par des dépendances, inutiles à l'app | **Corrigé et confirmé** : `android.blockedPermissions`, absentes du manifeste analysé le 16 décembre |
| URL HTTP en clair dans le JavaScript | Avertissement | Le 27 novembre : l'adresse de l'API en développement (`http://localhost:3000/v1`). Le 16 décembre : seulement `http://localhost:8081/`, l'adresse du serveur de développement de React Native, jamais appelée dans l'APK ; l'API y est en `https://` | **Corrigé et confirmé** pour l'API |
| « Secrets codés en dur » (plus de 1 300 occurrences) | Avertissement | Noms de symboles natifs de React Native, Reanimated et Three.js pris pour des clés ; la configuration Firebase (`google-services.json`) est publique par nature et restreinte à l'app | **Faux positifs**, aucun secret du projet |
| Requêtes SQL brutes (SQLite) | Avertissement | Requêtes paramétrées de `src/storage/` ; aucune entrée de l'utilisateur concaténée | Aucune |
| WebView, `eval`, générateur aléatoire faible, MD5 et SHA-1, fichiers temporaires, stockage externe, adresse IP | Avertissement | Code des bibliothèques (moteur JavaScript, Expo, Firebase) ; l'app n'utilise ni WebView ni ces fonctions pour la sécurité | Aucune |
| Récepteurs exportés (Firebase, profileinstaller) | Avertissement | Protégés par des permissions système | Aucune |

Permissions sensibles, toutes utilisées et demandées à l'usage : localisation (placer un panneau), caméra (scanner le QR code d'un panneau, ajoutée depuis la première analyse) et notifications.

### 5.2 Essais actifs contre le VPS (16 décembre 2026)

Essais menés depuis le poste de développement contre la production (`<domaine>`), puis sur le VPS lui-même pour le broker. Chaque essai vise une menace du tableau STRIDE de la section 1.

| Attaque essayée | Commande | Résultat | Menace couverte |
|---|---|---|---|
| Balayage des ports courants (21, 22, 25, 80, 443, 1883, 3000, 5432, 8080, 8081, 8883) | Connexion TCP sur chaque port | Ouverts : **22, 443, 8081** seulement ; 1883, 3000, 5432 et 8883 fermés ou filtrés | Surface exposée (élévation, fuite) |
| Lecture sans jeton | `GET /v1/sites` | `401 UNAUTHENTICATED` | Usurpation |
| Jeton forgé sans signature (`alg: none`, rôle `operator`) | `GET /v1/sites` avec ce jeton | `401 UNAUTHENTICATED` | Usurpation, élévation de privilège |
| Jeton HS256 au rôle `operator` avec une signature falsifiée | `GET /v1/sites` avec ce jeton | `401 UNAUTHENTICATED` | Falsification |
| Recherche de fichier de secrets | `GET /.env` | `404 NOT_FOUND` | Fuite d'information |
| Injection SQL dans la connexion | `POST /v1/auth/login` avec `' OR 1=1 --` comme adresse | `422 INVALID_REQUEST` : rejet par le schéma Zod avant toute requête en base | Falsification, fuite |
| Connexion MQTT TLS sans certificat client | `mosquitto_pub` sur 8081 avec l'autorité du broker, sans certificat | Refus pendant la poignée de main : `tlsv13 alert certificate required` ; journal du broker : `peer did not return a certificate` | Usurpation d'un objet |
| Connexion MQTT interne sans compte | `mosquitto_pub` sur 1883 depuis le VPS | `Connection Refused: not authorised` | Usurpation |

Limites de ces essais : ils couvrent les entrées réseau et l'authentification, pas un compte `viewer` tentant une route d'exploitant (couvert par les tests automatisés de l'API, pas rejoué ici), ni une attaque par force brute (limite de 5 tentatives par minute, testée automatiquement).

### 5.3 Transit : laboratoire contre production

Capture `tcpdump` sur le VPS le 16 décembre 2026 :

- **Port 1883** (interne au VPS, API et simulateur, équivalent du laboratoire) : les messages sont lisibles en clair, par exemple `panels/P01/measurements{"v":1,"timestamp":"2026-12-16T12:59:50.244Z","production":10.7,"temperature":16.4…`. Ce port n'est joignable que depuis la machine (lié à 127.0.0.1, vérifié par le balayage ci-dessus).
- **Port 8081** (exposé, objets) : 20 paquets capturés pendant une tentative de publication ; seuls la poignée de main TLS 1.3 et des enregistrements chiffrés y circulent, la charge utile envoyée (`"secret":"visible?"`) n'apparaît dans aucun paquet (0 occurrence), et le certificat présenté est lui-même chiffré en TLS 1.3.

### 5.4 Frida : écarté

Frida sert à l'analyse **dynamique** : contourner l'épinglage de certificat, observer ou modifier l'app pendant qu'elle tourne. Il demande un téléphone rooté ou une app reconstruite avec un agent. L'app ne contient aucun secret à extraire ni aucune logique de sécurité côté client : les droits et la validation sont dans l'API, qui les vérifie de nouveau. Une analyse dynamique apprendrait donc peu, pour un coût élevé (environnement rooté, temps). Les contrôles côté serveur sont, eux, couverts par les tests de l'API.

## 6. RGPD

| Donnée personnelle | Où | Finalité | Conservation |
|---|---|---|---|
| Adresse e-mail, nom | `users` | Connexion ; nom affiché dans l'historique des consignes et les décisions d'enrôlement | Tant que le compte existe |
| Haché du mot de passe | `users` | Connexion | Tant que le compte existe |
| Jeton push Expo | `push_tokens` | Envoyer les alertes au téléphone | Supprimé à la déconnexion, ou dès qu'Expo le refuse |
| Auteur d'une consigne, d'une décision d'enrôlement | `setpoints.author_id`, `device_enrollments.decided_by` | Traçabilité du pilotage (intérêt légitime : sûreté de l'installation) | Avec la consigne ou la demande |

- **Minimisation** : rien d'autre n'est collecté (ni téléphone, ni adresse, ni localisation de l'utilisateur ; la position du téléphone sert seulement à placer un panneau et n'est pas conservée en tant que telle). Les mesures du parc ne sont pas des données personnelles.
- **Aucune donnée personnelle dans les notifications ni dans les journaux** (tests en section 2).
- **Mesures** conservées 30 jours (politique de rétention TimescaleDB).
- **Suppression d'un compte** : par **anonymisation** ([D036](journal/decisions/D036-suppression-compte-par-anonymisation.md)) : l'historique des consignes doit garder son auteur, et la base l'impose (`ON DELETE RESTRICT`). Procédure, par l'administrateur du serveur, dans une transaction :

  ```sql
  BEGIN;
  DELETE FROM push_tokens WHERE user_id = :id;
  UPDATE users
     SET email = 'supprime-' || id || '@invalid', name = 'Compte supprimé',
         password_hash = 'compte-supprime', role = 'viewer'
   WHERE id = :id;
  COMMIT;
  ```

  Le compte ne peut plus se connecter (aucun mot de passe ne correspond à ce haché), son nom disparaît de l'app, et ses jetons d'accès en cours sont refusés à leur expiration (8 h au plus). Un compte qui n'a jamais rien décidé peut être supprimé directement (`DELETE FROM users`).

## 7. ETSI EN 303 645

| Disposition | Réponse du projet |
|---|---|
| 5.1 Pas de mot de passe par défaut universel | L'objet n'a aucun mot de passe : il s'authentifie par un certificat qui lui est propre. Les comptes de l'app ont des mots de passe choisis au déploiement (variables du seed) ; `pnpm mqtt:setup` refuse le mot de passe d'exemple `change-me` pour les comptes du broker |
| 5.2 Gérer les signalements de vulnérabilités | Hors périmètre d'un projet de cours ; les dépendances sont suivies par Dependabot |
| 5.3 Maintenir le logiciel à jour | Dependabot sur le dépôt ; firmware : pas d'OTA dans Wokwi, voie OTA signée prévue pour un ESP32 réel (section 4) |
| 5.4 Stocker les paramètres de sécurité de façon sûre | Clé de l'objet en mémoire vive, clé de l'autorité hors du broker et du dépôt, JWT dans le stockage chiffré, mots de passe en argon2id |
| 5.5 Communiquer de façon sûre | TLS mutuel objet ↔ broker ; HTTPS app ↔ API et enrôlement en HTTPS sur le VPS (D040) ; HTTP seulement en développement local (données publiques, certificat vérifié par l'objet) |
| 5.6 Réduire la surface d'attaque | Une seule écoute MQTT exposée (8883 en développement, 8081 sur le VPS, certificat exigé) ; pare-feu nftables (22, 443, 8081) ; 1883 et la base sur la machine seulement ; ACL qui refuse tout par défaut ; permissions Android inutiles retirées |
| 5.7 Garantir l'intégrité du logiciel | Démarrage sécurisé non disponible dans Wokwi ; prévu pour un ESP32 réel (section 4) |
| 5.8 Protéger les données personnelles | Section 6 ; aucune donnée personnelle sur l'objet |
| 5.9 Résister aux pannes | Reconnexions automatiques (WiFi, MQTT), consigne retained réappliquée, broker en panne signalé sans fausse alerte « objet hors ligne », app utilisable hors ligne avec la copie locale, batterie protégée par l'objet même sans réseau |
| 5.10 Examiner la télémétrie | Alertes (objet hors ligne, consigne sans réponse, production basse) ; indicateurs de performance (`pnpm perf:report`) |
| 5.11 Faciliter la suppression des données | Déconnexion de l'app : copie locale et jeton push effacés ; compte anonymisé (section 6) ; objet révoqué depuis l'app |
| 5.12 Faciliter l'installation et la maintenance | Enrôlement guidé : empreinte sur le moniteur série, comparaison et acceptation dans l'app, révocation en un geste |
| 5.13 Valider les entrées | Schémas Zod pour toute requête et tout message MQTT ; analyseur de consigne du firmware comparé aux schémas ; message invalide ignoré et journalisé |

## 8. Limites connues

- Pas de limite de débit sur le broker : un objet accepté peut publier vite sur ses propres topics.
- Enrôlement en HTTP pendant le développement local (tunnel bore) : un intermédiaire peut bloquer l'enrôlement, pas obtenir un certificat utilisable. En production, il passe en HTTPS.
- Contrôle du certificat de l'objet sur événement ([D039](journal/decisions/D039-controle-du-certificat-sur-evenement.md)) : un objet révoqué encore connecté peut mettre jusqu'à 1 h (contrôle de secours) à s'en apercevoir ; il n'a déjà plus aucun droit (ACL) et toute reconnexion est refusée (liste de révocation). Cause : la poignée de main TLS de l'ESP32 émulé dure de 34 s à plus de 60 s avec la chaîne ECDSA P-384, d'où aussi le certificat RSA 2048 sur Caddy et la connexion HTTPS conservée pendant l'enrôlement ([D040](journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md)).
- Clé de l'objet en mémoire vive, sans élément sécurisé : un firmware modifié pourrait la divulguer.
- Un jeton d'accès reste valable jusqu'à son expiration (8 h) après un changement de rôle ou une anonymisation : pas de liste de révocation des JWT.
- La copie locale SQLite n'est pas chiffrée (choix expliqué en section 3).
