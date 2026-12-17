# Supervision et pilotage d'un parc solaire

**Dossier de projet** · Module "Applications mobiles et connectées" · M2 DFS · Décembre 2026

Samuel LANDAIS · Mathis Mercier

---

## Sommaire

**[Partie 1 — Dossier technique](#partie-1--dossier-technique)**

- [1. Contexte et périmètre](#1-contexte-et-périmètre)
- [2. Architecture et chaîne de bout en bout](#2-architecture-et-chaîne-de-bout-en-bout)
- [3. Application mobile](#3-application-mobile)
- [4. Dialogue temps réel avec l'objet](#4-dialogue-temps-réel-avec-lobjet)
- [5. Robustesse et reprise](#5-robustesse-et-reprise)
- [6. Données, stockage et observation](#6-données-stockage-et-observation)
- [7. Limites et perspectives](#7-limites-et-perspectives)

**[Partie 2 — Dossier sécurité](#partie-2--dossier-sécurité)**

- [1. Identités et authentification](#1-identités-et-authentification)
- [2. Actifs et menaces](#2-actifs-et-menaces)
- [3. Mesures en place et preuves](#3-mesures-en-place-et-preuves)
- [4. Laboratoire et production](#4-laboratoire-et-production)
- [5. Données au repos et mise à jour du firmware](#5-données-au-repos-et-mise-à-jour-du-firmware)
- [6. Tests d'intrusion](#6-tests-dintrusion)
- [7. RGPD et ETSI EN 303 645](#7-rgpd-et-etsi-en-303-645)
- [8. Limites connues](#8-limites-connues)

**[Annexe — Preuves archivées](#annexe--preuves-archivées)**

---

# Partie 1 — Dossier technique

## 1. Contexte et périmètre

Un petit parc solaire de 20 panneaux, associé à une batterie et raccordé au réseau, doit être surveillé et piloté à distance. L'exploitant a besoin de voir la production en direct, d'être prévenu quand quelque chose ne va pas, et de décider quelle part de la production va dans la batterie et quelle part est vendue sur le réseau.

Le système livré comprend :

- un **objet de site** (ESP32 simulé dans Wokwi) qui mesure l'ensoleillement et la température, pilote la batterie et les relais, et applique les consignes reçues en protégeant la batterie ;
- un **simulateur** qui joue les 20 panneaux, leur production suivant l'ensoleillement mesuré par l'objet ;
- un **broker MQTT** (Mosquitto) qui relie les objets au serveur ;
- une **API** (Fastify, TypeScript) qui enregistre les mesures, calcule les alertes et publie les consignes ;
- une **base** PostgreSQL avec l'extension TimescaleDB ;
- une **application Android** (Expo, React Native) pour deux profils : le lecteur, qui consulte, et l'exploitant, qui pilote et gère les objets.

Le serveur (broker, API, base, simulateur) tourne sur un VPS Debian. L'application est installée sur un téléphone de test à partir d'une APK.

Le diagramme de contexte (A-0) présente le système comme une seule fonction : ses entrées (ensoleillement, production, température, consignes), ses contrôles (seuils, règles de pilotage, rôles), ses mécanismes et ses sorties.

![IDEF0 A-0 : le système dans son contexte](conception/idef0/a-0.svg)

Le diagramme A0 ci-dessous décompose ensuite le système en six fonctions : mesurer, transmettre, enregistrer, détecter les anomalies, restituer à l'utilisateur et piloter la batterie. L'état appliqué par l'objet revient dans la base, ce qui ferme la boucle.

La fonction "Transmettre" repose sur MQTT : en TLS mutuel pour l'objet, qui passe par Internet, et en clair sur l'écoute locale du broker pour l'API et le simulateur, hébergés sur la même machine.

![IDEF0 A0 : décomposition du système en six fonctions](conception/idef0/a0.svg)

## 2. Architecture et chaîne de bout en bout

```mermaid
flowchart TB
  ESP["ESP32 (Wokwi)<br/>capteurs, batterie, relais"]
  APP["App Android (Expo)"]
  subgraph VPS["VPS Debian · pare-feu : 22, 443, 8081"]
    direction TB
    MQ["Mosquitto<br/>8081 : TLS mutuel (objets)<br/>1883 : local, comptes"]
    CAD["Caddy (HTTPS, 443)"]
    API["API Fastify"]
    SIM["Simulateur<br/>20 panneaux"]
    DB[("PostgreSQL + TimescaleDB")]
  end
  PUSH["Push Expo + Firebase"]
  ESP <-- "mesures, état / consignes<br/>MQTT 8081" --> MQ
  ESP -- "enrôlement HTTPS" --> CAD
  SIM <-- "1883" --> MQ
  MQ <-- "1883" --> API
  CAD --> API
  API --> DB
  APP <-- "REST + JWT, flux SSE" --> CAD
  API -- "alertes" --> PUSH
  PUSH --> APP
```

En fonctionnement, l'objet ne parle qu'au broker ; il n'appelle l'API en HTTPS que pour son enrôlement. L'application ne parle qu'à l'API, requêtes REST et flux d'événements passant tous deux par Caddy. Le broker a deux écoutes : 8081, exposée, réservée aux objets en TLS mutuel, et 1883, liée à la machine, pour l'API et le simulateur, chacun avec son compte. L'API fait le lien : elle s'abonne aux mesures, les enregistre, évalue les règles d'alerte et publie les consignes. Caddy, placé devant l'API, termine le HTTPS avec un certificat Let's Encrypt.

Tous les formats échangés (messages MQTT, requêtes et réponses HTTP) sont décrits une seule fois, sous forme de schémas Zod, dans un paquet partagé (`@solar/contracts`) utilisé par l'API, l'application et le simulateur. Le firmware reprend les mêmes valeurs. Un écart de format entre deux composants est donc détecté à la compilation ou par les tests, et non pendant l'exécution.

### 2.1 Trajet d'une mesure

1. L'objet lit ses capteurs toutes les 5 s et publie la mesure sur `solar/SITE01/measurements`.
2. Le broker vérifie le certificat de l'objet et ses droits sur ce topic, puis transmet la mesure à l'API.
3. L'API valide le message par son schéma, l'enregistre dans une table TimescaleDB, émet un signal sur le flux d'événements, puis évalue les règles d'alerte.
4. L'application reçoit le signal et relit la donnée concernée en REST.

**Résultat :** 289 ms entre la publication MQTT d'une mesure et l'arrivée du signal dans l'application, dont 250 ms de regroupement volontaire des signaux, pour une exigence de 2 s.

### 2.2 Trajet d'une consigne

```mermaid
sequenceDiagram
  actor E as Exploitant
  participant A as App
  participant P as API
  participant B as Broker
  participant O as Objet
  E->>A: choisit la répartition et confirme
  A->>P: POST consigne (JWT)
  P->>P: rôle, bornes, objet en ligne
  P->>P: enregistre la consigne (envoyée)
  P->>B: publie la consigne (QoS 1, retained)
  P-->>A: 202, consigne "envoyée"
  B->>O: consigne
  O->>O: applique dans les limites de la batterie
  O->>B: résultat : appliquée, en partie, refusée (QoS 0 sur l'ESP32)
  B->>P: résultat
  P-->>A: signal SSE
  A->>P: relit le statut (REST)
  Note over P: sans résultat après 30 s : "sans réponse" et alerte
```

La consigne est validée deux fois : par l'API (droits de l'utilisateur, bornes, objet en ligne), puis par l'objet, qui seul connaît l'état réel de la batterie. Avec 4 000 W produits et une demande de 100 % vers la batterie, l'objet n'accepte que 3 000 W, sa limite de charge, et répond "appliquée en partie, 75 %". Sans réponse au bout de 30 s, la consigne passe "sans réponse" et une alerte s'ouvre.

**Résultat :** avec l'ESP32 de Wokwi, la réponse de l'objet est enregistrée 1,5 s puis 9,5 s après la consigne (deux essais du 17 décembre, mesurés en base entre la création de la consigne et sa réponse) ; avec l'objet joué par le simulateur, sur la même machine que l'API, 0,01 s. L'écart vient de l'émulation de l'ESP32, qui tourne environ deux fois moins vite que le temps réel et dont la boucle publie par à-coups.

![Consigne de 90 % vers la batterie, appliquée en partie à 75 % par l'objet (ESP32 dans Wokwi)](preuves/consigne-appliquee-en-partie.png)

### 2.3 Récapitulatif des résultats

| Maillon | Choix | Résultat |
|---|---|---|
| Objet → broker | Last Will et message retained | Objet passé hors ligne moins d'une seconde après la déconnexion constatée par le broker lors des essais des 15 et 17 décembre, avant l'ajout d'un délai de grâce de 2 s (voir 5.2) ; 65 s à 87 s par la seule détection de silence |
| Broker | Mesures en QoS 0, toutes les 5 s (site) et 10 s (panneaux) | Écart médian de 5,01 s et 10,00 s ; 14,4 % de mesures du site manquantes (redémarrages de Wokwi), 1,5 % pour les panneaux |
| Broker | TLS mutuel, certificat par objet | 7 vérifications sur 7 conformes (refus sans certificat, expiré, autre autorité, révoqué ; droits limités) |
| API | Broker en panne distinct d'objet hors ligne | Plantage du broker : bandeau, aucune alerte en 78 s de panne. Arrêt propre et redémarrage : fausses alertes constatées le 17 décembre, corrigées depuis et vérifiées par des tests (voir 5.2) |
| API | Fastify sur le VPS | Lectures : médiane de 4,7 à 29,4 ms, 95e centile sous 71 ms |
| Base | TimescaleDB, rétention de 30 jours | 213 440 lignes de panneaux en 30 MB ; environ 30 MB par jour en fonctionnement continu |
| App | Flux d'événements plutôt que l'interrogation seule | 289 ms de la publication au signal reçu ; 29 requêtes par minute au lieu d'environ 50 |
| App | Aucune requête en arrière-plan | Environ 90 kB par minute au premier plan, zéro en arrière-plan |

## 3. Application mobile

### 3.1 Choix du framework

Trois solutions ont été comparées : Expo (React Native), Flutter et Kotlin Multiplatform.

| Critère | Expo (React Native) | Flutter | Kotlin Multiplatform |
|---|---|---|---|
| Langage | TypeScript, comme l'API | Dart, à apprendre | Kotlin, à apprendre |
| Formats partagés avec l'API | Mêmes schémas Zod, importés tels quels | À réécrire | À réécrire |
| Notifications push (Firebase sur Android) | Firebase dans l'app ; le serveur envoie par un appel HTTP au service push d'Expo | Firebase dans l'app et sur le serveur | Firebase dans l'app et sur le serveur |
| Stockage chiffré, SQLite, caméra | Modules Expo prêts à l'emploi | Paquets tiers | Bibliothèques par plateforme |
| Compilation de l'APK | EAS ou Gradle, sans Android Studio | Android Studio ou ligne de commande | Android Studio |

Expo a été retenu parce qu'il garde un seul langage sur l'ensemble du projet : les réponses de l'API sont validées dans l'application par les mêmes schémas que les requêtes côté serveur. La contrepartie est que les notifications push imposent une APK compilée, l'application Expo Go ne suffisant pas.

### 3.2 Écrans et retour visuel

L'application compte quatre onglets : Supervision (production, batterie, courbes), Carte (plan du parc et vue 3D), Pilotage et Alertes. L'écran Objets (enrôlement et révocation), réservé à l'exploitant, s'ouvre depuis Supervision.

Chaque état de connexion a son propre retour visuel :

| Situation | Affichage |
|---|---|
| Téléphone sans réseau | Bandeau "Hors ligne", dernières données avec leur heure, pilotage désactivé |
| Broker en panne | Bandeau "Broker MQTT indisponible — Données en pause : l'état des objets est inconnu" |
| Objet hors ligne | Statut "Hors ligne" de l'objet, pilotage désactivé avec son message |
| Consigne en cours | Statut "envoyée", puis "appliquée", "appliquée en partie", "refusée" ou "sans réponse" |
| Nouvelle alerte | Pastille sur l'onglet Alertes, bandeau et notification si l'app n'est pas au premier plan |

| ![Broker en panne : bandeau dédié, objet dans son dernier état connu](preuves/broker-plantage-75s.png) | ![Téléphone sans réseau : données datées, pilotage désactivé](preuves/telephone-hors-ligne.png) |
|:---:|:---:|
| Broker en panne : bandeau dédié, objet dans son dernier état connu | Téléphone sans réseau : données datées, pilotage désactivé |

### 3.3 Cycle de vie

| État | Comportement | Vérification |
|---|---|---|
| Premier plan | Interrogations périodiques et flux d'événements actifs | Tests `app-focus.test.tsx` |
| Arrière-plan | Aucune requête : TanStack Query, relié à l'état de l'application, suspend les interrogations et les nouvelles tentatives. Les alertes arrivent par notification push | "aucune requête pendant que l'app est en arrière-plan" |
| Retour au premier plan | Les données des écrans affichés sont relues aussitôt | "le retour au premier plan rafraîchit aussitôt les données affichées" |
| Arrêt puis relance | Session restaurée depuis le stockage chiffré ; dernières données relues dans la copie locale SQLite, affichées avant la première réponse de l'API | "la date affichée est celle de la copie locale relue sans réseau" |

### 3.4 Mode hors ligne

Chaque réponse de l'API est copiée dans SQLite sur le téléphone. Sans réseau, l'application affiche cette copie avec sa date, signale "Hors ligne" et désactive le pilotage : une consigne envoyée sans connaître l'état réel de l'objet serait dangereuse. Au retour du réseau, les données sont relues automatiquement. La copie est effacée à la déconnexion de l'utilisateur.

### 3.5 Permissions

Trois permissions sensibles sont demandées, chacune au moment où elle sert et jamais au démarrage :

- **Notifications** : recevoir les alertes. Un refus désactive les notifications sans erreur ; l'application reste utilisable.
- **Localisation** : placer un panneau sur le plan en se tenant devant lui. La position sert une fois et n'est pas conservée en tant que telle.
- **Caméra** : scanner le QR code d'un panneau pour l'ajouter.

Les permissions ajoutées par des dépendances et inutiles à l'application (`SYSTEM_ALERT_WINDOW`, accès au stockage externe) ont été bloquées dans la configuration ; l'analyse de l'APK confirme leur absence du manifeste.

### 3.6 Accessibilité

- Un libellé d'accessibilité sur chaque élément interactif sans texte, et des mesures lues avec leurs unités en toutes lettres par le lecteur d'écran.
- Des zones tactiles d'au moins 48 px.
- Aucun état signalé par la couleur seule : chaque statut est accompagné d'un mot (test "accompagne toujours l'état d'un mot").
- Des bandeaux annoncés comme des alertes au lecteur d'écran, des erreurs de formulaire lues avec leur champ.
- Un thème clair et un thème sombre construits sur les mêmes jetons de couleur ; aucune couleur n'est écrite en dur dans les écrans.

### 3.7 Consommation réseau : mesure et comparaison

Tailles des réponses mesurées avec les données de démonstration (20 panneaux) :

| Requête | Période d'interrogation | Taille | Débit |
|---|---|---|---|
| État du site | 5 s | 1,1 kB | 12,7 kB/min |
| Courbe 24 h du site | 30 s | 13,6 kB | 27,3 kB/min |
| Alertes actives | 5 s | 0,9 kB | 10,5 kB/min |
| Demandes d'enrôlement (exploitant) | 5 s | 0,9 kB | 10,6 kB/min |
| Panneaux du site | 10 s | 4,8 kB | 28,7 kB/min |

Par l'interrogation seule, un exploitant qui a parcouru tous les onglets consomme environ 90 kB par minute, soit 5,4 MB par heure, et une donnée peut avoir jusqu'à 5 à 30 s de retard. Avec le flux d'événements, les interrogations passent à une fois par minute tant que le flux est ouvert, et l'application ne relit une donnée que lorsqu'un signal annonce son changement, 289 ms après la publication MQTT. Si le flux se coupe, les fréquences du tableau reprennent aussitôt : la fraîcheur des données ne dépend jamais du seul flux.

**Mesure sur le téléphone de test** (17 décembre, écran Supervision, 5 minutes sans interaction, requêtes relevées dans le journal de l'API) :

| Requête | Flux ouvert (mesuré) | Interrogation seule (périodes du code) |
|---|---|---|
| Alertes actives | 6 | 60 |
| Demandes d'enrôlement | 10 | 60 |
| Courbe du site | 5 | 10 |
| État du site et liste des sites | 67, à chaque signal | 60 (la liste n'est relue que sur signal) |
| État du broker (`/v1/health`) | 58 | 60 |
| **Total** | **146, soit 29 par minute** | **environ 250, soit 50 par minute** |

Le flux réduit les requêtes de 40 %, tout en rendant l'affichage plus frais : la vue est relue à chaque mesure annoncée plutôt qu'à heure fixe. Le reste est dominé par l'état du broker, interrogé toutes les 5 s indépendamment du flux : le diffuser lui aussi sur le flux est la prochaine économie.

### 3.8 Démonstration sur téléphone

L'application est installée à partir d'une APK compilée en local sur un téléphone Android de test, et se connecte à l'API de production en HTTPS. La démonstration ne dépend pas du poste de développement : le serveur tourne sur le VPS et l'ESP32 dans Wokwi s'y connecte par Internet.

**Limite :** l'APK de démonstration est signée avec la clé de débogage d'Android. Une diffusion réelle demanderait une signature par une clé propre au projet (EAS ou clé de publication).

## 4. Dialogue temps réel avec l'objet

### 4.1 Choix du protocole

| Axe | MQTT | HTTP (interrogation) | BLE |
|---|---|---|---|
| Portée | Internet | Internet | Quelques mètres : incompatible avec un parc de plusieurs hectares supervisé à distance |
| Envoi d'une consigne à l'objet | Immédiat : l'objet est abonné | L'objet doit interroger le serveur en boucle | Téléphone à proximité |
| Détection d'une panne de l'objet | Last Will publié par le broker : **moins d'une seconde mesurée** entre la déconnexion vue par le broker et l'objet hors ligne, soit environ 2 s avec le délai de grâce ajouté depuis | Attendre un silence : **65 à 87 s mesurées** sans Last Will | Perte de la liaison locale |
| Reprise après redémarrage | Message retained : l'objet retrouve la dernière consigne sans rien demander | L'objet doit la redemander | Non applicable |
| Coût sur l'objet | Une connexion TLS gardée ouverte | Une poignée de main TLS par requête, lente sur l'ESP32 émulé (34 à plus de 60 s) | Faible |
| Simulation dans Wokwi | Oui | Oui | Non |

MQTT a été retenu. La version 3.1.1 suffit (Last Will, retained et QoS 1 en font partie) et elle est prise en charge par PubSubClient, la bibliothèque MQTT la plus répandue sur ESP32, qui ne gère pas MQTT 5.

### 4.2 Qualité de service

| Message | QoS | Raison |
|---|---|---|
| Mesures (site, panneaux) | 0 | Une mesure perdue est remplacée 5 ou 10 s plus tard ; un accusé de réception doublerait les échanges pour rien |
| Consignes | 1, retained | Une consigne ne doit pas se perdre ; un doublon est sans effet, l'objet appliquant le même état |
| Statut de l'objet (`online`, Last Will `offline`) | 1, retained | La présence doit être fiable ; le dernier statut reste lisible par un nouvel abonné. Le Last Will de l'ESP32 est bien en QoS 1, car c'est le broker qui le publie |
| Messages publiés par l'ESP32 (`online`, état, résultat d'une consigne) | 1 prévu, 0 en pratique | PubSubClient ne publie qu'en QoS 0 ; le simulateur publie en QoS 1 |

**Résultats** (session du 15 décembre, rapport archivé) : l'écart médian entre deux mesures du site est de 5,01 s (95e centile 5,03 s) et de 10,00 s pour les panneaux (1,5 % de mesures manquantes sur 27 640). Côté site, 14,4 % des mesures manquent, mais elles correspondent aux bascules entre simulateur et ESP32 et aux redémarrages de Wokwi (écart maximal de 309 s), pas à des pertes du réseau. Le QoS 0 suffit donc en régime normal.

**Limite :** un résultat de consigne publié par l'ESP32 peut se perdre. L'API le signale alors "sans réponse", alors que la consigne a été appliquée ; une réponse tardive reprend son statut.

### 4.3 La valeur suit le capteur

Dans Wokwi, le capteur de lumière règle l'ensoleillement : 1 000 W/m² donnent les 4 000 W de crête du site, et les 20 panneaux produisent chacun leur part. Un potentiomètre représente les pertes du site (encrassement, ombrage) de 0 à 80 %. Toute modification d'un capteur est publiée à la mesure suivante (au plus 5 s), puis signalée à l'application en moins d'une seconde, par le chemin décrit en 2.1.

| ![Avant : production de 700 W, potentiomètre à 17 %](preuves/capteur-avant.png) | ![Après : potentiomètre à 100 %, production de 4,00 kW](preuves/capteur-apres.png) |
|:---:|:---:|
| Avant : production de 700 W, potentiomètre à 17 % | Après : potentiomètre à 100 %, production de 4,00 kW |

Le firmware exécuté lors de ces captures est la version du 15 décembre, où le potentiomètre règle directement la part de la production ; dans la version actuelle, il représente les pertes. Le chemin de la mesure est identique.

### 4.4 Seuils et alertes

La production réelle est toujours comparée à la production attendue (ensoleillement × 4 pour le site). Une alerte "production basse" s'ouvre si la production reste sous 70 % de l'attendu pendant une minute, et se ferme quand elle remonte à 80 %. Cet écart entre seuil d'ouverture et seuil de fermeture empêche une alerte de clignoter autour d'une valeur. La règle ne s'applique qu'au-dessus de 100 W/m² d'ensoleillement, pour ne pas alerter la nuit. Le même principe de double seuil s'applique à la surchauffe et à la batterie faible ou pleine ; les alertes "objet hors ligne" et "consigne sans réponse" se ferment, elles, sur un événement (retour de l'objet, réponse tardive). Une alerte importante déclenche une notification push, sans aucune donnée personnelle.


Le zoom IDEF0 sur la fonction A4 détaille cette chaîne : calcul de la production attendue, évaluation des règles avec hystérésis, ouverture ou résolution de l'alerte, puis notification.

![IDEF0 A4 : détection des anomalies et alertes](conception/idef0/a4.svg)

### 4.5 Une commande sans effet de bord

- L'API refuse une consigne si l'utilisateur n'est pas exploitant (403), si une valeur est hors bornes (422) ou si l'objet est hors ligne (409), sans rien publier. Tests : "refuse un lecteur (403) et une requête sans jeton (401), sans rien enregistrer", "refuse les valeurs invalides avec 422", "refuse avec 409 DEVICE_OFFLINE si l'objet n'est pas en ligne".
- L'objet applique la consigne dans les limites de la batterie : jamais sous 20 % en restitution, charge limitée à 3 000 W, charge refusée si la batterie est pleine.
- La consigne étant retained, un objet qui redémarre retrouve l'état voulu, et non une valeur par défaut.
- L'algorithme de pilotage du firmware (C++) est compilé et confronté à celui du simulateur (TypeScript) sur une grille d'entrées et sur chaque ligne du tableau des statuts renvoyés, y compris le cas "appliquée en partie, 75 %" (`firmware-control.test.ts`, exécuté en intégration continue).


Le zoom IDEF0 sur la fonction A6 suit une consigne de bout en bout : saisie et confirmation dans l'application, validation et publication par l'API, application de l'algorithme par l'objet, puis compte rendu de l'état appliqué.

![IDEF0 A6 : pilotage de la répartition batterie / réseau](conception/idef0/a6.svg)

## 5. Robustesse et reprise

### 5.1 Broker en panne et objet hors ligne

Ce sont deux pannes différentes, détectées et affichées différemment.

| | Objet hors ligne | Broker en panne |
|---|---|---|
| Ce qui tombe | L'ESP32 ou sa connexion | Mosquitto, donc le client MQTT de l'API |
| Détection | Last Will `offline` publié par le broker, ou 60 s sans message | Client MQTT de l'API déconnecté ; `GET /v1/health` renvoie `broker: down` |
| Alerte | Alerte critique "objet hors ligne" et notification | Aucune : le silence des objets ne prouve rien. La détection de silence est suspendue, puis repart de zéro au retour du broker |
| Dans l'app | Statut "Hors ligne", pilotage désactivé | Bandeau "Broker MQTT indisponible" |

Le Last Will se lit dans les deux journaux. Le 17 décembre, le broker enregistre la déconnexion de `device-site01` à 11:14:21 ; l'API journalise "Statut de l'objet modifié" de `online` à `offline` à 11:14:21,737, puis "Alerte ouverte". Même enchaînement le 15 décembre à 13:18:52. Les autres passages hors ligne de la session du 15 décembre viennent de la règle de silence ("Objet silencieux : passé hors ligne"), avec l'objet resté connecté mais muet : de 65 à 87 s après la dernière mesure, le délai partant du dernier message reçu et non de la dernière mesure.

### 5.2 Essais : coupure du broker en production

Essais du 17 décembre 2026 sur le VPS, avec l'ESP32 de Wokwi en ligne et l'application ouverte sur le téléphone de test. Deux façons d'arrêter le broker ont été comparées.

| | Plantage simulé (`docker kill`) | Arrêt propre (`docker stop`) |
|---|---|---|
| Côté API | "Broker MQTT injoignable", détection de silence suspendue, reconnexion toutes les 5 s | Identique, mais 8 ms plus tôt, l'API reçoit le Last Will de l'objet |
| `GET /v1/health` | `{"status":"degraded","database":"up","broker":"down"}` | Identique |
| Application | Bandeau "Broker MQTT indisponible", objet dans son dernier état connu | Bandeau, mais objet affiché hors ligne |
| Alerte "objet hors ligne" | **Aucune pendant 78 s de panne**, au-delà des 60 s de la règle de silence | **Ouverte à tort**, avec notification : en s'arrêtant, Mosquitto publie le Last Will des clients encore connectés |
| Redémarrage | L'API se reconnecte en 3 s ; le broker rejoue le dernier statut retained qu'il avait sauvegardé, ici un `offline` périmé : alerte ouverte à tort, fermée quand l'objet republie `online` | L'API se reconnecte en 2 s ; le statut `online` retained rejoué ferme l'alerte, 9 s avant la reconnexion réelle de l'objet |

| ![Plantage du broker, 75 s après](preuves/broker-plantage-75s.png) | ![Arrêt propre du broker, 8 s après](preuves/broker-arret-propre.png) |
|:---:|:---:|
| Plantage, 75 s après : objet en ligne, 1 alerte (batterie pleine) | Arrêt propre, 8 s après : objet hors ligne, 2 alertes |

Le comportement prévu pour une panne du broker est donc vérifié pendant la panne, par l'essai de plantage et par le test "broker déconnecté : aucun objet hors ligne ni alerte, même après plus de 60 s de silence". Les essais ont toutefois révélé deux cas limites : le Last Will publié par un broker qui s'arrête proprement, et le statut retained périmé rejoué au redémarrage. Une correction côté API est en place, vérifiée par des tests ; elle n'a pas encore fait l'objet d'un nouvel essai en production. Elle repose sur deux règles :

- un statut reçu avec le drapeau MQTT `retain`, c'est-à-dire rejoué par le broker à l'abonnement, ne change ni le statut de l'objet ni les alertes : seuls les messages frais de l'objet (statut publié en direct, mesures, état appliqué) et la règle de silence, qui reprend 60 s après la reconnexion, décident ;
- un Last Will `offline` frais n'est appliqué qu'après un délai de grâce de 2 s ; il est abandonné si l'API perd sa connexion au broker pendant ce délai, ou si l'objet publie un message pendant ce délai.

Le délai de détection d'un Last Will passe ainsi de moins d'une seconde à environ 2 s, contre une fausse alerte avec notification à chaque arrêt du broker.

### 5.3 Pannes prévues et leurs vérifications

| Panne | Comportement | Vérification |
|---|---|---|
| L'objet se déconnecte | Hors ligne, alerte critique, pilotage désactivé ; fermeture de l'alerte au retour | `devices.test.ts` : "le Last Will d'un objet en ligne ouvre l'alerte", "le statut online d'un objet hors ligne résout l'alerte" ; journaux du 15 et du 17 décembre : moins d'une seconde |
| L'objet se tait sans se déconnecter | Même comportement après 60 s de silence | `devices.test.ts` : "le planificateur passe hors ligne un objet silencieux depuis plus de 60 s" ; essais : 65 à 87 s |
| Consigne vers un objet hors ligne | Refus 409 sans publication ; bouton désactivé dans l'app | `setpoints.test.ts` (409 DEVICE_OFFLINE) ; `control.test.tsx` : "objet hors ligne ou jamais vu : pilotage désactivé avec son message" |
| Consigne sans réponse | "Sans réponse" au bout de 30 s, alerte ; une réponse tardive reprend son statut | `setpoints.test.ts` : "passe en no_response une consigne sent depuis 30 s, pas avant", "no_response → réponse tardive : prend le statut de la réponse et résout l'alerte" |
| L'objet redémarre | Il retrouve la dernière consigne, gardée par le broker | `setpoints.test.ts` : publication retained ; `run-device.test.ts` : réabonnement aux consignes à la connexion |
| Message MQTT invalide | Ignoré et journalisé, côté API comme côté objet | `mqtt.test.ts` : "ignore et journalise un message invalide (JSON illisible, format invalide, topic inconnu) sans lever d'erreur" ; `run-device.test.ts` |
| Base indisponible pendant un traitement | Erreur journalisée, le client MQTT continue | `mqtt.test.ts` : "journalise l'erreur d'un service sans la propager" |
| Broker en panne | Aucune fausse alerte pendant la panne, bandeau dédié ; arrêt propre et redémarrage : correction en place, vérifiée par des tests (5.2) | `devices.test.ts`, `broker-banner.test.tsx` ; essais en production |
| Broker injoignable pendant un enrôlement | Décision enregistrée, réponse 503, message dans l'app | `enrollment.test.ts`, `devices.test.tsx` |
| Téléphone sans réseau | Copie locale avec sa date, pilotage désactivé | `supervision.test.tsx` : "affiche 'Hors ligne' et la date des données, seulement sans réseau" |
| Horloge de l'objet décalée | Horodatage remplacé par l'heure de réception | `measurements.test.ts` : "remplace un horodatage trop décalé par l'heure de réception" |

### 5.4 File de messages, énergie et mise à jour à distance

- **File de messages :** l'objet ne garde aucune mesure en réserve. Une mesure qui ne peut pas être publiée est perdue, la suivante arrivant 5 s plus tard. Seule la dernière consigne est conservée, par le broker. Pour un historique sans trou, une file locale renvoyée à la reconnexion serait nécessaire.
- **Énergie de l'objet :** non mesurée, Wokwi ne simulant ni la consommation ni la mise en veille.
- **Mise à jour à distance (OTA) :** non réalisée, Wokwi ne la simulant pas. La voie retenue pour un objet réel est décrite en partie 2, section 5.

## 6. Données, stockage et observation

### 6.1 Pipeline des données

```mermaid
flowchart LR
  C["Capteurs<br/>(ESP32, simulateur)"] -- "MQTT, 5 s et 10 s" --> B["Broker"]
  B --> V["API : validation<br/>par schéma"]
  V --> H[("Hypertables<br/>TimescaleDB")]
  V --> R["Règles d'alerte"]
  R --> AL[("Alertes")]
  R --> N["Notifications push"]
  H --> Q["Agrégation<br/>à la demande"]
  Q -- "REST" --> APP["App<br/>(copie SQLite)"]
  V -. "signal SSE" .-> APP
```

Les mesures du site arrivent toutes les 5 s, celles des panneaux toutes les 10 s, soit environ 190 000 mesures par jour. Elles sont stockées dans deux hypertables (`site_measurements`, `panel_measurements`), découpées par jour et purgées après 30 jours. Les courbes sont agrégées à la demande : moyenne par minute sur une heure, par quart d'heure sur 24 heures, par heure sur 7 jours.

### 6.2 Choix du stockage

| Critère | PostgreSQL + TimescaleDB | InfluxDB | PostgreSQL seul |
|---|---|---|---|
| Données relationnelles (utilisateurs, consignes, alertes) | Oui | Non : une seconde base serait nécessaire | Oui |
| Séries temporelles | Découpage par intervalle, agrégation (`time_bucket`), rétention automatique | Oui | À écrire à la main |
| Langage | SQL | Flux ou InfluxQL | SQL |
| Nombre de bases à exploiter | Une | Deux | Une |

TimescaleDB a été retenu : une seule base, en SQL, avec les fonctions de séries temporelles nécessaires. **Résultat :** au 17 décembre, la base contient 213 440 mesures de panneaux pour 30 MB et 2 559 mesures du site pour 960 kB, soit environ 150 octets par mesure de panneau. En fonctionnement continu (172 800 mesures de panneaux et 17 280 mesures du site par jour), cela représente environ 30 MB par jour, et moins de 1 GB avec la rétention de 30 jours. Les lectures de l'API restent sous 71 ms au 95e centile.

Sur le téléphone, SQLite garde la copie des dernières réponses et la liste des alertes déjà lues.

### 6.3 Observation

| Source | Ce qu'on y lit |
|---|---|
| Journal du broker (`docker logs`) | Connexions de `device-site01` avec son certificat et la suite TLS négociée, déconnexions (fermeture par le client ou délai de maintien dépassé), refus de certificat ("peer did not return a certificate"), messages retained restaurés au redémarrage |
| Journal de l'API (journald, JSON) | Changements de statut des objets, alertes ouvertes, état du broker, temps de réponse de chaque route ; ni e-mail ni nom, mais l'adresse IP de chaque client |
| Indicateurs (`pnpm perf:report`) | Latence des consignes, régularité des mesures, délai de détection hors ligne, volume stocké, temps de réponse ; requêtes en lecture seule, sans table ajoutée |
| `GET /v1/health` | État de la base et du broker |

Le journal de l'API montre aussi des robots à la recherche de fichiers sensibles (`/.env`, `/.git/HEAD`) : tous reçoivent une 404 en moins de 2 ms.

### 6.4 Intégration continue et distribution

| | Fait | Reste à faire |
|---|---|---|
| Intégration continue | GitHub Actions sur chaque pull request : lint, formatage, types et tests de tous les paquets ; contrôle que seule la branche d'intégration fusionne vers la branche livrable ; Dependabot | |
| Secrets | gitleaks sur tout l'historique : aucune fuite | Analyse automatique à chaque pull request |
| Serveur | Déployé sur le VPS : services systemd (API, simulateur, Caddy), conteneurs pour la base et le broker | Déploiement automatique à la fusion |
| Application | APK compilée en local, installée sur le téléphone de test | APK signée par une clé du projet, diffusion par une boutique ou un canal interne |
| Firmware | Compilé par PlatformIO, exécuté dans Wokwi | Mise à jour à distance signée |

## 7. Limites et perspectives

### 7.1 Limites

- **Wokwi émule l'ESP32 à environ la moitié du temps réel.** La poignée de main TLS y dure de 34 s à plus de 60 s avec la chaîne ECDSA P-384 servie par Caddy, contre 16 à 40 ms pour la connexion réseau elle-même ; la vérification de la chaîne RSA du broker ne prend que 0,6 s. Cela a imposé de vérifier le certificat de l'objet sur événement plutôt que périodiquement, et de servir l'API avec un certificat RSA, dont le gain dans Wokwi reste à confirmer.
- **L'ESP32 ne publie qu'en QoS 0** : une consigne appliquée peut apparaître "sans réponse".
- **La latence d'une consigne jusqu'à l'ESP32 varie de 1,5 à 9,5 s** dans Wokwi, contre 0,01 s avec le simulateur.
- **Arrêt propre et redémarrage du broker** : les fausses alertes "objet hors ligne" constatées le 17 décembre sont corrigées côté API et vérifiées par des tests, mais pas encore par un nouvel essai en production (section 5.2). Le Last Will n'est plus appliqué qu'après un délai de grâce de 2 s.
- **Aucune file de messages sur l'objet**, ni mesure d'énergie, ni mise à jour à distance.
- **Les notifications push** demandent une APK compilée et un projet Firebase.

### 7.2 Avec un ESP32 réel

| Sujet | Ce qui changerait |
|---|---|
| Poignée de main TLS | Bien plus courte ; la mémoire d'une session TLS (environ 40 ko) reste à budgéter |
| Clé privée | Avec le chiffrement de la flash, elle serait conservée et l'objet ne se réenrôlerait plus à chaque démarrage |
| Mise à jour et intégrité | OTA signée avec retour arrière, démarrage sécurisé |
| Alimentation | Mise en veille, reprise après coupure, reconnexion Wi-Fi à éprouver |
| Capteurs | Étalonnage et filtrage du bruit, absents de la simulation |
| Ce qui ne change pas | Le contrat des messages, l'enrôlement, le TLS mutuel, les droits par objet, l'algorithme de pilotage et la double validation des consignes |

### 7.3 Améliorations

1. **Publier en QoS 1 depuis l'objet**, avec un autre client MQTT dans le firmware. C'est la limite la plus visible pour l'exploitant : un résultat de consigne perdu ressemble à une panne.
2. **Ajouter une file locale de mesures** sur l'objet, renvoyée à la reconnexion, pour un historique sans trou après une coupure.
3. **Confirmer en production la présence de l'objet autour d'un redémarrage du broker** : la correction (statut retained rejoué ignoré, Last Will frais appliqué après un délai de grâce de 2 s et abandonné si le broker est perdu entre-temps) est en place et vérifiée par des tests ; un nouvel essai d'arrêt et de redémarrage du broker sur le VPS reste à faire.
4. **Mettre à jour le firmware à distance**, par une OTA signée : sans elle, corriger une faille sur un parc réel demande d'intervenir sur chaque objet.

---

# Partie 2 — Dossier sécurité

Cette partie présente la sécurité de la chaîne objet → broker → API → application : les identités, les menaces, les mesures en place et leurs preuves, la comparaison entre le poste de développement (le "laboratoire") et le VPS (la "production"), puis la conformité au RGPD et à la norme ETSI EN 303 645.

## 1. Identités et authentification

| Identité | Qui | S'authentifie par | Droits |
|---|---|---|---|
| Exploitant | Utilisateur de l'app | E-mail et mot de passe (argon2id), puis JWT de 8 h | Consultation, consignes, gestion des panneaux et des objets |
| Lecteur | Utilisateur de l'app | E-mail et mot de passe (argon2id), puis JWT de 8 h | Consultation seule |
| Objet du site | ESP32 | Certificat client propre à l'objet (TLS mutuel), obtenu par enrôlement | Publier ses mesures et son état, lire ses consignes, rien d'autre |
| API | Service sur le serveur | Compte et mot de passe sur l'écoute interne du broker | Lecture et écriture sur l'ensemble des topics du projet (`solar/#`) : mesures, consignes, statuts |
| Simulateur | Service sur le serveur | Compte et mot de passe sur l'écoute interne du broker | Publier les mesures des panneaux ; lire les mesures du site (pour suivre l'ensoleillement) ; aucun droit sur les consignes ni sur le statut de l'objet |

L'application et l'objet ne s'authentifient pas de la même façon. Un utilisateur prouve qu'il connaît un mot de passe et reçoit un jeton à durée limitée. L'objet n'a aucun mot de passe : il prouve qu'il détient une clé privée, générée sur l'objet et jamais transmise.

**Enrôlement de l'objet.** Au démarrage, l'ESP32 génère sa clé en mémoire et envoie à l'API une demande de certificat, sans clé privée. L'exploitant compare dans l'application l'empreinte affichée avec celle du moniteur série de l'objet, puis accepte. L'API signe le certificat avec l'autorité des objets, impose son nom commun et inscrit l'objet dans les droits du broker. Une révocation l'inscrit dans la liste de révocation et lui retire immédiatement ses droits.

**Durée du certificat.** L'exploitant fixe la durée du certificat à l'acceptation : 8 h par défaut, une semaine au plus. Cette durée courte découle de la conservation de la clé en mémoire vive, sans élément sécurisé : elle borne l'usage d'une clé divulguée et garantit qu'aucun accès ne survit à une révocation oubliée. Dans la simulation, l'objet se réenrôle d'ailleurs à chaque démarrage. Sur un objet réel dont la flash est chiffrée, la clé serait conservée et l'objet renouvellerait lui-même son certificat avant l'expiration, selon une durée fixe ; le choix manuel ne sert qu'aux besoins de la démonstration.

## 2. Actifs et menaces

| Actif | Pourquoi il compte |
|---|---|
| Pilotage de la batterie | Une consigne malveillante pourrait vider la batterie ou la saturer |
| Identité de l'objet | Qui la détient publie au nom du site et reçoit ses consignes |
| Clé de l'autorité des objets | Elle permet de fabriquer un certificat accepté par le broker : c'est le secret le plus sensible |
| Comptes de l'app | Le rôle exploitant donne le pilotage |
| Mesures et alertes | Fiabilité de la supervision ; aucune donnée personnelle |

| Maillon | Usurpation | Altération | Divulgation | Déni de service | Élévation de privilège |
|---|---|---|---|---|---|
| Objet → broker (Internet) | Certificat signé par l'autorité exigé | TLS | TLS | Droits limités par l'ACL ; pas de limite de débit | ACL par objet |
| Enrôlement | Empreinte comparée par l'exploitant | L'objet vérifie le certificat reçu | Données publiques seulement | Limite de débit, expiration à 30 min, une demande en attente par objet | Nom commun imposé par le serveur |
| App → API | argon2id, 5 tentatives par minute ; JWT de 8 h en stockage chiffré | Validation par schéma | HTTPS | Limite de débit sur la connexion et l'enrôlement | Rôle vérifié par l'API |
| API ↔ broker, base | Écoute locale seulement, comptes distincts | Requêtes paramétrées | Ports liés à la machine | Rétention de 30 jours | Comptes limités par l'ACL |

Chaque consigne et chaque décision d'enrôlement est enregistrée avec son auteur et son heure, ce qui couvre la répudiation.

## 3. Mesures en place et preuves

| Couche | Mesure | Preuve |
|---|---|---|
| Objet | Clé générée sur l'objet, jamais transmise ; certificat reçu vérifié | 17 tests d'enrôlement, dont "aucune requête ni réponse ne contient de clé privée" |
| Broker | TLS mutuel sur l'écoute exposée ; refus sans certificat, certificat expiré, d'une autre autorité ou révoqué ; droits par objet | 7 vérifications sur 7 (ci-dessous) |
| Broker | Aucun accès anonyme sur l'écoute interne | Publication anonyme refusée ("not authorised") |
| Serveur | Clé de l'autorité hors du dépôt et hors du conteneur du broker, lisible par l'API seule | Dossier de l'autorité non monté dans le conteneur du broker (`docker-compose.yml`) ; test "aucune requête ni réponse ne contient de clé privée, ni les logs la clé de l'autorité" |
| API | JWT de 8 h ; refus d'un jeton absent, invalide, expiré ou d'un compte supprimé | Tests d'authentification ; jetons forgés refusés en production |
| API | Mots de passe en argon2id ; même erreur pour un e-mail inconnu et un mauvais mot de passe | Tests du service d'authentification |
| API | 5 tentatives de connexion par minute et par adresse | Test "429 TOO_MANY_ATTEMPTS" |
| API | Rôle exploitant vérifié côté serveur | Tests 403 sur les consignes, les panneaux et les objets |
| API | Toute entrée validée par schéma | Chacun des 72 schémas a un exemple accepté et un refusé (`all-schemas.test.ts`) |
| App | JWT dans `expo-secure-store` (Keystore Android), jamais dans SQLite | Test "n'écrit jamais le jeton dans SQLite" |
| Tout | Aucune donnée personnelle dans les notifications ; ni e-mail ni nom dans les journaux | Tests dédiés du module de notifications |
| Dépôt | Aucun secret dans le dépôt ni dans l'historique | gitleaks 8.30.1 sur tout l'historique, toutes branches (17 décembre, 110 commits) : "no leaks found" |

Sortie de la vérification du broker :

```
OK     Connexion sans certificat client refusée
OK     Connexion avec un certificat expiré refusée
OK     Connexion avec un certificat d'une autre autorité refusée
OK     Certificat valide device-site01 : connexion et publication sur son topic
OK     Certificat valide : aucune publication hors de ses droits (setpoint, autre site)
OK     Connexion déjà ouverte : publication acceptée avant le retrait de l'ACL, refusée après
OK     Certificat révoqué : reconnexion refusée
```

## 4. Laboratoire et production

| Sujet | Laboratoire (poste de développement) | Production (VPS) |
|---|---|---|
| Ports exposés | 1883, 8883, 3000 (API), 5432 (base) sur la machine | Pare-feu nftables : 22 (SSH par clé), 443 (API derrière Caddy), 8081 (broker en TLS mutuel) ; tout le reste est refusé |
| Chiffrement | MQTT en TLS sur 8883 ; API en HTTP | MQTT en TLS mutuel ; API et enrôlement en HTTPS (Let's Encrypt) |
| Objets | Certificat par objet, ACL, révocation | Identique |
| Utilisateurs | JWT, argon2id, limite de tentatives | Identique ; mots de passe choisis au déploiement |
| Secrets | Fichiers `.env` ignorés par Git | Fichiers générés sur place en mode 0600, propriété d'un utilisateur de service dédié, jamais affichés |
| Journaux | Console lisible | JSON dans journald, sans donnée personnelle |

**Transit démontré par capture `tcpdump` sur le VPS (16 décembre 2026) :**

- **Port 1883** (interne, équivalent du laboratoire) : les messages sont lisibles en clair, par exemple `panels/P01/measurements{"v":1,"timestamp":"2026-12-16T12:59:50.244Z","production":10.7…`. Ce port n'est joignable que depuis la machine elle-même.
- **Port 8081** (exposé aux objets) : sur 20 paquets capturés pendant une tentative de publication, seuls la poignée de main TLS 1.3 et des enregistrements chiffrés circulent. La charge utile envoyée n'apparaît dans aucun paquet, et le certificat présenté est lui-même chiffré.

Le laboratoire prouve le fonctionnement des mécanismes ; seule la production prouve la tenue du pare-feu et le chiffrement du trafic réellement exposé.

## 5. Données au repos et mise à jour du firmware

| Donnée | Où | Protection |
|---|---|---|
| JWT et profil | Téléphone, `expo-secure-store` | Chiffrés par le Keystore Android |
| Copie des réponses, alertes lues | Téléphone, SQLite | Non chiffrée, sans donnée personnelle ; effacée à la déconnexion ; exclue des sauvegardes Android |
| Clé privée de l'objet | ESP32, mémoire vive | Jamais écrite en flash ; nouvelle clé à chaque démarrage |
| Clé de l'autorité des objets | Serveur | Hors du dépôt et du broker, lisible par l'API seule |
| Mots de passe | Base | argon2id |
| Secrets du serveur | Variables d'environnement | Jamais versionnés |

**Mise à jour du firmware.** Il n'existe aujourd'hui aucune voie de mise à jour à distance, donc aucune ne peut être détournée : dans Wokwi, le firmware est mis à jour par recompilation. Sur un ESP32 réel, la voie retenue serait celle d'ESP-IDF : démarrage sécurisé (seule une image signée par la clé du projet démarre), chiffrement de la flash, et OTA signée sur deux partitions avec retour arrière automatique. La version du firmware est déjà publiée avec le statut de l'objet, ce qui permettrait de suivre le parc.

## 6. Tests d'intrusion

### 6.1 Essais actifs contre la production (16 décembre 2026)

| Attaque | Résultat | Menace |
|---|---|---|
| Balayage des ports courants (21, 22, 25, 80, 443, 1883, 3000, 5432, 8080, 8081, 8883) | Ouverts : 22, 443 et 8081 seulement | Surface exposée |
| Lecture sans jeton | `401 UNAUTHENTICATED` | Usurpation |
| Jeton forgé sans signature (`alg: none`, rôle exploitant) | `401 UNAUTHENTICATED` | Élévation de privilège |
| Jeton HS256 au rôle exploitant, signature falsifiée | `401 UNAUTHENTICATED` | Falsification |
| Recherche de fichier de secrets (`/.env`) | `404 NOT_FOUND` | Divulgation |
| Injection SQL dans la connexion (`' OR 1=1 --`) | `422 INVALID_REQUEST`, rejet par le schéma avant toute requête | Falsification |
| Connexion MQTT sans certificat client sur 8081 | Refus pendant la poignée de main ("certificate required") | Usurpation d'un objet |
| Connexion MQTT interne sans compte | "not authorised" | Usurpation |

Ces essais couvrent les entrées réseau et l'authentification ; le contournement des rôles et la force brute sont couverts par les tests automatisés de l'API.

### 6.2 Analyse statique de l'APK (MobSF)

Analyse locale, l'APK n'ayant été envoyée à aucun service extérieur.

| | 27 novembre | 16 décembre |
|---|---|---|
| APK | Compilée par EAS | Compilée en local (démonstration) |
| Score | 46/100 | 42/100 |
| Traqueurs | 0 | 0 |

| Point relevé | Suite donnée |
|---|---|
| Sauvegarde Android des données de l'app | Corrigé (`allowBackup: false`), confirmé à la seconde analyse |
| Permissions inutiles ajoutées par des dépendances | Bloquées, absentes du manifeste analysé |
| Adresse HTTP de l'API dans le code | Corrigé : l'API est appelée en HTTPS |
| Signature de débogage (SHA-1) | Accepté pour la démonstration ; cause de la baisse du score. À signer par une clé du projet pour une diffusion |
| Installable sur Android 7.0 | Accepté ; à relever pour une diffusion |
| AES en mode CBC | Faux positif : code de test biométrique d'une bibliothèque, le jeton est chiffré en AES-GCM |
| "Secrets codés en dur" | Faux positifs : noms de symboles natifs ; la configuration Firebase est publique par nature |

## 7. RGPD et ETSI EN 303 645

### 7.1 RGPD

| Donnée personnelle | Finalité | Conservation |
|---|---|---|
| E-mail, nom | Connexion ; auteur affiché dans l'historique | Tant que le compte existe |
| Haché du mot de passe | Connexion | Tant que le compte existe |
| Jeton push | Envoyer les alertes au téléphone | Supprimé à la déconnexion ou dès qu'il est refusé |
| Auteur d'une consigne ou d'une décision | Traçabilité du pilotage (intérêt légitime : sûreté de l'installation) | Avec la consigne |

- **Minimisation :** rien d'autre n'est collecté. La position du téléphone sert à placer un panneau et n'est pas conservée en tant que telle. Les mesures du parc ne sont pas des données personnelles.
- **Aucune donnée personnelle dans les notifications**, ni e-mail ni nom dans les journaux, vérifié par des tests. Les journaux de l'API contiennent en revanche l'adresse IP de chaque requête, conservée par journald sur le serveur : c'est une donnée personnelle, utile à la sécurité (repérage des robots), qui demanderait une durée de conservation fixée ou un masquage.
- **Suppression d'un compte** par anonymisation, selon une procédure SQL exécutée par l'administrateur du serveur (aucune fonction de l'application ne le fait) : l'historique des consignes doit garder un auteur, et la base l'impose. Procédure, dans une transaction :

  ```sql
  BEGIN;
  DELETE FROM push_tokens WHERE user_id = :id;
  UPDATE users
     SET email = 'supprime-' || id || '@invalid', name = 'Compte supprimé',
         password_hash = 'compte-supprime', role = 'viewer'
   WHERE id = :id;
  COMMIT;
  ```

  Le compte ne peut plus se connecter (aucun mot de passe ne correspond à ce haché), son nom disparaît de l'application, et ses jetons d'accès en cours expirent dans les 8 h. Un compte qui n'a jamais rien décidé peut être supprimé directement.

### 7.2 ETSI EN 303 645

| Disposition | Réponse du projet |
|---|---|
| 5.1 Pas de mot de passe par défaut | L'objet n'a aucun mot de passe ; comptes choisis au déploiement ; l'outil d'installation du broker refuse le mot de passe d'exemple |
| 5.2 Gérer les signalements de vulnérabilités | Non traité : aucune politique de divulgation publiée, ce qui serait nécessaire pour un produit diffusé |
| 5.3 Maintenir le logiciel à jour | Dependabot sur le dépôt ; OTA signée prévue pour un objet réel |
| 5.4 Stocker les paramètres de sécurité de façon sûre | Clé de l'objet en mémoire vive, clé de l'autorité isolée, JWT en stockage chiffré, argon2id |
| 5.5 Communiquer de façon sûre | TLS mutuel objet ↔ broker, HTTPS app ↔ API et pour l'enrôlement |
| 5.6 Réduire la surface d'attaque | Trois ports ouverts ; écoute interne liée à la machine ; ACL qui refuse tout par défaut ; permissions Android inutiles retirées |
| 5.7 Garantir l'intégrité du logiciel | Démarrage sécurisé indisponible dans Wokwi, prévu pour un objet réel |
| 5.8 Protéger les données personnelles | Section 7.1 ; aucune donnée personnelle sur l'objet |
| 5.9 Résister aux pannes | Reconnexions automatiques, consigne retained, broker en panne signalé sans fausse alerte, app utilisable hors ligne, batterie protégée par l'objet même sans réseau |
| 5.10 Examiner la télémétrie | Alertes et indicateurs de fonctionnement |
| 5.11 Faciliter la suppression des données | Déconnexion qui efface la copie locale et le jeton push ; révocation de l'objet depuis l'app ; anonymisation du compte par l'administrateur |
| 5.12 Faciliter l'installation et la maintenance | Enrôlement guidé par l'empreinte, révocation en un geste |
| 5.13 Valider les entrées | Schémas pour toute requête et tout message ; message invalide ignoré et journalisé |

## 8. Limites connues

- Pas de limite de débit sur le broker : un objet accepté peut publier vite sur ses propres topics.
- Un objet révoqué encore connecté peut mettre jusqu'à une heure à s'en apercevoir ; il n'a déjà plus aucun droit et toute reconnexion est refusée.
- Clé de l'objet en mémoire vive, sans élément sécurisé : un firmware modifié pourrait la divulguer.
- Un JWT reste valable jusqu'à son expiration (8 h) après un changement de rôle : pas de liste de révocation des jetons.
- Copie locale SQLite non chiffrée, par choix : elle ne contient aucune donnée personnelle.
- APK de démonstration signée avec la clé de débogage.
- Adresses IP des clients conservées dans les journaux de l'API, sans durée fixée.

---

## Annexe — Preuves archivées

Le code, la conception et le journal du projet sont consultables dans le dépôt : [https://github.com/SamuelLnds/proj-app-mobile-co](https://github.com/SamuelLnds/proj-app-mobile-co). Les journaux et rapports cités dans ce dossier sont archivés, adresses IP masquées, dans le dossier [https://github.com/SamuelLnds/proj-app-mobile-co/tree/main/docs/preuves](https://github.com/SamuelLnds/proj-app-mobile-co/tree/main/docs/preuves).

- `indicateurs-2026-12-15.txt` : rapport `pnpm perf:report` de la session du 15 décembre (consignes, régularité des mesures, détections hors ligne, alertes, volume, temps de réponse).
- `last-will-2026-12-17.txt` : déconnexions de l'ESP32 vues par le broker et passages hors ligne journalisés par l'API.
- `broker-coupures-2026-12-17.txt` : journaux de l'API et du broker pendant les deux coupures du broker.
- `requetes-app-sse-2026-12-17.txt` : requêtes de l'application pendant 5 minutes, flux d'événements ouvert.
- `gitleaks-2026-12-17.txt` : recherche de secrets sur tout l'historique du dépôt.
- Captures `*.png` : écrans du téléphone de test pendant les essais du 17 décembre.
