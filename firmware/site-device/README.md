# Firmware de l'objet du site (ESP32)

Firmware PlatformIO (framework Arduino) de l'unique ESP32 du projet, simulé dans l'extension **Wokwi pour VS Code** ([D007](../../docs/journal/decisions/D007-objet-wokwi.md)). Il lit les capteurs, publie un `SiteMeasurement` toutes les 5 s sur le broker Mosquitto en TLS et annonce son statut (`online`, Last Will `offline`).

Fait dans ce dossier (issues #19, #20, #21) : montage, WiFi, heure NTP, MQTT TLS, mesures. Issues #38, #39 et #40 : batterie simulée, relais et barre de LED, algorithme de pilotage de la [section 7 de l'UML](../../docs/conception/02-uml.md), réception des consignes et publication de l'état appliqué. Ces trois issues sont vérifiées sur le poste par des tests ; leurs critères qui demandent Wokwi se contrôlent avec le scénario de la dernière section.

## Montage et broches

Disposition du montage dans Wokwi, avec le rôle de chaque composant (cliquer sur l'image pour l'ouvrir en grand) :

[![Montage Wokwi de l'objet du site](../../docs/conception/montage-wokwi.png)](../../docs/conception/montage-wokwi.png)

| Composant (Wokwi) | Broche du composant | Broche ESP32 | Rôle |
|---|---|---|---|
| Photorésistance (`wokwi-photoresistor-sensor`) | `AO` | GPIO 34 (ADC1) | Ensoleillement |
| | `VCC` / `GND` | 3V3 / GND | |
| Potentiomètre (`wokwi-potentiometer`) | `SIG` | GPIO 35 (ADC1) | Pertes du site, 0 à 80 % (0 = aucune perte) |
| | `VCC` / `GND` | 3V3 / GND | |
| DS18B20 (`wokwi-ds18b20`) | `DQ` | GPIO 4 | Température des panneaux |
| | `VCC` / `GND` | 3V3 / GND | |
| Résistance 4,7 kΩ (`wokwi-resistor`) | entre `DQ` et 3V3 | | Rappel (pull-up) du bus 1-Wire |
| Relais 1 (`wokwi-relay-module`) | `IN` | GPIO 26 | Charge de la batterie |
| Relais 2 (`wokwi-relay-module`) | `IN` | GPIO 27 | Injection sur le réseau |
| | `VCC` / `GND` (les deux relais) | 5V / GND | |
| Barre de LED (`wokwi-led-bar-graph`) | `A1` à `A10` | GPIO 16, 17, 18, 19, 21, 22, 23, 25, 32, 33 | Niveau de batterie (une LED par 10 %) |
| | `C1` à `C10` | GND | Sur un vrai montage, ajouter une résistance par LED |
| Bouton (`wokwi-pushbutton`) | `1.l` | GPIO 13 (rappel interne) | Panne simulée |
| | `2.l` | GND | |
| Servomoteur (`wokwi-servo`) | `PWM` | GPIO 14 | Suiveur des panneaux (bonus #59) : 90° = panneaux à plat |
| | `V+` / `GND` | 5V / GND | |
| Photorésistance est (`ldrEast`) | `AO` | GPIO 36 (VP, ADC1) | Éclairement côté est du suiveur |
| Photorésistance ouest (`ldrWest`) | `AO` | GPIO 39 (VN, ADC1) | Éclairement côté ouest du suiveur |
| | `VCC` / `GND` (les deux) | 3V3 / GND | |

Les entrées analogiques sont sur l'ADC1 : l'ADC2 est inutilisable quand le WiFi est actif. Les broches sont déclarées dans `include/pins.h` et câblées dans `diagram.json`.

## Fonctionnement

- **Ensoleillement** : la tension de `AO` baisse quand l'éclairement monte (LDR et résistance de 10 kΩ en série). Le firmware remonte à la résistance du LDR, puis aux lux avec la loi du module Wokwi (`rl10` 50 kΩ, `gamma` 0,7), puis aux W/m² (100 lux par W/m², donc environ 1 000 W/m² à 100 000 lux, le maximum du curseur Wokwi). Au démarrage, le curseur est à 50 000 lux, soit 500 W/m² (#156) : une journée correcte, à monter vers 100 000 lux pour du plein soleil.
- **Pertes** : position du potentiomètre, de 0 % (aucune perte) à `DEMO_SITE_MAX_LOSS_PCT` (80 %, potentiomètre au maximum) : encrassement, ombrage, échauffement des câbles et de l'onduleur. Au démarrage, il est à 14 % de pertes (`value` 179 sur 1023 dans `diagram.json`, #156), valeur courante des calculateurs de production, soit environ 1 720 W avec la lumière de départ.
- **Production** : l'ensoleillement la fixe, les pertes la réduisent ([D041](../../docs/journal/decisions/D041-production-par-ensoleillement.md)) : `DEMO_SITE_PEAK_POWER_W` × ensoleillement / 1 000 × (1 − pertes), bornée de 0 à 4 000 W, divisée par 5 quand la panne simulée est active (`productionFrom`, `include/readings.h`). Le curseur de lumière suffit donc pour aller de 0 à 4 000 W ; le potentiomètre sert à montrer une baisse de rendement. Les 20 panneaux simulés suivent la production du site (somme à ± 5 % près). Lue chaque seconde.
- **Pilotage (#38, #39)** : chaque seconde (`CONTROL_TICK_PERIOD_MS`), `Pilot` (`include/pilot.h`) met à jour la batterie par `nextBatteryLevel` (capacité 10 000 Wh, temps accéléré ×60, départ à 50 %), calcule les flux par `applyControl` (`include/control.h`, équivalent de `tools/simulator/src/device/control.ts`) et pilote les sorties : relais 1 (charge) fermé si la puissance de la batterie est positive, relais 2 (injection) fermé si la puissance réseau est positive, barre de LED = niveau (une LED par tranche de 10 %). Sans consigne, l'objet est en mode `automatic`. La mesure publiée toutes les 5 s reprend les valeurs du dernier tick : `production = batteryPower + gridPower`. La batterie avance au temps réel écoulé de l'ESP32 : dans Wokwi (environ 50 % du temps réel), 20 % à 95 % prend 150 s **simulées par le firmware**, donc environ 5 min de temps réel.
- **Consignes (#40)** : abonnement à `solar/SITE01/setpoint` en QoS 1 après chaque connexion ; le broker renvoie la consigne retained. `include/setpoint.h` lit le JSON (analyseur minimal, [D032](../../docs/journal/decisions/D032-analyseur-json-minimal-du-firmware.md)) et vérifie `v` = 1, `id` UUID, `mode`, `batteryShare` (entier de 0 à 100, multiple de 10, obligatoire en `manual`, `null` sinon) et `issuedAt`. Consigne valide : appliquée aussitôt (dans la seconde, sans attendre la mesure de 5 s) et état `ControlState` publié en retained. Consigne lisible mais invalide : `rejected` / `invalid_setpoint` pour son identifiant, la consigne en vigueur continue, puis son état est republié au tick suivant. Message illisible (JSON cassé, identifiant qui n'est pas un UUID) : ignoré et journalisé sur le port série. Consigne identique à celle en vigueur (renvoi après reconnexion) : aucun état republié. L'état en attente depuis le tick (état initial au démarrage, changement pendant une coupure) n'est publié que 1,5 s après la connexion (`STATE_SETTLE_AFTER_CONNECT_MS`), pour que la consigne retained soit lue d'abord et que l'état initial ne soit pas publié pour rien. Ensuite, un état est publié à chaque changement de part appliquée, de statut ou de raison (par exemple batterie qui atteint 95 %). Tampon MQTT de 512 octets (`MQTT_BUFFER_SIZE`), largement suffisant (consigne d'environ 130 octets, état d'environ 200).
- **Port série** : la ligne `Capteurs : …` est conservée ; s'y ajoutent `Consigne reçue : …`, `Consigne : manuel 70 % -> appliquée 70 %` (ou `appliquée en partie 75 % (limite de charge)`, `refusée (batterie pleine)`…), `État : …` à chaque changement et `État publié : {…}` avec le JSON envoyé.
- **Suiveur des panneaux (#59, [D038](../../docs/journal/decisions/D038-rotation-des-panneaux.md))** : chaque seconde, après la batterie, `Tracker` (`include/tracker.h`, équivalent de `tools/simulator/src/device/tracker.ts`) compare l'éclairement des photorésistances est et ouest et tourne les panneaux d'un degré vers la plus éclairée, au-delà d'un écart relatif de 5 %, entre −60° (est) et +60° (ouest) ; la nuit, rien ne bouge (section 8 de l'[UML](../../docs/conception/02-uml.md)). Le servomoteur reçoit l'angle par une impulsion de 500 à 2 500 µs à 50 Hz (périphérique LEDC, sans bibliothèque) ; panneaux à plat = servomoteur à 90°. Abonnement à `solar/SITE01/tracker/command` (retained) : `stow` met aussitôt les panneaux à plat, `tracking` reprend le suivi ; l'état `TrackerState` est publié en retained sur `solar/SITE01/tracker/state` aussitôt, puis dès que l'angle s'écarte de 5° du dernier publié. Une commande invalide est ignorée et journalisée. Pour la démonstration, régler les deux curseurs de lux (par défaut 60 000 à l'est et 40 000 à l'ouest : les panneaux tournent vers l'est).
- **Bouton de panne** : chaque appui bascule `simulatedFault` ; la production est alors divisée par 5.
- **Température** : DS18B20 (si la sonde ne répond pas, aucune mesure n'est publiée).
- **Messages** : `include/messages.h` construit les JSON de la section 6.2 de la [cartographie](../../docs/conception/03-cartographie-technique.md) ; une mesure hors bornes du schéma n'est pas publiée. `include/readings.h` convertit les lectures. Ces deux fichiers n'utilisent pas Arduino : ils sont aussi compilés sur le poste par le test.
- **Enrôlement (#83, [D027](../../docs/journal/decisions/D027-certificat-objet-et-enrolement.md))** : après l'heure NTP, sans certificat, l'objet génère une clé P-256 **en mémoire vive** et une demande de certificat (mbedTLS, `src/enrollment.cpp`). Il affiche sur le port série son nom et l'**empreinte** de sa clé publique (4 lignes de 4 groupes, comme l'app), jamais la clé privée. Il envoie la demande à l'API (`ENROLLMENT_URL`), la suit toutes les 3 s (`ENROLLMENT_POLL_PERIOD_S`) et, une fois acceptée, vérifie que le certificat porte son nom et sa propre clé publique, sinon il le refuse. Une demande refusée par l'API (autre demande en attente, API injoignable) est renouvelée toutes les 15 s. Demande refusée ou expirée : nouvelle clé et nouvelle demande. Le certificat est contrôlé auprès de l'API sur événement, après 3 refus de connexion du broker (`MQTT_FAILURES_BEFORE_CHECK`), et en secours toutes les heures une fois connecté (`CERTIFICATE_CHECK_PERIOD_MS`, [D039](../../docs/journal/decisions/D039-controle-du-certificat-sur-evenement.md)) : révoqué ou expiré, l'objet ferme la session et recommence l'enrôlement. La lecture des réponses et le format de l'empreinte (`include/enrollment_text.h`) sont aussi compilés sur le poste par les tests.
- **Réseau** : WiFi `Wokwi-GUEST`, heure NTP avant tout TLS, MQTT en **TLS mutuel** sur le port distant du tunnel : l'objet vérifie le broker avec le certificat de l'autorité du projet et présente son certificat client (`setCertificate`, `setPrivateKey`), identifiant `device-site01` (nom commun du certificat), **sans mot de passe**. Last Will `{"v":1,"status":"offline"}` retained QoS 1, puis `online` avec la version du firmware. Reconnexion automatique du WiFi et de MQTT toutes les 5 s. Maintien MQTT de 60 s et resynchronisation NTP toutes les 60 s (voir « Dépannage »). PubSubClient ne publie qu'en QoS 0 : `online`, les mesures et l'état appliqué sont publiés en QoS 0 (les mesures sont en QoS 0 dans la conception ; `online` et `state` sont retained, mais la conception demande QoS 1 pour `state` : écart connu, voir « Limites »).
- **Constantes** : `include/config.h` reprend à l'identique celles de `packages/contracts/src/constants.ts` (vérifié par le test).

## Compiler

```
pip install platformio        # une fois (ou l'extension PlatformIO IDE de VS Code)
cd firmware/site-device
python -m platformio run
```

Le premier build télécharge la chaîne ESP32. Il produit `.pio/build/esp32dev/firmware.bin` et `firmware.elf`, lus par `wokwi.toml`. Le dossier `.pio/` n'est pas versionné.

## Tests sur le poste

`pnpm test` (dans `tools/simulator`) compile des programmes de `test/` avec un compilateur C++ du poste (`c++`, `g++`, `clang++` ou la variable `CXX`, par exemple `CXX="python -m ziglang c++"`) et compare leurs sorties aux contrats et au simulateur Node. Ils utilisent le **même code que le firmware** (`include/*.h`, sans Arduino). Sans compilateur C++ (poste Windows sans MinGW), ces tests sont ignorés ; la CI en dispose.

- `tests/firmware-format.test.ts` (programme `test/format/dump_messages.cpp`) : chaque mesure respecte `SiteMeasurementSchema` et `DeviceStatusSchema` (aucun champ en plus ou en moins), horodatage UTC, division par 5 en cas de panne ; `config.h` est identique à `constants.ts`.
- `tests/firmware-control.test.ts` (programmes `test/control/dump_control.cpp` et `parse_setpoint.cpp`) :
  - `applyControl` du firmware égale celui du simulateur (`src/device/control.ts`) sur une grille de plus de 20 000 entrées (modes × parts valides et invalides × niveaux × productions × puissances maximales) ;
  - chaque ligne du tableau « statut renvoyé » de la section 7 donne le `ControlState` attendu, valide pour `ControlStateSchema` ;
  - `nextBatteryLevel` égale celui du simulateur, et 20 % à 95 % avec 3 000 W prend 150 ticks d'une seconde (2 à 3 minutes) ;
  - un état n'est publié qu'au démarrage, à la réception d'une consigne nouvelle et au changement de part, de statut ou de raison ; la consigne retained renvoyée à la reconnexion ne republie rien ; une consigne invalide est refusée une fois ;
  - la lecture des consignes donne le même verdict que `SetpointSchema` (valide, invalide mais lisible, illisible) sur des cas écrits à la main et sur 3 000 messages altérés au hasard.
- `tests/firmware-enrollment.test.ts` (programme `test/enrollment/dump_enrollment.cpp`) : empreinte, corps de la demande et lecture des réponses identiques à ceux du simulateur et des schémas ; décision de rejouer une requête sur une connexion neuve (`shouldRetryOnFreshConnection`, D040) : seulement après une coupure d'une connexion conservée, jamais après un refus de connexion ni un dépassement de délai. La gestion de la connexion elle-même (`src/enrollment.cpp`) dépend d'Arduino et ne se teste que par la compilation et Wokwi.
- `tests/firmware-tracker.test.ts` (programme `test/tracker/dump_tracker.cpp`, bonus #59) : `nextTrackerAngle` égale celui du simulateur sur une grille d'angles et d'éclairements ; la lecture des commandes d'orientation donne le même verdict que `TrackerCommandSchema` ; les `TrackerState` produits respectent le schéma ; la position de sécurité met les panneaux à plat et l'état part aussitôt.

Cette approche a été retenue plutôt qu'un test PlatformIO `native` : elle ne demande aucun environnement PlatformIO supplémentaire, réutilise Zod directement et tourne dans `pnpm test`, donc en CI.

## Limites

- **QoS de `state` et `tracker/state`** : PubSubClient ne publie qu'en QoS 0, alors que la conception demande QoS 1 pour `solar/SITE01/state`. Aucun moyen sûr de publier en QoS 1 avec cette bibliothèque (écrire un paquet PUBLISH à la main sur le socket TLS contournerait la gestion des acquittements et du maintien de la connexion). Conséquence : si la connexion tombe juste après la publication, l'état peut être perdu ; l'API passe alors la consigne en `no_response` après 30 s, puis accepte une réponse tardive. L'abonnement aux consignes est bien en QoS 1. Une bibliothèque qui publie en QoS 1 (par exemple `256dpi/arduino-mqtt`) lèverait la limite.
- **Temps de la batterie** : elle avance au temps de l'ESP32 simulé, donc plus lentement que l'heure réelle dans Wokwi (voir « Dépannage »).
- **Analyseur JSON** maison ([D032](../../docs/journal/decisions/D032-analyseur-json-minimal-du-firmware.md)) : conçu pour le format fermé de `Setpoint`, comparé à Zod par les tests. Les réponses de l'enrôlement sont lues de la même façon (`include/enrollment_text.h`).
- **Clé en mémoire vive** : elle n'est jamais écrite en flash. Chaque remise à zéro de la simulation produit une nouvelle clé, donc une nouvelle demande à valider ; un firmware modifié pourrait divulguer la clé (pas d'élément sécurisé), limite assumée par D027.
- **Enrôlement en HTTP pendant le développement** : l'API locale est jointe par un tunnel bore en HTTP. La demande et le certificat sont publics, et l'objet vérifie le certificat reçu (nom et clé), mais un intermédiaire pourrait bloquer ou retarder l'enrôlement. Sur le VPS, `ENROLLMENT_URL` passe en HTTPS (`ENROLLMENT_CA_CERT`, [D028](../../docs/journal/decisions/D028-hebergement-vps.md)).
- **Connexion HTTPS de l'enrôlement ([D040](../../docs/journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md), #150)** : une poignée de main TLS coûte plus de 30 s à l'ESP32 émulé, donc la demande et les interrogations de suivi partagent **une seule connexion** (`WiFiClientSecure` et `HTTPClient` au niveau du module, `setReuse(true)`), tant que Caddy la garde ouverte (5 minutes d'inactivité par défaut, pour un suivi toutes les 3 s). Si le serveur l'a fermée, l'objet rouvre une connexion et rejoue la requête une seule fois. La connexion est fermée dès que le certificat est reçu (`Phase::Ready`), pour ne pas garder environ 40 ko de session TLS à côté de MQTT ; le contrôle de secours du certificat ouvre la sienne et la referme aussitôt. Une poignée de main reste nécessaire à la première requête (Caddy sert un certificat RSA 2048, vérifié bien plus vite qu'ECDSA P-384) et après une coupure ; en HTTP (développement local), le même principe s'applique sans TLS. La compilation et le comportement dans Wokwi se vérifient avec la procédure ci-dessous.
- **Révocation détectée en 1 h au plus pour un objet resté connecté** : le broker ne coupe pas une session ouverte ; les publications sont refusées aussitôt (ACL) et toute reconnexion l'est aussi (liste de révocation), ce qui déclenche le contrôle du certificat après 3 refus. Sans reconnexion, l'objet s'en aperçoit au contrôle de secours, toutes les heures (environ 2 h réelles dans Wokwi). Le contrôle périodique à 30 s bloquait la boucle plus de 30 s dans Wokwi (calcul TLS), voir D039.

## Procédure de test avec Wokwi (à faire par le binôme)

Prérequis : Docker, bore ([`infra/README.md`](../../infra/README.md)), PlatformIO (`pip install platformio`), l'extension Wokwi pour VS Code connectée au compte du binôme, un client MQTT (`mosquitto_sub`), l'app connectée avec un compte exploitant.

1. **Broker** : copier `infra/.env.example` en `infra/.env`, choisir des mots de passe longs, mettre `MQTT_TLS_HOSTS=localhost,bore.pub`, puis `pnpm mqtt:setup` et `pnpm mqtt:up`.
2. **Tunnels** : dans deux terminaux à part, `bore local 8883 --to bore.pub` (broker) et `bore local 3000 --to bore.pub` (API d'enrôlement) ; noter les deux ports affichés.
3. **Secrets du firmware** : `pnpm firmware:secrets --host bore.pub --port <port du broker> --api-url http://bore.pub:<port de l'API>/v1` (écrit `include/secrets.h`, ignoré par Git, sans rien afficher). Il ne contient **aucun mot de passe ni clé privée** : hôte et port du broker, adresse de l'API et certificat public de l'autorité. Sans cette commande : copier `include/secrets.example.h` en `secrets.h` et le remplir à la main.
4. **Compilation** : `cd firmware/site-device` puis `python -m platformio run` (la commande `pio` n'est souvent pas dans le `PATH`).
5. **Simulation** : ne pas lancer `pnpm dev` avec `SIMULATE_DEVICE=true` (un seul émetteur pour `SITE01`). L'API et la base doivent tourner (`pnpm db:up`, `pnpm --filter api dev`). Dans VS Code, ouvrir `firmware/site-device`, F1 puis « Wokwi: Start Simulator ». Le port série affiche `Parc solaire - objet du site SITE01, firmware 0.1.0` (critère #19), la connexion WiFi, l'heure NTP, puis `Enrôlement de device-site01 : comparez cette empreinte avec celle de l'app.`, l'empreinte sur 4 lignes et `Demande envoyée : en attente de l'acceptation par un exploitant.`
6. **Enrôlement (#83, #150)** : dans l'app, Supervision, « Objets du site » : la demande de `device-site01` apparaît. **Comparer l'empreinte caractère par caractère** avec celle du port série, puis « Accepter ». En 3 s au plus, le port série affiche `Certificat reçu, valable jusqu'au …`, `MQTT : connexion à … (TLS mutuel)` puis `MQTT : connecté, statut online publié` ; l'objet apparaît « en ligne » dans l'app et ses mesures arrivent. **Une seule poignée de main HTTPS** pendant tout l'enrôlement : la demande et les interrogations de suivi s'enchaînent sans pause de plusieurs dizaines de secondes (la capture réseau sur le VPS ne montre qu'une connexion TLS vers l'API, qui est fermée après l'acceptation), et l'objet est en ligne quelques secondes après « Accepter » au lieu d'une minute. Contrôle sans l'app : `mosquitto_sub -h localhost -p 1883 -u api -P "$MQTT_API_PASSWORD" -t "solar/SITE01/#" -v` (écoute locale, mot de passe de `infra/.env` exporté dans le terminal).
7. **Révocation (#83)** : dans l'app, « Révoquer » l'objet. Les mesures cessent aussitôt d'arriver (droits retirés) ; une reconnexion avec l'ancien certificat est refusée par le broker (pour la provoquer, redémarrer la connexion de l'objet) ; après 3 refus, le port série affiche `Certificat révoqué par un exploitant : nouvelle clé et nouvelle demande.`, puis une **nouvelle empreinte** (sinon, au contrôle de secours d'une heure). Refuser ou accepter la nouvelle demande dans l'app.
8. **Remise à zéro de la simulation** : nouvelle clé, donc nouvelle demande. Si l'ancienne demande est encore en attente, l'API refuse la nouvelle (`Demande refusée par l'API (code 409 …)`, nouvel essai toutes les 15 s) : refuser l'ancienne dans l'app.
9. **Capteurs** : monter le curseur de lux dans Wokwi : `irradiance` et `production` suivent (1 000 W/m², soit 100 000 lux, donnent 4 000 W). Tourner le potentiomètre : les pertes augmentent et `production` baisse à ensoleillement constant (potentiomètre au maximum : 20 % de la production). Le moniteur série affiche `Capteurs : lumière … W/m² | pertes (potentiomètre) … % -> production … W`. Appuyer sur le bouton : `simulatedFault` passe à `true` et la production est divisée par 5 ; un second appui la rétablit.
10. **Arrêt brutal** : arrêter la simulation (Stop) ou tuer le tunnel : après 90 s au plus (1,5 fois le maintien de 60 s), `solar/SITE01/status` passe à `{"v":1,"status":"offline"}`.
11. **Coupure réseau** : arrêter bore (Ctrl+C), attendre le message `MQTT : session perdue`, relancer bore. Si le port a changé, régénérer `secrets.h` et recompiler ; avec `bore local 8883 --to bore.pub --port <port>` le même port est redemandé et la simulation se reconnecte seule, `online` réapparaît.
12. **Vérification de format sur un message réel** : copier un message reçu à l'étape 6 et le passer à `SiteMeasurementSchema.parse(...)`.

### Variante : broker et API du VPS, sans tunnel (#54)

Le VPS ([D028](../../docs/journal/decisions/D028-hebergement-vps.md)) remplace les deux tunnels : le broker y est publié sur le port **8081** (le réseau de l'hébergeur filtre 8883) et l'API répond en HTTPS. Les étapes 1, 2 et 5 (broker, tunnels, API locale) disparaissent ; l'étape 3 devient :

1. Récupérer le certificat **public** de l'autorité du broker du VPS : `scp solar-vps:/opt/solar/infra/mosquitto/generated/ca.crt <dossier temporaire>/ca.crt`.
2. Écrire dans `<dossier temporaire>/hosts.env` la seule ligne `MQTT_TLS_HOSTS=localhost,<domaine>` (ne jamais recopier le `.env` du serveur).
3. `pnpm firmware:secrets --host <domaine> --port 8081 --api-url https://<domaine>/v1 --ca <dossier temporaire>/ca.crt --env <dossier temporaire>/hosts.env`. Avec une adresse en `https`, le script ajoute `ENROLLMENT_CA_CERT` : les racines publiques de Let's Encrypt (`infra/mosquitto/letsencrypt-roots.pem`, ISRG Root X1 et X2), qui servent à l'ESP32 pour vérifier le certificat de l'API.
4. Recompiler, puis suivre les étapes 6 à 12 avec l'app reliée à l'API du VPS. Le contrôle sans l'app se fait sur le serveur (`ssh solar-vps`, puis `mosquitto_sub` dans le conteneur `mqtt`).

Pour revenir au développement local, régénérer `secrets.h` avec la commande de l'étape 3.

### Scénario de pilotage (#38, #39, #40), à faire par le binôme

À faire après les étapes 1 à 6, avec l'API et l'app qui tournent (`pnpm --filter api dev`, app Expo connectée en exploitant) et, dans un terminal, le suivi complet des messages avec l'utilisateur `api` (qui peut tout lire) :
`mosquitto_sub -h bore.pub -p <port> --cafile infra/mosquitto/generated/ca.crt -u api -P "$MQTT_API_PASSWORD" -t "solar/SITE01/#" -v`
(`MQTT_API_PASSWORD` est la variable de `infra/.env`, à exporter dans le terminal : ne rien écrire en clair dans un fichier du dépôt.) Garder le **panneau Wokwi visible** et le moniteur série ouvert. La batterie démarre à 50 %. Les durées ci-dessous sont celles de l'ESP32 simulé : compter environ le double en temps réel.

Pour chaque étape : régler le curseur de lumière (potentiomètre à 0 %), envoyer la consigne depuis l'écran **Pilotage** de l'app (Appliquer, confirmer), puis contrôler l'état affiché dans l'app, la ligne série, le message `solar/SITE01/state` et les sorties (barre de LED, relais 1 = charge, relais 2 = injection). La réponse doit venir **dans la seconde** (au plus 1 s de temps de l'ESP32), sans attendre la mesure de 5 s.

| Étape | Ligne du tableau « statut renvoyé » | Préparation | Consigne à envoyer | Résultat attendu |
|---|---|---|---|---|
| 0 | État initial (aucune consigne) | Lumière à 500 W/m² (50 000 lux, 2 000 W), potentiomètre à 0 %, redémarrer la simulation | Aucune | `state` : `setpointId` `null`, `automatic`, `applied`, part 100 ; 5 LED allumées ; relais 1 fermé, relais 2 ouvert (toute la production va à la batterie, `gridPower` 0) ; la batterie monte de 0,33 % par seconde |
| 1 | Manuel ou automatique, demande appliquée en entier | Lumière à 500 W/m² (2 000 W), batterie vers 50 % | Manuel, 50 % | App « Appliquée », part 50 ; série `Consigne : manuel 50 % -> appliquée 50 %` ; `state` `applied` / 50 / `null` ; mesure : `batteryPower` 1 000, `gridPower` 1 000 ; relais 1 et 2 fermés |
| 2 | Manuel, part réduite par la puissance de charge maximale | Lumière à 1 000 W/m² (100 000 lux, 4 000 W) | Manuel, 100 % | App « Appliquée en partie », 75 % ; série `-> appliquée en partie 75 % (limite de charge)` ; `state` `partial` / 75 / `charge_limit` ; `batteryPower` 3 000, `gridPower` 1 000 ; la batterie monte de 0,5 % par seconde |
| 3 | Manuel ou automatique, demande appliquée en entier (automatique) | Batterie sous 80 % | Automatique | `applied` / 100 / `null` ; la charge se poursuit ; **dès 80 %**, un nouvel état `applied` / part **0** est publié sans action (changement de part), relais 1 ouvert, barre à 8 LED |
| 4 | Manuel avec part > 0, batterie ≥ 95 % | Manuel 100 % à 1 000 W/m² (4 000 W) jusqu'à 95 % (un état `rejected` / 0 / `battery_full` est publié tout seul à 95 %) | Manuel, 50 % | App « Refusée : batterie pleine » ; `state` `rejected` / 0 / `battery_full` ; `batteryPower` 0, `gridPower` = production ; relais 1 ouvert, relais 2 fermé ; 10 LED allumées |
| 5 | Restitution avec batterie > 20 % | Batterie au-dessus de 20 % (par exemple 95 %) | Restitution | App « Appliquée » ; `state` `applied` / `null` / `null`, mode `discharge` ; `batteryPower` -3 000, `gridPower` = production + 3 000 ; relais 1 ouvert, relais 2 fermé ; la batterie baisse de 0,5 % par seconde |
| 6 | Restitution avec batterie ≤ 20 % | Laisser la restitution descendre : à 20 %, un état `rejected` / `null` / `battery_low` est publié tout seul | Restitution | App « Refusée : batterie faible » ; `state` `rejected` / `null` / `battery_low` ; `batteryPower` 0 ; 2 LED allumées |
| 7 | Production nulle (la part demandée est considérée comme appliquée) | Lumière au minimum (0 W/m²), batterie entre 20 % et 95 % | Manuel, 100 % | `state` `applied` / 100 / `null` ; tous les flux à 0 ; relais 1 et 2 ouverts |
| 8 | Consigne mal formée ou hors bornes | Aucune (l'app ne peut pas envoyer de consigne invalide) | Publication manuelle, voir ci-dessous | `state` `rejected` / `null` / `invalid_setpoint` pour l'identifiant publié, série `Consigne : invalide -> refusée (consigne invalide)` ; la consigne précédente continue de s'appliquer et son état est republié environ 1 s plus tard |

Pour l'étape 8, depuis la racine du dépôt, avec une part qui n'est pas un multiple de 10 :

```
mosquitto_pub -h bore.pub -p <port> --cafile infra/mosquitto/generated/ca.crt -u api -P "$MQTT_API_PASSWORD" \
  -t solar/SITE01/setpoint -q 1 -r \
  -m '{"v":1,"id":"7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f","mode":"manual","batteryShare":15,"issuedAt":"2026-11-26T10:00:00Z"}'
```

Autres cas à publier de la même façon (changer l'`id` à chaque essai, sauf pour le premier cas du message illisible) : `"batteryShare":110`, `"mode":"boost"`, `"mode":"automatic"` avec `"batteryShare":50`, `"v":2` : tous donnent `invalid_setpoint`. Un message illisible (`-m '{"v":1,'`, ou un `id` qui n'est pas un UUID) ne produit **aucun** état : le moniteur série affiche `Consigne illisible, ignorée`. La consigne publiée avec `-r` reste retained : envoyer ensuite une consigne valide depuis l'app, ou l'effacer avec `mosquitto_pub … -t solar/SITE01/setpoint -r -n`. Comme l'API n'a pas créé cette consigne, elle n'en met pas à jour le statut : seul l'état courant du site change.

Contrôles de fin :

- **Reconnexion (critère de #40)** : après l'étape 1, arrêter bore, attendre `MQTT : session perdue`, le relancer (même port, étape 9 ci-dessus). Après `abonné à solar/SITE01/setpoint (QoS 1)`, le moniteur série affiche `Consigne reçue : …` suivi de `Consigne : identique à celle en vigueur, rien à publier` et **aucun** nouvel état n'est publié ; un redémarrage complet de la simulation, lui, applique la consigne retained (`Consigne : manuel 50 % -> appliquée 50 %`) puis publie son état.
- **Critère de #38** : mettre la batterie à environ 20 % (restitution jusqu'au refus `battery_low`), lumière à 750 W/m² (75 000 lux, 3 000 W), envoyer Manuel 100 % : le niveau passe de 20 % à 95 % en environ 150 s de temps de l'ESP32 (2 à 3 minutes ; environ 5 min de temps réel dans Wokwi) et la barre de LED suit.
- **Format** : copier un `state` reçu et le passer à `ControlStateSchema.parse(...)`.

Points à surveiller lors de ce test : l'étalonnage de la photorésistance et de l'ADC dans Wokwi (valeurs de `irradiance` attendues), le nom exact des broches du composant `board-esp32-devkit-c-v4` dans `diagram.json` (l'extension signale une broche inconnue au démarrage), et le temps de connexion TLS.

## Dépannage

Wokwi simule l'ESP32 **plus lentement que le temps réel**, environ 50 % de la vitesse, parfois moins si le panneau du simulateur est caché. Deux effets en découlent, déjà corrigés dans le firmware, mais qu'il faut connaître :

- **Déconnexions MQTT** (`Client device-site01 disconnected: exceeded timeout` dans le journal de Mosquitto). Le PINGREQ partait trop tard pour un maintien de 15 s. Le maintien est maintenant de 60 s (`MQTT_KEEPALIVE_S`). Conséquence : après un arrêt brutal, `offline` n'apparaît qu'après 90 s au plus. Si les coupures reviennent, vérifier que le panneau du simulateur est visible.
- **Horloge en retard.** L'horloge de l'ESP32 avance au rythme simulé, donc plus lentement que l'heure réelle : sans correction, les horodatages des mesures accumulent du retard (environ 2 min 30 après quelques minutes). L'heure est donc resynchronisée par NTP toutes les 60 s (`NTP_RESYNC_INTERVAL_MS`). Entre deux synchronisations, le retard reste de l'ordre de la minute. Au-delà de 300 s (`MAX_CLOCK_DRIFT_S`), l'API remplace l'horodatage par l'heure de réception.

Dans les deux cas : **laisser le panneau du simulateur Wokwi visible** pendant les tests.
