# Synthèse du projet

L'essentiel du projet en quelques pages, pour le présenter à l'oral. Pour installer et lancer le projet, voir le [README](../README.md).

## Le projet

Une application mobile qui surveille un petit parc solaire de 20 panneaux et qui permet de le piloter à distance. Elle affiche la production en direct, prévient quand quelque chose ne va pas, et laisse l'exploitant décider quelle part de la production va dans la batterie et quelle part part sur le réseau. L'objet installé sur le site applique la consigne, ou la refuse si elle met la batterie en danger, et renvoie ce qu'il a réellement fait.

Il y a deux profils : le lecteur, qui consulte, et l'exploitant, qui peut aussi envoyer des consignes et gérer les panneaux.

## Architecture

```mermaid
flowchart LR
  ESP["ESP32 simulé dans Wokwi<br/>capteurs, batterie, relais"]
  SIM["Simulateur Node<br/>20 panneaux"]
  MQ["Broker Mosquitto<br/>MQTT sur TLS"]
  API["API Fastify"]
  DB[("PostgreSQL<br/>+ TimescaleDB")]
  APP["App mobile Expo"]
  PUSH["Push Expo<br/>+ Firebase"]

  ESP -- "mesures, état" --> MQ
  SIM -- "mesures des panneaux" --> MQ
  MQ -- "consignes" --> ESP
  MQ <--> API
  API <--> DB
  APP -- "REST + JWT" --> API
  API -- "alertes" --> PUSH
  PUSH --> APP
```

L'objet du site et le simulateur publient leurs mesures sur le broker. L'API s'y abonne, enregistre tout en base, calcule les alertes et publie les consignes. L'app ne parle qu'à l'API, en REST. Les notifications passent par le service push d'Expo, qui s'appuie sur Firebase pour Android.

Tout le code est dans un seul dépôt. Les formats échangés (messages MQTT, requêtes, réponses) sont décrits une seule fois dans un paquet partagé, `@solar/contracts`, utilisé par l'API, l'app et le simulateur. Le firmware en reprend les mêmes valeurs.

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

## Technologies

| Partie | Outils | Raison principale |
|---|---|---|
| App | Expo, React Native, TypeScript, Expo Router, TanStack Query | Un seul langage avec l'API, build Android dans le cloud |
| Stockage sur le téléphone | SQLite, SecureStore | Affichage sans réseau ; le jeton de connexion est chiffré |
| Graphiques et plan du parc | react-native-svg | Dessinés à la main, fidèles aux maquettes, sans clé Google |
| API | Fastify, Zod, Drizzle | Validation des entrées et types partagés à partir du même schéma |
| Base | PostgreSQL avec TimescaleDB | Relationnel et séries temporelles dans une seule base |
| Messagerie | MQTT avec Mosquitto | Protocole léger fait pour les objets, broker hébergé par nos soins |
| Objet | ESP32, PlatformIO, Wokwi | Simulation complète, aucun matériel à acheter |
| Qualité | GitHub Actions, ESLint, Prettier, Vitest, Jest | Lint, types et tests à chaque pull request |

## Comment ça marche

**Production attendue.** On compare toujours la production réelle à ce que le soleil devrait donner. Pour le site, c'est l'ensoleillement multiplié par 4. Avec 600 W/m², on attend donc 2 400 W. Pour un panneau de 200 W, on attend 600 × 200 / 1 000, soit 120 W.

**Production simulée.** Dans la démonstration, la lumière pilote toute la production : 1 000 W/m² donnent les 4 000 W de crête du site, et les 20 panneaux produisent chacun leur part (un vingtième). Le potentiomètre de Wokwi représente les pertes du site (encrassement, ombrage), de 0 % à 80 % : la production réelle passe sous l'attendue, ce qui peut ouvrir l'alerte de production basse ([D041](journal/decisions/D041-production-par-ensoleillement.md)).

**Alertes.** Si la production reste sous 70 % de l'attendu pendant une minute, une alerte « production basse » s'ouvre. Elle se ferme quand la production remonte à 80 %. Cet écart entre le seuil d'ouverture et celui de fermeture évite qu'une alerte clignote autour d'une valeur. Le même principe s'applique à la surchauffe, à la batterie faible ou pleine, à l'objet hors ligne et aux consignes sans réponse.

**Objet hors ligne.** Si la connexion de l'objet tombe, le broker prévient l'API tout seul grâce au « Last Will » de MQTT. Si l'objet se tait sans se déconnecter, l'API le déclare hors ligne après 60 secondes sans message. Tant qu'il est hors ligne, on ne peut pas lui envoyer de consigne.

**Broker en panne ≠ objet hors ligne** ([#145](conception/04-besoins-fonctionnels.md)). Ce sont deux pannes différentes, détectées et affichées différemment :

| | Objet hors ligne | Broker en panne |
|---|---|---|
| Ce qui tombe | L'ESP32 (ou sa connexion) | Mosquitto, donc le client MQTT de l'API |
| Détection | Last Will `offline` publié par le broker, ou 60 s sans message de l'objet | `GET /v1/health` renvoie `broker: down` tant que le client MQTT de l'API est déconnecté |
| Alerte | Alerte `device_offline` critique et notification push | Aucune : l'API suspend la détection de silence, car le silence ne prouve rien ; au retour du broker, le délai de 60 s repart de zéro |
| Dans l'app | Statut « Hors ligne », pilotage désactivé | Bandeau « Broker MQTT indisponible » (état des objets inconnu), distinct du bandeau « Hors ligne » du téléphone |

**Pilotage.** Trois modes existent :
- manuel : l'exploitant choisit la part envoyée à la batterie, de 0 à 100 % ;
- automatique : tout va à la batterie jusqu'à 80 %, puis tout part au réseau ;
- restitution : la batterie se vide vers le réseau, sans descendre sous 20 %.

L'objet protège la batterie. Avec 4 000 W produits et une demande de 100 % vers la batterie, il n'accepte que 3 000 W, sa limite de charge : la consigne est appliquée en partie, à 75 %. Si la batterie est déjà pleine, la charge est refusée.

**Envoi d'une consigne.** L'exploitant confirme dans l'app. L'API vérifie son rôle, enregistre la consigne et la publie sur le broker, qui la garde en mémoire : un objet qui se reconnecte retrouve donc la dernière consigne. L'objet l'applique dans la seconde et publie le résultat : appliquée, appliquée en partie ou refusée, avec la raison. Sans réponse au bout de 30 secondes, une alerte s'ouvre.

**Temps accéléré.** Pour la démonstration, une seconde compte pour une minute dans la batterie simulée. Elle passe de 20 % à 95 % en deux à trois minutes au lieu de deux heures et demie.

**Nouveaux panneaux.** Quand un panneau inconnu commence à publier, l'API le crée tout seul, sans position. L'exploitant le voit dans une liste « à positionner », se place devant lui et appuie sur « Placer ici » : la position du téléphone devient celle du panneau.

**Notifications.** Une alerte importante envoie une notification sur les téléphones, sauf quand l'app est ouverte : l'alerte y est déjà visible. Chaque téléphone retient les alertes déjà lues, et la pastille de l'onglet Alertes ne compte que les nouvelles.

**Sans réseau.** L'app garde une copie des dernières données. Sans connexion, elle les affiche avec leur heure et désactive le pilotage.

## Données et historique

Les mesures du site arrivent toutes les 5 secondes et celles des panneaux toutes les 10 secondes. Elles sont stockées dans des tables TimescaleDB découpées par jour et gardées 30 jours. Les courbes de l'app sont calculées à la demande : moyennes par minute sur une heure, par quart d'heure sur 24 heures et par heure sur 7 jours.

Le détail des tables, des topics MQTT et des routes de l'API est dans [le modèle de données](conception/01-modele-donnees.md) et [la cartographie technique](conception/03-cartographie-technique.md).

## Sécurité

Ce qui est en place :
- le broker n'accepte que des connexions chiffrées en TLS, avec des droits par client ; sur l'écoute exposée sur Internet, il exige un certificat client signé par l'autorité des objets du projet, non expiré et non révoqué, et l'objet n'a pas de mot de passe ;
- l'app se connecte avec un jeton JWT valable 8 heures, rangé dans le stockage chiffré du téléphone ;
- les mots de passe sont hachés en argon2id, et les tentatives de connexion sont limitées ;
- les droits de l'exploitant sont vérifiés par l'API, pas seulement masqués dans l'app ;
- chaque requête et chaque message MQTT est validé, un message invalide est ignoré ;
- aucun secret dans le dépôt, aucune donnée personnelle dans les notifications ni dans les journaux.

- l'objet obtient son certificat par **enrôlement** : il envoie à l'API une demande de certificat (sans clé privée), l'exploitant compare l'empreinte de la clé et accepte ; l'API signe le certificat avec le nom de l'objet, quel que soit celui de la demande, puis inscrit l'objet dans l'ACL du broker. Une révocation retire ses droits et ajoute son certificat à la liste de révocation ;
- dans l'app, l'écran « Objets », réservé à l'exploitant, affiche l'empreinte complète de chaque demande, rappelle de la comparer avant d'accepter, et demande une confirmation avant de révoquer ;
- le simulateur, en mode objet du site, et le firmware de l'ESP32 suivent le même parcours : clé générée en mémoire au démarrage, empreinte affichée (moniteur série pour l'ESP32), certificat demandé à l'API puis vérifié, connexion par certificat ; le projet Wokwi ne contient ni mot de passe ni clé privée. Le parcours de l'ESP32 a été exécuté dans Wokwi sur le VPS (session du 15 décembre, [dossier technique](dossier-technique.md)) ;
- en production sur le VPS, tout passe par une connexion chiffrée : l'API est derrière Caddy en HTTPS, l'enrôlement aussi, et le broker n'est joignable qu'en TLS mutuel (port 8081). Le pare-feu nftables n'ouvre que 22 (SSH par clé), 443 et 8081 ;
- **contrôle du certificat sur événement** ([D039](journal/decisions/D039-controle-du-certificat-sur-evenement.md), #143) : l'objet ne contrôle plus son certificat auprès de l'API toutes les 30 s, mais après 3 refus du broker, avec un contrôle de secours toutes les heures. La sécurité n'en dépend pas : la révocation est appliquée par le broker (ACL et liste de révocation) ;
- **enrôlement par une seule connexion HTTPS et certificat RSA 2048 sur Caddy** ([D040](journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md), #150) : le certificat de l'API reste vérifié par une racine publique (ISRG), la chaîne RSA se vérifie bien plus vite que l'ECDSA P-384 sur l'ESP32 émulé ;
- **disponibilité visible** ([#145](conception/04-besoins-fonctionnels.md)) : un broker en panne est signalé à l'exploitant sans fausse alerte « objet hors ligne » (voir plus haut).

Le détail des mesures, de leurs preuves et des choix (au repos, mise à jour du firmware, tests d'intrusion avec MobSF, RGPD, ETSI EN 303 645) est dans le [dossier sécurité](dossier-securite.md).

## Limites

- Wokwi tourne dans le cloud et ne voit pas le PC : en développement local, on passe par un tunnel gratuit (bore) qui coupe parfois. Le serveur est maintenant sur un VPS, le tunnel n'est plus utilisé pour la démonstration.
- Wokwi simule l'ESP32 à environ la moitié du temps réel, ce qui a obligé à allonger les délais de connexion.
- **Poignée de main TLS lente sur l'ESP32 émulé** : la capture réseau du 15 décembre montre 34 s à plus de 60 s de calcul avec la chaîne ECDSA P-384 de Caddy, alors que Caddy coupe à 60 s ([D039](journal/decisions/D039-controle-du-certificat-sur-evenement.md), [D040](journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md)). Parades : contrôle du certificat sur événement, connexion HTTPS conservée pendant l'enrôlement, certificat RSA 2048. Cette lenteur vient de l'émulation, pas du réseau (16 à 40 ms de connexion TCP) ; la mise en ligne rapide après acceptation reste à confirmer dans Wokwi (#150).
- **Le potentiomètre de Wokwi représente des pertes, pas la production** : la production vient de l'ensoleillement, le potentiomètre la réduit de 0 à 80 % ([D041](journal/decisions/D041-production-par-ensoleillement.md)).
- La bibliothèque MQTT de l'ESP32 ne publie qu'en QoS 0 : un résultat de consigne peut se perdre, l'API le signale alors comme « sans réponse ».
- Une alerte qui se ferme puis se rouvre aussitôt renvoie une notification.
- Les notifications demandent un build de développement de l'app et un projet Firebase.

## Chaîne complète et résultats

De l'objet à l'app, chaque choix majeur est relié à un résultat déjà consigné dans le dépôt. Les chiffres sont repris tels quels des documents cités ; une preuve qui manque est marquée « à produire ».

| Choix | Résultat | Document |
|---|---|---|
| MQTT, Last Will et message retained pour la présence de l'objet | Arrêt de Wokwi détecté en 3,9 s et 2,2 s (session VPS du 15 décembre), contre moins de 70 s attendus par le silence de 60 s ; 65 s en local, sans Last Will, après révocation de l'objet | [Dossier technique](dossier-technique.md#valeurs-mesurées) |
| Mesures en QoS 0, toutes les 5 s (site) et 10 s (panneaux) | Écart médian de 5,01 s pour le site et de 10,00 s pour les panneaux ; 10 % de mesures du site manquantes (bascules simulateur / ESP32, redémarrages de Wokwi), 1,6 % pour les panneaux | [Dossier technique](dossier-technique.md#valeurs-mesurées) |
| Consigne retained, validée par l'API puis par l'objet | 2 consignes appliquées en 0,01 s chacune (objet joué par le simulateur, même machine que l'API) ; latence avec l'ESP32 de Wokwi : à produire (#56) | [Dossier technique](dossier-technique.md#valeurs-mesurées) |
| Flux d'événements SSE plutôt que l'interrogation seule | 289 ms entre la publication MQTT d'une mesure et l'arrivée du signal (dont 250 ms de regroupement), pour moins de 2 s exigées ; l'interrogation passe à 60 s tant que le flux est ouvert | [D037](journal/decisions/D037-flux-evenements-sse.md), [dossier technique](dossier-technique.md#côté-app--interrogations-de-lapi) |
| Interrogations de l'app limitées, rien en arrière-plan | Environ 90 kB par minute, soit environ 5,4 MB par heure, pour un exploitant qui a parcouru tous les onglets ; zéro en arrière-plan (#111) | [Dossier technique](dossier-technique.md#côté-app--interrogations-de-lapi) |
| TLS mutuel sur le broker, certificat par objet | 7 vérifications sur 7 (sans certificat, expiré, autre autorité, révoqué, droits limités par l'ACL) | [Dossier sécurité](dossier-securite.md#21-refus-vérifiés-côté-objet-d027) |
| Enrôlement par CSR et acceptation par l'exploitant | 17 tests d'enrôlement, dont « aucune requête ni réponse ne contient de clé privée » ; acceptation en 284 ms en médiane (signature et rechargement du broker) | [Dossier sécurité](dossier-securite.md), [dossier technique](dossier-technique.md#valeurs-mesurées) |
| Poignée de main TLS de l'ESP32 émulé : contrôle du certificat sur événement (D039), connexion HTTPS conservée et certificat RSA 2048 (D040) | Avant : 34 s à plus de 60 s avec la chaîne ECDSA P-384, Caddy coupant à 60 s ; interrogation de suivi de l'enrôlement à 47 s, connexion MQTT à 12 s ; vérification de la chaîne RSA du broker en 0,6 s. Après : mise en ligne en quelques secondes à confirmer dans Wokwi, à produire (#150) | [D039](journal/decisions/D039-controle-du-certificat-sur-evenement.md), [D040](journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md) |
| Hachage argon2id, limite de 5 tentatives par minute | Connexion en 194 ms en médiane (lenteur voulue) | [Dossier technique](dossier-technique.md#valeurs-mesurées), [dossier sécurité](dossier-securite.md) |
| API Fastify légère sur le VPS | Lectures : médiane de 4,7 à 12 ms, 95e centile sous 71 ms (`GET /v1/sites/{id}` 10,2 ms et 70,5 ms) ; robots (`/.env`, `/.git/HEAD`) : 404 en moins de 2 ms | [Dossier technique](dossier-technique.md#valeurs-mesurées) |
| PostgreSQL et TimescaleDB, rétention de 30 jours | 25 600 lignes (3,7 MB) pour les panneaux et 2 338 lignes (808 kB) pour le site, après cinq heures de session | [Dossier technique](dossier-technique.md#valeurs-mesurées) |
| Validation de toute entrée par les schémas Zod partagés | Les 63 schémas ont un exemple accepté et un exemple refusé | [Dossier sécurité](dossier-securite.md) |
| Aucun secret dans le dépôt | `gitleaks` 8.30.1 : « no leaks found » sur 111 commits, toutes les branches (16 décembre) | [Dossier sécurité](dossier-securite.md) |
| Analyse statique de l'APK | MobSF : 46/100, 2 points élevés (un faux positif de bibliothèque, un accepté), aucun traqueur ; nouvelle analyse de l'APK actuelle à produire | [Dossier sécurité, section 5.1](dossier-securite.md#51-analyse-statique-de-lapk-mobsf) |
| Essais actifs contre le VPS | Seuls 22, 443 et 8081 ouverts ; jetons forgés (`alg: none`, signature falsifiée) refusés en 401 ; injection SQL rejetée en 422 ; MQTT sans certificat client refusé pendant la poignée de main TLS ; trafic du port exposé chiffré, celui du port interne lisible (16 décembre) | [Dossier sécurité, sections 5.2 et 5.3](dossier-securite.md#52-essais-actifs-contre-le-vps-16-décembre-2026) |
| Broker en panne distinct d'objet hors ligne (#145) | Tests du bandeau et de la suspension du silence ; arrêt du conteneur `mqtt` sur le VPS le 16 décembre : `broker: down` et bandeau en 7 s, aucune alerte `device_offline` en 80 s de panne, reprise en moins de 8 s ([dossier technique](dossier-technique.md#robustesse--disponibilité-du-broker-145)) | [Scénario de démonstration](scenario-demonstration.md) |
| Production pilotée par l'ensoleillement, potentiomètre = pertes (D041) | Décision et tests ; mesure en démonstration : à produire | [D041](journal/decisions/D041-production-par-ensoleillement.md) |

## Avec un vrai ESP32

Le projet tourne sur un ESP32 émulé. Avec un objet réel, ce qui change, et ce qui ne change pas :

| Sujet | Ce qui changerait |
|---|---|
| Mise à jour du firmware | Aujourd'hui, recompilation et redémarrage de Wokwi, sans OTA. Sur un objet réel : OTA d'ESP-IDF signée, deux partitions et retour arrière automatique ([dossier sécurité, section 4](dossier-securite.md#4-mise-à-jour-du-firmware)) |
| Intégrité du logiciel | Démarrage sécurisé (Secure Boot v2) : seule une image signée par la clé du projet démarre ; Wokwi ne simule pas l'eFuse |
| Clé privée de l'objet | Aujourd'hui générée en mémoire vive à chaque démarrage, jamais écrite en flash. Avec le chiffrement de la flash, elle pourrait être conservée, et l'objet n'aurait plus à s'enrôler à chaque redémarrage ; un élément sécurisé serait l'étape suivante |
| Fiabilité de la remontée | La bibliothèque MQTT utilisée ne publie qu'en QoS 0 : un résultat de consigne peut se perdre et apparaître « sans réponse ». Un client MQTT du firmware capable de publier en QoS 1 (comme le prévoit le contrat) supprimerait cette perte |
| Poignée de main TLS | La lenteur de 34 s à plus de 60 s est un effet de l'émulation. Sur un ESP32 réel, la durée serait bien plus courte (non mesurée ici, à produire) ; la mémoire pour une session TLS (environ 40 ko selon D040) resterait à budgéter |
| Alimentation | L'objet réel tourne sur batterie ou sur le site : économie d'énergie, reprise après coupure, durée de la reconnexion Wi-Fi ; rien de cela n'est simulé |
| Capteurs réels | Ensoleillement, température, tension et courant demandent un étalonnage et un filtrage du bruit ; aujourd'hui, ce sont des composants Wokwi dont la valeur est lue sans dérive |
| Réglages de temps | Plus besoin du temps accéléré ni de délais allongés pour Wokwi (environ la moitié du temps réel) |
| Ce qui ne change pas | Le contrat des messages, l'enrôlement par CSR, le TLS mutuel, l'ACL, l'algorithme de pilotage et la double validation des consignes |

## Où on en est

**Fait** : l'API, la base, le simulateur, le firmware, tous les écrans de l'app branchés sur l'API, le mode hors ligne, les alertes, les notifications et le pilotage, vérifiés de bout en bout dans Wokwi ; la sécurité de l'objet (TLS mutuel du broker, enrôlement par l'API, écran « Objets », enrôlement du simulateur et du firmware) ; le déploiement sur le VPS (#54) et l'APK (#53) ; le dossier sécurité (#51), les tests (#52) et la documentation (#55) ; les bonus vue 3D (#58, corrigée par #148, vérifiée sur le téléphone), rotation des panneaux (#59), flux d'événements (#60) et ajout par QR code (#63) ; le bandeau « broker en panne » (#145) ; la production pilotée par l'ensoleillement (#152). Les vérifications des issues du socle #20, #38, #39, #40 et #62 sont closes.

**En cours** (pull requests ouvertes, non fusionnées) :
- #155 : vue 3D immersive (#154) ;
- #157 : réglages de départ de Wokwi à 50 000 lux et 14 % de pertes (#156) ;
- #158 : numéro de série sans zéro de tête (#146).

**Reste à faire** :
1. la démonstration et sa répétition (#56) ;
2. les valeurs de performance d'une session de démonstration (#110 : la commande et une première session sur le VPS existent), dont la latence d'une consigne envoyée depuis l'app à l'ESP32 de Wokwi ;
3. le logo de l'app (#141) ;
4. le point final du journal (#57).

Le détail de chaque issue est dans [les besoins fonctionnels](conception/04-besoins-fonctionnels.md).

Les notions du module utilisées par le projet, avec leurs sources : [notions et sources](notions-et-sources.md).
