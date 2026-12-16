# Scénario de démonstration

Déroulé de la démonstration live du projet (issue #56) : les **cinq gestes** du module ([étude de faisabilité, section 3](etude-faisabilite-parc-solaire.md#les-cinq-gestes)), la **communication bidirectionnelle** avec l'objet (consigne appliquée, puis refusée) et les bonus. Il se termine par les plans de secours.

Le scénario suppose la pile hébergée sur le VPS (#54) et l'APK installé sur le téléphone de test (#53). Tant que ce n'est pas le cas, la même démonstration tourne sur le PC (§ 6).

## 1. Préparation (avant l'oral)

| Élément | État attendu | Vérification |
|---|---|---|
| Pile serveur (API, base, broker) | En route sur le VPS | `GET /v1/health` répond `{ "status": "ok", "database": "up", "broker": "up" }` |
| Objet | ESP32 lancé dans Wokwi, enrôlé, certificat valable pendant l'oral (durée « 24 h » ou « 1 semaine » à l'acceptation) | Écran **Objets** : « Certificat actif » ; Supervision : objet « En ligne » |
| Simulateur des panneaux | En route, `FAULTY_PANELS=P07` (une alerte de production basse pendant la démo), `SIMULATE_DEVICE=false` (l'objet est l'ESP32) | Écran **Carte** : 20 panneaux, P07 en alerte |
| Téléphone | APK installé, connecté en **exploitant**, notifications autorisées, son activé | Écran Supervision à jour (ancienneté de quelques secondes) |
| Wokwi | Ensoleillement à **50 000 lux** et potentiomètre (pertes) à **14 %**, photorésistances du suiveur réglées (est plus éclairé que l'ouest). C'est le réglage de départ du projet une fois la PR #157 (#156) fusionnée ; avant, le fixer à la main dans le diagramme. Le potentiomètre représente des pertes de 0 à 80 %, pas la production ([D041](journal/decisions/D041-production-par-ensoleillement.md)) | Moniteur série : `Mesure : {…}` toutes les 5 s |
| Partage d'écran | Téléphone (recopie d'écran) et Wokwi côte à côte | |
| Plan de secours | APK de démonstration (source `mock`) installé sur un second téléphone ou prêt à l'être | § 5 |

Remettre l'objet dans un état connu juste avant : consigne **automatique** depuis l'app, puis redémarrer la simulation Wokwi (batterie à 50 %, suiveur à plat).

## 2. Déroulé

| # | Geste du module | Action | Ce qu'on montre |
|---|---|---|---|
| 1 | Lire une grandeur en temps réel | Dans Wokwi, monter le curseur d'ensoleillement (la production suit), puis tourner le potentiomètre (pertes : la production baisse) | Le moniteur série affiche les capteurs et le JSON publié sur `solar/SITE01/measurements` toutes les 5 s |
| 2 | L'afficher | App, écran **Supervision** | Production, ensoleillement, température, jauge de batterie et répartition batterie / réseau suivent Wokwi en quelques secondes (flux d'événements, bonus #60) ; courbe de production lisible au toucher |
| 3 | Communication descendante : consigne appliquée | Écran **Pilotage** : mode manuel, 70 % vers la batterie, « Appliquer », confirmer | Dans Wokwi : relais de charge fermé, barre de LED qui monte. Dans l'app : « En attente », puis « Consigne appliquée » avec 70 % vers la batterie. Historique des consignes avec l'auteur |
| 4 | Communication bidirectionnelle : consigne refusée | Laisser la batterie monter jusqu'à 95 % (temps accéléré), ou envoyer la consigne une fois la batterie pleine | L'objet refuse la charge : état « Refusée : batterie pleine », toute la production part vers le réseau, relais de charge ouvert. Le refus vient de l'objet, pas de l'app |
| 5 | Alerter au seuil | Montrer l'écran **Alertes**, puis couper l'objet (arrêter la simulation Wokwi : voir « geste objet coupé » plus bas) | Alerte « Batterie pleine » et production basse de P07. Objet coupé : statut « Hors ligne » après le Last Will, alerte critique et **notification push** sur le téléphone (app en arrière-plan) |
| 6 | Synchroniser vers un back-end | Relancer Wokwi ; écran **Supervision**, période « 24 h » ; écran **Pilotage**, historique | Les mesures et les consignes sont enregistrées dans la base (TimescaleDB) : courbes sur la période, historique paginé. Mode avion : l'app affiche les dernières données avec leur ancienneté et désactive le pilotage |
| 7 | Démo live (bonus) | Écran **Carte** : vue « 3D » (#58) ; écran **Pilotage** : « Position de sécurité » (#59) | Parc en 3D coloré par statut. La position de sécurité met le servomoteur à 90° dans Wokwi (panneaux à plat) ; l'app annonce « Position de sécurité confirmée par l'objet », et la vue 3D montre les panneaux à plat |

### Deux pannes à ne pas confondre

Ces deux gestes montrent que le projet distingue un **objet coupé** d'un **broker coupé** (#145).

| | Geste « objet coupé » | Geste « broker coupé » |
|---|---|---|
| Action | Arrêter la simulation Wokwi (bouton stop) | Sur le VPS, arrêter le conteneur `mqtt` (`docker compose stop mqtt` depuis `infra/`, en SSH) |
| Détection | Le broker publie le Last Will `offline` retenu, l'API passe l'objet `offline` en quelques secondes (sans attendre les 60 s) | Le client MQTT de l'API est déconnecté : `GET /v1/health` renvoie `"broker": "down"` ; le silence ne prouve rien, la détection de silence est suspendue |
| Dans l'app | Statut « Hors ligne », pilotage désactivé, alerte critique « Objet hors ligne » et notification push | Bandeau « Broker MQTT indisponible » en haut de chaque écran (au plus 5 s après la panne) ; **aucune** alerte « objet hors ligne », aucune notification |
| Reprise | Relancer Wokwi : le statut `online` remplace le Last Will, l'alerte se ferme | `docker compose start mqtt` : le bandeau disparaît, `broker: up` ; le délai de 60 s repart de zéro, l'objet reste en ligne s'il republie |

**Preuves à capturer** pendant la répétition. Le geste « broker coupé » a déjà été joué une fois sur le VPS le 16 décembre, avec Wokwi arrêté ([résultats et captures](dossier-technique.md#robustesse--disponibilité-du-broker-145)) ; il reste à le refaire avec Wokwi en marche :
- Objet coupé : capture de l'écran **Supervision** (« Hors ligne »), de l'alerte et de la notification ; délai entre l'arrêt de Wokwi et le statut (mesure de référence du 15 décembre : 3,9 s et 2,2 s, [dossier technique](dossier-technique.md)) ; extrait du journal de l'API (`journalctl -u solar-api`).
- Broker coupé : capture du bandeau ; réponse de `curl https://<domaine>/v1/health` avant, pendant (`broker: down`) et après l'arrêt ; capture de l'écran **Alertes** sans alerte `device_offline` ; délai d'apparition et de disparition du bandeau ; extrait du journal de l'API.

Gestes facultatifs, selon le temps et les questions :

- **Sécurité de l'objet** (#80 à #84) : écran **Objets**, comparer l'empreinte affichée par le moniteur série et révoquer le certificat ; l'objet perd aussitôt ses droits sur le broker.
- **Ajout d'un panneau sur le terrain** (#63) : écran **Carte**, « Ajouter un panneau », scanner le QR code `solar:panel:P21` ; le panneau apparaît sur la carte à la position du téléphone.

## 3. Ce que le jury doit retenir

- Les **mesures montent** de l'objet vers l'API par MQTT (TLS mutuel, certificat de l'objet), sont enregistrées, puis lues par l'app par l'API REST.
- Les **consignes descendent** de l'app vers l'API, puis vers l'objet par un message MQTT retained ; l'objet répond par son **état appliqué**, avec la raison d'un refus.
- Les **limites de sécurité** (batterie pleine, puissance de charge maximale, batterie faible) sont appliquées par l'objet, pas par l'app.
- Une **alerte** naît d'une règle évaluée par l'API sur les mesures, et part en push quand l'app n'est pas ouverte.

## 4. Points de vigilance

- Wokwi simule l'ESP32 plus lentement que le temps réel, et encore plus lentement si son panneau est caché : garder l'onglet Wokwi visible.
- Le tunnel `bore` gratuit ne sert qu'à la démonstration sur le PC (§ 6) ; sur le VPS, Wokwi joint directement le broker (8081) et l'API en HTTPS.
- La poignée de main TLS de l'ESP32 émulé est lente (34 s à plus de 60 s mesurées le 15 décembre, [D039](journal/decisions/D039-controle-du-certificat-sur-evenement.md), [D040](journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md)) : lancer Wokwi et accepter l'enrôlement bien avant l'oral, ne pas le redémarrer en direct.
- Après l'arrêt du conteneur `mqtt`, ne pas redémarrer Wokwi : l'objet se reconnecte tout seul au retour du broker.
- Une consigne ne part que si l'objet est en ligne (sinon `409`, bouton désactivé) : vérifier le statut avant l'étape 3.
- Le certificat de l'objet expire : l'accepter pour une durée qui couvre l'oral.

## 5. Plans de secours

| Panne | Repli | Ce qui reste démontrable |
|---|---|---|
| Réseau de la salle (téléphone sans Internet) | Montrer d'abord l'app en **mode avion** (geste 6), puis passer au téléphone de secours ou au partage de connexion | Affichage hors ligne, ancienneté des données, pilotage désactivé |
| Wokwi ou le tunnel indisponible | Relancer le simulateur en **mode objet du site** (`SIMULATE_DEVICE=true`) : il s'enrôle, se connecte en TLS mutuel et applique les consignes et les commandes d'orientation avec les mêmes algorithmes que le firmware (testés l'un contre l'autre) | Toute la boucle sauf les composants Wokwi (relais, LED, servomoteur) |
| VPS ou API indisponible | APK de démonstration (source `mock`) : à l'écran de connexion, choisir le scénario « Fonctionnement normal », « Batterie pleine » (refus de la consigne), « Objet du site hors ligne » ou « Téléphone hors ligne » | Tous les écrans, la consigne appliquée puis refusée, les alertes ; pas d'objet réel |
| Notification push qui n'arrive pas | Montrer l'alerte dans l'écran **Alertes** et le bandeau d'alerte de l'app ouverte (#108) | L'alerte au seuil |

## 6. Sans VPS (démonstration sur le PC)

Même déroulé, avec la pile sur le PC (§ 2 du [README](../README.md)) : `pnpm dev`, le tunnel `bore` pour Wokwi, et l'app en build de développement sur le même réseau que le PC. Le simulateur des panneaux est lancé par `pnpm dev`.

## 7. Répétition

À compléter lors de la répétition en conditions réelles (critère de #56) : un tableau par session, une ligne par incident.

| Date | Durée | Conditions (réseau, VPS, téléphone) | Incidents | Correctifs |
|---|---|---|---|---|
| À compléter | À compléter | Réseau de la salle, VPS, téléphone de test | | |

| Geste | Réussi du premier coup (oui / non) | Incident | Correctif |
|---|---|---|---|
| 1 à 2 : lire et afficher | | | |
| 3 : consigne appliquée | | | |
| 4 : consigne refusée | | | |
| 5 : objet coupé (Last Will, push) | | | |
| 5 bis : broker coupé (bandeau, `broker: down`) | | | |
| 6 : synchronisation, mode avion | | | |
| 7 : bonus (3D, position de sécurité) | | | |
| Plans de secours testés (§ 5) | | | |
