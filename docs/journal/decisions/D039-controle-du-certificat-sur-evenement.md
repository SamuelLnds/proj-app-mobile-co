# D039 · Contrôle du certificat de l'objet : sur événement, avec un contrôle de secours toutes les heures

| | |
|---|---|
| **Date** | 2026-12-15 |
| **Statut** | Acceptée |
| **Décideurs** | Le binôme |
| **Liens** | Issue [#143](https://github.com/SamuelLnds/proj-app-mobile-co/issues/143) · [D027](D027-certificat-objet-et-enrolement.md) · [D035](D035-signature-des-certificats-par-l-api.md) · [UML, section 4.7](../../conception/02-uml.md) |

## Contexte

Une fois connecté, l'objet du site contrôlait son certificat auprès de l'API par HTTPS toutes les 30 s, pour apprendre qu'il avait été révoqué ou remplacé. Ce contrôle n'est pas une barrière de sécurité : à la révocation, l'API retire l'objet de l'ACL et ajoute son certificat à la liste de révocation, et le broker refuse alors les publications et les nouvelles connexions.

Capture réseau sur le VPS (15/12/2026), ESP32 émulé par Wokwi, Caddy avec une chaîne Let's Encrypt ECDSA P-384 :

| Étape | Durée |
|---|---|
| Connexion TCP | 16 à 40 ms |
| Traitement par l'API | 5 à 10 ms |
| Requête HTTP | environ 150 ms |
| Calcul cryptographique de l'ESP32 émulé, entre la réception de la chaîne et l'envoi de sa clé d'échange | 34 s à plus de 60 s |

Caddy coupe au-delà de 60 s (3 échecs sur 4). L'appel étant bloquant, la boucle ne publiait plus de mesures (une par minute au lieu d'une toutes les 5 s), ne lisait plus MQTT, et le broker coupait la session pour maintien dépassé.

## Options étudiées

| Critère | Connexion HTTPS persistante | Tâche FreeRTOS séparée | Certificat RSA sur Caddy | Contrôle par MQTT | Sur événement + secours à 1 h |
|---|---|---|---|---|---|
| Supprime le blocage | Non : la première poignée de main reste à faire, puis la session peut être coupée | Oui pour la boucle, mais le calcul reste lent et partage le processeur émulé | Peut-être (calcul RSA plus court que P-384 sur cette émulation), non mesuré | Oui | Oui |
| Complexité | Gestion de la reprise de session, délais d'inactivité de Caddy | Mémoire et synchronisation sur l'objet du site, code à tester sans PlatformIO | Chaîne imposée par Let's Encrypt et Caddy, changement d'infrastructure pour un défaut de l'émulation | Impossible : l'objet révoqué n'a plus aucun droit sur les topics | Une constante et de la documentation |
| Effet sur la sécurité | Aucun | Aucun | Aucun | Sans objet | Aucun (révocation appliquée par le broker) |

## Décision

Le contrôle du certificat se fait **sur événement** : après 3 refus de connexion du broker (`MQTT_FAILURES_BEFORE_CHECK`, déjà en place). Un **contrôle de secours** garde la période `CERTIFICATE_CHECK_PERIOD_MS`, portée de 30 s à 1 h (3 600 000 ms ; Wokwi tourne à environ la moitié du temps réel). L'expiration reste vérifiée localement, sans réseau.

## Justification

La révocation est entièrement appliquée par le broker ; l'objet n'a besoin du contrôle que pour relancer un enrôlement. Un objet révoqué reçoit des refus à chaque reconnexion, ce qui déclenche le contrôle : c'est l'événement pertinent. Le contrôle périodique ne sert plus que de filet pour un objet resté connecté. Les autres options ajoutent du code ou de l'infrastructure pour contourner une lenteur qui tient à l'émulation de Wokwi, sans gain de sécurité. Au démarrage, aucun contrôle n'est nécessaire : la clé n'est jamais conservée, l'objet s'enrôle et reçoit un certificat neuf.

## Conséquences

- Un objet révoqué **encore connecté** peut mettre jusqu'à la période de secours (1 h, environ 2 h réelles dans Wokwi) à s'en apercevoir. Il n'a déjà plus aucun droit (ACL) et toute reconnexion est refusée (liste de révocation), puis déclenche le contrôle.
- Le simulateur Node ne subit pas cette lenteur : son contrôle à 30 s (`run-enrolled-device.ts`) est conservé.
- Si le HTTPS de l'ESP32 reste trop lent lors d'un enrôlement ou d'un contrôle sur événement, les pistes écartées ici (certificat RSA, tâche séparée) restent disponibles.
- Documents mis à jour : UML (section 4.7), cartographie technique, README du firmware, dossier technique, `config.h`.
