# Synthèse du projet

L'essentiel du projet en quelques pages, pour le présenter à l'oral. Pour installer et lancer le projet, voir le [README](../README.md).

## Le projet

Une application mobile qui surveille un petit parc solaire de 20 panneaux et qui permet de le piloter à distance. Elle affiche la production en direct, prévient quand quelque chose ne va pas, et laisse l'exploitant décider quelle part de la production va dans la batterie et quelle part part sur le réseau. L'objet installé sur le site applique la consigne, ou la refuse si elle met la batterie en danger, et renvoie ce qu'il a réellement fait.

Il y a deux profils : le lecteur, qui consulte, et l'exploitant, qui peut aussi envoyer des consignes et gérer les panneaux.

## Architecture

```mermaid
flowchart LR
  ESP["ESP32 simulé dans Wokwi<br/>capteurs, batterie, relais"]
  APP["App mobile Expo"]
  PUSH["Push Expo<br/>+ Firebase"]
  subgraph VPS["VPS (Debian, pare-feu : 22, 443, 8081)"]
    MQ["Broker Mosquitto<br/>TLS mutuel"]
    SIM["Simulateur Node<br/>20 panneaux"]
    CAD["Caddy<br/>HTTPS"]
    API["API Fastify"]
    DB[("PostgreSQL<br/>+ TimescaleDB")]
  end

  ESP -- "mesures, état" --> MQ
  MQ -- "consignes" --> ESP
  SIM -- "mesures des panneaux" --> MQ
  MQ <--> API
  API <--> DB
  APP -- "REST + JWT" --> CAD
  CAD --> API
  API -- "alertes" --> PUSH
  PUSH --> APP
```

L'objet du site et le simulateur publient leurs mesures sur le broker. L'API s'y abonne, enregistre tout en base, calcule les alertes et publie les consignes. L'app ne parle qu'à l'API, en HTTPS. Les notifications passent par le service push d'Expo, qui s'appuie sur Firebase pour Android. Le broker, l'API, la base et le simulateur tournent sur un VPS ; l'ESP32 est simulé dans Wokwi et s'y connecte par Internet, comme le ferait un objet réel.

Tout le code est dans un seul dépôt. Les formats échangés (messages MQTT, requêtes, réponses) sont décrits une seule fois dans un paquet partagé, `@solar/contracts`, utilisé par l'API, l'app et le simulateur. Le firmware en reprend les mêmes valeurs.

## Pourquoi ces choix

**MQTT pour l'objet** ([D006](journal/decisions/D006-protocole-mqtt.md)). La carte du module proposait BLE ou MQTT. Un parc solaire s'étend sur plusieurs hectares et se supervise à distance : la portée de quelques mètres du BLE l'écarte, et Wokwi ne le simule pas. Face à HTTP, MQTT apporte deux mécanismes que le projet utilise directement. Le **Last Will** fait annoncer par le broker la déconnexion de l'objet : un arrêt de Wokwi est détecté en 2,2 à 3,9 s, contre plus d'une minute avec la seule détection de silence. Le message **retained** garde la dernière consigne sur le broker : un objet qui redémarre la retrouve sans rien demander. La version 3.1.1 suffit et elle est prise en charge par la bibliothèque standard de l'ESP32.

**Expo et React Native pour l'app** ([D005](journal/decisions/D005-framework-mobile.md)). Face à Flutter et Kotlin Multiplatform, Expo garde le même langage que l'API (TypeScript) : les schémas Zod de `@solar/contracts` valident aussi bien les réponses dans l'app que les requêtes dans l'API. Expo fournit aussi les notifications push, le stockage chiffré et la compilation de l'APK sans Android Studio. Les bibliothèques nécessaires existent : graphiques SVG, caméra pour le QR code, React Three Fiber pour la vue 3D.

**PostgreSQL avec TimescaleDB pour les données** ([D009](journal/decisions/D009-base-timescaledb.md)). Le projet stocke à la fois des données relationnelles (utilisateurs, panneaux, consignes, alertes) et des séries temporelles (environ 190 000 mesures par jour). TimescaleDB garde une seule base, en SQL, avec l'agrégation par intervalle et la rétention automatique de 30 jours. InfluxDB aurait demandé une deuxième base pour le relationnel.

| Partie | Outils |
|---|---|
| App | Expo, React Native, TypeScript, Expo Router, TanStack Query ; SQLite et SecureStore sur le téléphone ; graphiques et plan en SVG, vue 3D en React Three Fiber |
| API | Fastify, Zod, Drizzle |
| Base | PostgreSQL avec TimescaleDB |
| Messagerie | MQTT 3.1.1 avec Mosquitto, hébergé par nos soins |
| Objet | ESP32, PlatformIO, Wokwi |
| Hébergement | VPS Debian, Docker Compose, Caddy (HTTPS), nftables |
| Qualité | GitHub Actions, ESLint, Prettier, Vitest, Jest, gitleaks |

## Le processus

Les diagrammes suivent la méthode IDEF0. Chaque boîte est une fonction du système. À gauche, ce qui entre. À droite, ce qui sort. En haut, les règles qui la contrôlent. En bas, les outils qui la réalisent.

Vue d'ensemble : le système reçoit l'ensoleillement, les mesures et les consignes, et rend un tableau de bord, des alertes et une batterie pilotée.

![A-0 : superviser et piloter le parc solaire](conception/idef0/a-0.svg)

Les six fonctions : mesurer, transmettre, enregistrer, détecter les anomalies, restituer à l'utilisateur et piloter la batterie. L'état appliqué par l'objet revient dans la base, ce qui ferme la boucle.

![A0 : décomposition en six fonctions](conception/idef0/a0.svg)

Zoom sur les alertes : on calcule la production attendue, on évalue les règles, on ouvre ou on ferme l'alerte, puis on notifie.

![A4 : détecter les anomalies et alerter](conception/idef0/a4.svg)

Zoom sur le pilotage : l'exploitant confirme la consigne, l'API la vérifie et la publie, l'objet l'applique avec ses limites, puis rend compte de ce qu'il a fait.

![A6 : piloter la répartition batterie et réseau](conception/idef0/a6.svg)

## Comment ça marche

**Production attendue.** On compare toujours la production réelle à ce que le soleil devrait donner. Pour le site, c'est l'ensoleillement multiplié par 4. Avec 600 W/m², on attend donc 2 400 W. Pour un panneau de 200 W, on attend 600 × 200 / 1 000, soit 120 W.

**Production simulée.** Dans la démonstration, la lumière pilote toute la production : 1 000 W/m² donnent les 4 000 W de crête du site, et les 20 panneaux produisent chacun leur part. Le potentiomètre de Wokwi représente les pertes du site (encrassement, ombrage), de 0 % à 80 % : la production réelle passe sous l'attendue, ce qui peut ouvrir l'alerte de production basse ([D041](journal/decisions/D041-production-par-ensoleillement.md)). Au démarrage, Wokwi est réglé à 50 000 lux et 14 % de pertes.

**Alertes.** Si la production reste sous 70 % de l'attendu pendant une minute, une alerte « production basse » s'ouvre. Elle se ferme quand la production remonte à 80 %. Cet écart entre le seuil d'ouverture et celui de fermeture évite qu'une alerte clignote autour d'une valeur. Le même principe s'applique à la surchauffe, à la batterie faible ou pleine, à l'objet hors ligne et aux consignes sans réponse.

**Objet hors ligne et broker en panne.** Ce sont deux pannes différentes, détectées et affichées différemment :

| | Objet hors ligne | Broker en panne |
|---|---|---|
| Ce qui tombe | L'ESP32 ou sa connexion | Mosquitto, donc le client MQTT de l'API |
| Détection | Last Will `offline` publié par le broker, ou 60 s sans message de l'objet | `GET /v1/health` renvoie `broker: down` tant que le client MQTT de l'API est déconnecté |
| Alerte | Alerte critique « objet hors ligne » et notification push | Aucune : l'API suspend la détection de silence, car le silence ne prouve rien ; au retour du broker, le délai de 60 s repart de zéro |
| Dans l'app | Statut « Hors ligne », pilotage désactivé | Bandeau « Broker MQTT indisponible » : l'état des objets est inconnu |

**Pilotage.** Trois modes existent :

- manuel : l'exploitant choisit la part envoyée à la batterie, de 0 à 100 % ;
- automatique : tout va à la batterie jusqu'à 80 %, puis tout part au réseau ;
- restitution : la batterie se vide vers le réseau, sans descendre sous 20 %.

L'objet protège la batterie. Avec 4 000 W produits et une demande de 100 % vers la batterie, il n'accepte que 3 000 W, sa limite de charge : la consigne est appliquée en partie, à 75 %. Si la batterie est déjà pleine, la charge est refusée.

**Envoi d'une consigne.** L'exploitant confirme dans l'app. L'API vérifie son rôle, enregistre la consigne et la publie sur le broker, qui la garde en mémoire. L'objet l'applique dans la seconde et publie le résultat : appliquée, appliquée en partie ou refusée, avec la raison. Sans réponse au bout de 30 secondes, une alerte s'ouvre.

**Temps accéléré.** Pour la démonstration, une seconde compte pour une minute dans la batterie simulée. Elle passe de 20 % à 95 % en deux à trois minutes au lieu de deux heures et demie.

**Nouveaux panneaux.** Quand un panneau inconnu commence à publier, l'API le crée tout seul, sans position. L'exploitant le place en se tenant devant lui : la position du téléphone devient celle du panneau. Il peut aussi ajouter un panneau en scannant son QR code. Le parc de démonstration est situé près du lieu de la soutenance, pour qu'un panneau ajouté sur place apparaisse à côté des autres.

**Notifications.** Une alerte importante envoie une notification sur les téléphones, sauf quand l'app est ouverte : l'alerte y est déjà visible. Chaque téléphone retient les alertes déjà lues, et la pastille de l'onglet Alertes ne compte que les nouvelles.

**Sans réseau.** L'app garde une copie des dernières données. Sans connexion, elle les affiche avec leur heure et désactive le pilotage.

**Vue 3D.** L'onglet Carte propose une vue 3D du parc : les suiveurs pivotent selon l'angle mesuré, le soleil suit l'heure, et des flux animés montrent où part l'énergie (batterie ou réseau). La batterie et le poste réseau s'ouvrent d'un appui.

## Données et historique

Les mesures du site arrivent toutes les 5 secondes et celles des panneaux toutes les 10 secondes. Elles sont stockées dans des tables TimescaleDB découpées par jour et gardées 30 jours. Les courbes de l'app sont calculées à la demande : moyennes par minute sur une heure, par quart d'heure sur 24 heures et par heure sur 7 jours.

Le détail des tables, des topics MQTT et des routes de l'API est dans [le modèle de données](conception/01-modele-donnees.md) et [la cartographie technique](conception/03-cartographie-technique.md).

## Sécurité

- **L'objet s'authentifie par certificat, sans mot de passe.** Il s'enrôle auprès de l'API : il envoie une demande de certificat sans clé privée, l'exploitant compare l'empreinte dans l'app et accepte, l'API signe le certificat et inscrit l'objet dans les droits du broker. Une révocation lui retire ses droits immédiatement.
- **Le broker exposé n'accepte que le TLS mutuel** : certificat client signé par l'autorité du projet, non expiré et non révoqué, avec des droits par objet.
- **Tout passe par une connexion chiffrée en production** : l'API et l'enrôlement en HTTPS derrière Caddy, le broker en TLS mutuel ; le pare-feu n'ouvre que trois ports.
- **L'app se connecte avec un jeton JWT** de 8 heures, rangé dans le stockage chiffré du téléphone ; les droits de l'exploitant sont vérifiés par l'API, pas seulement masqués dans l'app.
- **Les mots de passe sont hachés en argon2id** et les tentatives de connexion sont limitées.
- **Toute entrée est validée** par les schémas partagés ; aucun secret dans le dépôt, aucune donnée personnelle dans les notifications ni dans les journaux.

Le détail des mesures, de leurs preuves et des choix (laboratoire et production, au repos, mise à jour du firmware, essais d'intrusion, RGPD, ETSI EN 303 645) est dans le [dossier sécurité](dossier-securite.md).

## Chaîne complète et résultats

De l'objet à l'app, chaque choix majeur est relié à un résultat mesuré. Les chiffres viennent du [dossier technique](dossier-technique.md), du [dossier sécurité](dossier-securite.md) et des fiches de décision citées.

| Étape | Choix | Résultat |
|---|---|---|
| Objet | Enrôlement par demande de certificat et acceptation par l'exploitant | 17 tests d'enrôlement, dont « aucune requête ni réponse ne contient de clé privée » ; acceptation en 284 ms en médiane |
| Objet | Poignée de main TLS de l'ESP32 émulé : contrôle du certificat sur événement ([D039](journal/decisions/D039-controle-du-certificat-sur-evenement.md)), connexion HTTPS conservée et certificat RSA ([D040](journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md)) | Avant : 34 s à plus de 60 s avec la chaîne ECDSA P-384, que Caddy coupait à 60 s ; vérification d'une chaîne RSA en 0,6 s |
| Broker | TLS mutuel, certificat par objet | 7 refus vérifiés sur 7 (sans certificat, expiré, autre autorité, révoqué, droits limités) ; connexion sans certificat refusée pendant la poignée de main |
| Broker | Last Will et message retained pour la présence de l'objet | Arrêt de Wokwi détecté en 3,9 s et 2,2 s, contre plus de 60 s par la seule détection de silence |
| Broker | Mesures en QoS 0, toutes les 5 s (site) et 10 s (panneaux) | Écart médian de 5,01 s et 10,00 s ; 10 % de mesures du site manquantes, dues aux redémarrages de Wokwi et aux bascules entre simulateur et ESP32, 1,6 % pour les panneaux |
| API | Broker en panne distinct d'objet hors ligne | Arrêt du broker sur le VPS : `broker: down` et bandeau en 7 s, aucune alerte « objet hors ligne » en 80 s de panne, reprise en moins de 8 s |
| API | Fastify sur le VPS | Lectures : médiane de 4,7 à 12 ms, 95e centile sous 71 ms ; connexion en 194 ms en médiane (lenteur voulue d'argon2id) |
| Base | PostgreSQL et TimescaleDB, rétention de 30 jours | 25 600 lignes (3,7 MB) pour les panneaux et 2 338 lignes (808 kB) pour le site, après cinq heures de session |
| App | Flux d'événements SSE plutôt que l'interrogation seule ([D037](journal/decisions/D037-flux-evenements-sse.md)) | 289 ms entre la publication d'une mesure et son arrivée dans l'app, pour moins de 2 s exigées |
| App | Interrogations limitées, rien en arrière-plan | Environ 90 kB par minute pour un exploitant qui parcourt tous les onglets ; zéro en arrière-plan |
| Pilotage | Consigne retained, validée par l'API puis par l'objet | 2 consignes appliquées en 0,01 s (objet joué par le simulateur, sur la même machine que l'API) |
| Ensemble | Sécurité vérifiée de l'extérieur | Seuls trois ports ouverts ; jetons forgés refusés ; injection SQL rejetée ; trafic exposé chiffré ; aucun secret dans l'historique Git (gitleaks, 111 commits) |

## Limites

- **Wokwi simule l'ESP32 à environ la moitié du temps réel**, ce qui a obligé à allonger les délais de connexion. La poignée de main TLS y prend de 34 s à plus de 60 s, alors que la connexion réseau ne prend que 16 à 40 ms : c'est un effet de l'émulation, contourné par les décisions D039 et D040.
- **La bibliothèque MQTT de l'ESP32 ne publie qu'en QoS 0** : un résultat de consigne peut se perdre, l'API le signale alors comme « sans réponse ».
- **La latence d'une consigne de l'app jusqu'à l'ESP32 n'est pas encore mesurée** : la seule mesure porte sur l'objet joué par le simulateur.
- **Une alerte qui se ferme puis se rouvre aussitôt** renvoie une notification.
- **Les notifications push demandent une APK compilée** (pas Expo Go) et un projet Firebase.
- **Le potentiomètre de Wokwi représente des pertes, pas la production** : un choix de simulation à expliquer pendant la démonstration.

## Avec un vrai ESP32

| Sujet | Ce qui changerait |
|---|---|
| Mise à jour du firmware | Aujourd'hui, recompilation et redémarrage de Wokwi. Sur un objet réel : OTA signée, deux partitions et retour arrière automatique ([dossier sécurité, section 4](dossier-securite.md#4-mise-à-jour-du-firmware)) |
| Intégrité du logiciel | Démarrage sécurisé : seule une image signée par la clé du projet démarre ; Wokwi ne le simule pas |
| Clé privée de l'objet | Aujourd'hui générée en mémoire à chaque démarrage, jamais écrite. Avec le chiffrement de la flash, elle serait conservée et l'objet n'aurait plus à s'enrôler à chaque redémarrage |
| Poignée de main TLS | Bien plus courte que dans l'émulation ; la mémoire d'une session TLS (environ 40 ko) reste à budgéter |
| Alimentation | Économie d'énergie, reprise après coupure, reconnexion Wi-Fi : rien de cela n'est simulé |
| Capteurs réels | Étalonnage et filtrage du bruit ; dans Wokwi, les valeurs sont lues sans dérive |
| Réglages de temps | Plus besoin du temps accéléré ni des délais allongés |
| Ce qui ne change pas | Le contrat des messages, l'enrôlement, le TLS mutuel, les droits par objet, l'algorithme de pilotage et la double validation des consignes |

## Améliorations

1. **Publier en QoS 1 depuis l'objet.** C'est la limite qui touche le plus l'exploitant : un résultat de consigne perdu apparaît comme une consigne sans réponse. Le contrat des messages prévoit déjà le QoS 1 ; il faut un client MQTT du firmware qui le prenne en charge.
2. **Mesurer la latence de bout en bout avec l'ESP32**, de l'appui dans l'app au résultat affiché, pour vérifier l'objectif de quelques secondes dans les conditions réelles de la démonstration.
3. **Mettre à jour le firmware à distance (OTA signée).** Sans elle, corriger une faille sur un parc réel demande d'intervenir sur chaque objet ; c'est aussi une exigence de la norme ETSI EN 303 645.

## Où on en est

**Fait** : l'API, la base, le simulateur et le firmware ; tous les écrans de l'app branchés sur l'API, avec le mode hors ligne, les alertes, les notifications et le pilotage, vérifiés de bout en bout dans Wokwi ; la sécurité de l'objet (TLS mutuel, enrôlement, révocation, écran « Objets ») ; le déploiement sur le VPS et l'APK ; le logo et l'icône de l'app ; les bonus : vue 3D immersive, rotation des panneaux, flux d'événements, ajout par QR code et bandeau « broker en panne ».

**Reste à faire** :

1. la répétition complète de la démonstration ;
2. la latence d'une consigne jusqu'à l'ESP32 et une nouvelle analyse MobSF de l'APK actuelle ;
3. le point final du journal.

Le détail de chaque besoin est dans [les besoins fonctionnels](conception/04-besoins-fonctionnels.md), et les notions du module utilisées par le projet, avec leurs sources, dans [notions et sources](notions-et-sources.md).
