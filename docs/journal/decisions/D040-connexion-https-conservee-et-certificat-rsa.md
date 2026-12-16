# D040 · Enrôlement : connexion HTTPS conservée entre les requêtes et certificat RSA sur Caddy

| | |
|---|---|
| **Date** | 2026-12-16 |
| **Statut** | Acceptée |
| **Décideurs** | Le binôme |
| **Liens** | Issue [#150](https://github.com/SamuelLnds/proj-app-mobile-co/issues/150) · [D027](D027-certificat-objet-et-enrolement.md) · [D028](D028-hebergement-vps.md) · [D039](D039-controle-du-certificat-sur-evenement.md) · [UML, section 4.7](../../conception/02-uml.md) |

## Contexte

[D039](D039-controle-du-certificat-sur-evenement.md) a retiré le contrôle périodique du certificat, qui bloquait la boucle de l'ESP32 émulé par Wokwi. Elle gardait en réserve deux pistes (certificat RSA, tâche séparée) au cas où le HTTPS resterait trop lent pendant l'enrôlement. C'est le cas : `callApi()` crée à chaque appel un `WiFiClientSecure` et un `HTTPClient` locaux, puis ferme la connexion, si bien que chaque requête refait une poignée de main TLS complète.

Capture réseau sur le VPS (15/12/2026), ESP32 émulé, Caddy avec une chaîne Let's Encrypt ECDSA P-384 :

| Étape de l'enrôlement | Durée |
|---|---|
| `POST /v1/enrollments` reçu par l'API | 34 s après l'ouverture de la connexion |
| Interrogation de suivi `GET /v1/enrollments/{empreinte}` | 47 s de poignée de main |
| Connexion MQTT en TLS mutuel | 12 s |
| Vérification du certificat **RSA** du broker (même capture) | 0,6 s |

Environ une minute sépare l'acceptation par l'exploitant de la mise en ligne de l'objet, et Caddy coupe les poignées de main qui dépassent 60 s. Dans l'app, les demandes restent longtemps affichées comme non résolues. La lenteur vient du calcul de la vérification ECDSA P-384 par l'émulation de Wokwi, pas du réseau (16 à 40 ms de connexion, 5 à 10 ms de traitement par l'API).

## Options étudiées

| Critère | Connexion HTTPS conservée | Certificat RSA 2048 sur Caddy | Reprise de session TLS | Tâche FreeRTOS séparée |
|---|---|---|---|---|
| Effet sur la durée | Une seule poignée de main par enrôlement au lieu d'une par requête | Calcul de la vérification attendu bien plus court (0,6 s mesurées pour la chaîne RSA du broker), à confirmer dans Wokwi pour l'API | Supprime la poignée de main complète des requêtes suivantes | Aucun : le calcul reste aussi long, seule la boucle principale est libérée |
| Complexité | Un client persistant, une nouvelle tentative si le serveur coupe, une libération à la fin | Une ligne dans le `Caddyfile` et une procédure de renouvellement du certificat | Pas d'API publique dans `WiFiClientSecure` pour réutiliser une session : il faudrait modifier la bibliothèque ou écrire le client TLS à la main | Mémoire, pile et synchronisation sur l'objet ; code non vérifiable sans PlatformIO |
| Risque | Délai d'inactivité de Caddy (5 minutes par défaut, pour un suivi toutes les 3 s) ; environ 40 ko de mémoire tant que la connexion reste ouverte | Aucun côté firmware : la chaîne (feuille RSA 2048, `YR1`, `Root YR`) se vérifie avec les racines déjà embarquées (ISRG Root X1 et X2) | Dépend de la prise en charge de la reprise par le serveur et de l'émulation | Partage du processeur émulé, déjà lent |
| Portée | L'enrôlement, la seule phase où l'objet enchaîne des requêtes HTTPS | Tous les appels HTTPS vers l'API, y compris la première poignée de main | Les appels suivants seulement | La boucle principale seulement |

## Décision

Combiner les deux premières options : Caddy sert un **certificat RSA 2048** (`key_type rsa2048`), et le firmware **conserve la connexion HTTPS** entre les requêtes de l'enrôlement. La connexion est libérée dès que le certificat de l'objet est reçu (`Phase::Ready`), et le contrôle de secours de D039 la referme après chaque appel. La reprise de session TLS et la tâche séparée sont écartées.

## Justification

Les deux corrections traitent deux parts distinctes de la lenteur : le certificat RSA réduit le coût de chaque poignée de main (la première et celles qu'il faut refaire après une coupure), la connexion conservée supprime les poignées de main répétées. Aucune ne change le comportement fonctionnel de l'enrôlement ni la sécurité : le certificat de l'API reste vérifié par une racine publique, et l'objet vérifie toujours le certificat reçu (nom et clé, D027). La reprise de session n'est pas accessible sans modifier la bibliothèque du framework, et la tâche séparée garde le calcul lent en plus de coûter de la mémoire.

La connexion est libérée à la fin de l'enrôlement parce que l'objet garde alors une session MQTT en TLS mutuel ouverte en permanence : une seconde session TLS inutilisée coûterait environ 40 ko de mémoire pour rien.

## Conséquences

- `infra/vps/Caddyfile` reçoit `key_type rsa2048` dans le bloc `tls`. **Changer `key_type` ne suffit pas** : Caddy garde le certificat déjà obtenu. Il faut mettre de côté le certificat existant dans `/var/lib/caddy/.local/share/caddy/certificates/` puis **redémarrer** Caddy (un rechargement ne suffit pas). Procédure dans `infra/README.md`. Un certificat obtenu par le défi TLS-ALPN est limité par les quotas de Let's Encrypt : ne pas répéter l'opération sans nécessité.
- `src/enrollment.cpp` : `WiFiClientSecure`, `WiFiClient` et `HTTPClient` au niveau du module, `setCACert` une seule fois, `setReuse(true)`. Une seule nouvelle tentative, sur une connexion neuve, quand la connexion conservée a été fermée par le serveur (décision isolée dans `shouldRetryOnFreshConnection`, `include/enrollment_text.h`, testée sur le poste). Pas de nouvelle tentative après un dépassement de délai, pour ne pas doubler une attente de plusieurs dizaines de secondes.
- Le mode HTTP (développement local, tunnel bore) utilise un `WiFiClient` conservé de la même façon.
- Le contrôle de secours du certificat (D039, toutes les heures) ouvre une connexion, la referme aussitôt et n'en garde aucune ouverte à côté de MQTT.
- À vérifier dans Wokwi par le binôme (critère de #150) : une seule poignée de main HTTPS pendant l'enrôlement et une mise en ligne en quelques secondes après l'acceptation. La compilation sous PlatformIO fait partie de cette vérification.
- Si la connexion conservée reste trop lente malgré le certificat RSA, la reprise de session et la tâche séparée restent des pistes, aux coûts décrits ci-dessus.
- Documents mis à jour : cartographie technique (section 5.5), UML (section 4.7), README du firmware, `infra/README.md`, D028 (suivi), dossier technique.

## Sources

- Caddy, option `key_type` de la directive `tls` : <https://caddyserver.com/docs/caddyfile/directives/tls>
- Caddy, délais des serveurs (inactivité de 5 minutes par défaut) : <https://caddyserver.com/docs/caddyfile/options#timeouts>
- `HTTPClient` d'arduino-esp32 (`setReuse`, `connected`, `end`) : `libraries/HTTPClient/src/HTTPClient.cpp` du framework utilisé par `platformio.ini`.
