# 02 · Modélisation UML

> Étape 1 de la conception. Ce document décrit **le comportement attendu** du système : qui fait quoi, dans quel ordre, et avec quelles règles. Les noms techniques (topics, routes, champs) sont définis dans [03-cartographie-technique.md](03-cartographie-technique.md) ; les tables dans [01-modele-donnees.md](01-modele-donnees.md).
>
> Les diagrammes sont écrits en Mermaid et s'affichent directement sur GitHub. Les identifiants techniques sont en anglais ([D012](../journal/decisions/D012-langue-du-code.md)) ; les textes explicatifs et les noms de cas d'utilisation restent en français. Pour alléger les diagrammes, les routes de l'API y sont écrites sans leur préfixe `/v1`.

## 1. Acteurs

| Acteur | Nom dans le code | Type | Description |
|---|---|---|---|
| **Exploitant** | rôle `operator` | Humain | Supervise le parc et le pilote (envoie des consignes) |
| **Lecteur** | rôle `viewer` | Humain | Consulte les données, sans droit de pilotage |
| **Objet** | `device` | Système | ESP32 du site, simulé dans Wokwi : publie les mesures, applique les consignes |
| **Simulateur** | `simulator` | Système | Script qui publie les mesures des 20 panneaux |
| **Service de notifications Expo** | `expo` | Système externe | Reçoit les alertes envoyées par l'API et les achemine, via Firebase (FCM) sur Android, vers le téléphone, app fermée ([D030](../journal/decisions/D030-notifications-push-expo-et-locales.md)) |
| **Planificateur** | `scheduler` | Interne à l'API | Tâches périodiques : délais de réponse aux consignes, détection d'objet silencieux |

L'**Exploitant** hérite de toutes les capacités du **Lecteur**.

## 2. Cas d'utilisation

```mermaid
flowchart LR
  viewer(["Lecteur"])
  operator(["Exploitant"])
  device(["Objet ESP32"])
  simulator(["Simulateur"])
  expo(["Service de notifications Expo"])

  subgraph app["Système de supervision et de pilotage"]
    UC01["UC01 Se connecter"]
    UC02["UC02 Se déconnecter"]
    UC03["UC03 Consulter la supervision"]
    UC04["UC04 Consulter la carte"]
    UC05["UC05 Consulter le détail d'un panneau"]
    UC06["UC06 Consulter l'historique du site"]
    UC07["UC07 Envoyer une consigne"]
    UC08["UC08 Consulter l'historique des consignes"]
    UC09["UC09 Consulter les alertes"]
    UC10["UC10 Recevoir une notification"]
    UC11["UC11 Publier les mesures du site"]
    UC12["UC12 Appliquer une consigne"]
    UC13["UC13 Signaler sa présence"]
    UC14["UC14 Publier les mesures des panneaux"]
    UC17["UC17 Positionner ou corriger un panneau"]
    UC19["UC19 S'enrôler"]
    UC20["UC20 Accepter ou révoquer un objet"]
  end

  viewer --- UC01 & UC02 & UC03 & UC04 & UC05 & UC06 & UC08 & UC09 & UC10
  operator -. hérite de .-> viewer
  operator --- UC07 & UC17 & UC20
  device --- UC11 & UC12 & UC13 & UC19
  simulator --- UC14
  UC10 --- expo
```

| ID | Cas d'utilisation | Acteur principal | Résumé | Priorité |
|---|---|---|---|---|
| UC01 | Se connecter | Lecteur | Saisie de l'e-mail et du mot de passe, obtention d'un jeton, demande d'autorisation des notifications, enregistrement du jeton push Expo du téléphone auprès de l'API | Socle |
| UC02 | Se déconnecter | Lecteur | Suppression du jeton local et du jeton push côté API ; le téléphone ne reçoit plus d'alerte | Socle |
| UC03 | Consulter la supervision | Lecteur | Production, batterie, répartition actuelle, mode, statut de l'objet, nombre d'alertes | Socle |
| UC04 | Consulter la carte | Lecteur | Panneaux positionnés et colorés selon leur statut | Socle |
| UC05 | Consulter le détail d'un panneau | Lecteur | Dernières valeurs et historique d'un panneau | Socle |
| UC06 | Consulter l'historique du site | Lecteur | Graphiques de production, batterie et flux sur une période | Socle |
| UC07 | Envoyer une consigne | Exploitant | Choix du mode et de la répartition, confirmation, suivi de l'application | Socle |
| UC08 | Consulter l'historique des consignes | Lecteur | Liste des consignes : auteur, demande, résultat | Socle |
| UC09 | Consulter les alertes | Lecteur | Alertes actives et résolues ; marquer une alerte active comme lue (appui sur l'alerte ou « Tout marquer comme lu »), état propre au téléphone : la pastille de l'onglet compte les alertes actives non lues ([D034](../journal/decisions/D034-alertes-lues-par-telephone.md)) | Socle |
| UC10 | Recevoir une notification | Lecteur | À l'ouverture d'une alerte `warning` ou `critical` (sauf `setpoint_rejected`) : notification push Expo affichée par le système quand l'app est fermée ou en arrière-plan ; rien au premier plan, l'alerte étant déjà visible dans l'app ([D033](../journal/decisions/D033-regles-envoi-notifications-alerte.md)) | Socle |
| UC11 | Publier les mesures du site | Objet | Toutes les 5 s | Socle |
| UC12 | Appliquer une consigne | Objet | Application avec limites de sécurité, réponse avec l'état appliqué | Socle |
| UC13 | Signaler sa présence | Objet | Statut `online` à la connexion, `offline` via le Last Will | Socle |
| UC14 | Publier les mesures des panneaux | Simulateur | Toutes les 10 s par panneau ; un code inconnu crée un panneau non positionné | Socle |
| UC15 | Consulter la vue 3D | Lecteur | Panneaux en 3D colorés par statut | Bonus |
| UC16 | Piloter l'orientation des panneaux | Exploitant | Suivi du soleil ou position de sécurité du suiveur, confirmé par l'objet (#59, [D038](../journal/decisions/D038-rotation-des-panneaux.md)) | Bonus |
| UC17 | Positionner ou corriger un panneau | Exploitant | Placer un panneau détecté à la position GPS du téléphone, corriger son nom ou sa puissance, le supprimer | Socle |
| UC18 | Ajouter un panneau sur le terrain | Exploitant | Scanner le QR code d'un panneau, capter la position, enregistrer | Bonus |
| UC19 | S'enrôler | Objet | Demander un certificat client au démarrage, sans secret dans le code ([D027](../journal/decisions/D027-certificat-objet-et-enrolement.md)) | Socle |
| UC20 | Accepter ou révoquer un objet | Exploitant | Comparer l'empreinte d'une demande d'enrôlement et l'accepter, révoquer le certificat d'un objet volé | Socle |

### Description détaillée de UC07 « Envoyer une consigne »

| Rubrique | Contenu |
|---|---|
| Acteur | Exploitant |
| Préconditions | Utilisateur connecté avec le rôle `operator` ; téléphone connecté au réseau ; objet du site `online` |
| Déclencheur | L'utilisateur ouvre l'écran Pilotage et modifie le mode ou la répartition |
| Scénario nominal | 1. L'utilisateur choisit le mode. 2. En mode manuel, il règle la part batterie (pas de 10 %). 3. Il appuie sur « Appliquer ». 4. L'app affiche un résumé et demande confirmation. 5. L'app envoie la consigne à l'API. 6. L'API vérifie les droits et les bornes, enregistre la consigne (`sent`), la publie sur MQTT et répond 202. 7. L'objet applique la consigne et publie son état. 8. L'API met à jour la consigne (`applied`). 9. L'app, qui interroge l'API toutes les 2 s tant que la consigne est `sent`, affiche « Appliquée ». |
| Variante A | 7a. La batterie est pleine : l'objet refuse la charge. 8a. Consigne `rejected`, raison `battery_full`, alerte `setpoint_rejected`. 9a. L'app affiche le refus et sa raison. |
| Variante B | 7b. La puissance de charge maximale est dépassée : l'objet applique une part réduite. 8b. Consigne `partial`, raison `charge_limit`. |
| Variante C | 7c. Aucune réponse en 30 s. 8c. Le planificateur passe la consigne en `no_response` et ouvre une alerte. Si une réponse arrive plus tard, la consigne prend le statut de cette réponse. |
| Exceptions | Rôle `viewer` : bouton masqué dans l'app, et 403 côté API. Objet hors ligne : pilotage désactivé dans l'app, et 409 côté API. Téléphone hors ligne : pilotage désactivé. Valeurs hors bornes : 422. |
| Postconditions | Une ligne `setpoints` existe ; la consigne est publiée en retained sur le broker ; l'historique la montre avec son résultat |

## 3. Diagramme de classes du domaine

```mermaid
classDiagram
  direction LR

  class User {
    +UUID id
    +String email
    +String name
    +UserRole role
    +canControl() bool
  }
  class PushToken {
    +UUID id
    +String token
    +MobilePlatform platform
  }
  class Site {
    +UUID id
    +String code
    +String name
    +float latitude
    +float longitude
    +int peakPowerW
    +int batteryCapacityWh
    +int maxChargePowerW
    +float productionFactor
    +expectedProductionW(irradiance) float
  }
  class Device {
    +UUID id
    +String mqttClientId
    +DeviceStatus status
    +DateTime lastSeenAt
    +String firmwareVersion
  }
  class Panel {
    +UUID id
    +String code
    +String name
    +float latitude
    +float longitude
    +int ratedPowerW
    +PanelSource source
    +isPlaced() bool
  }
  class SiteMeasurement {
    +DateTime time
    +float irradianceWm2
    +float productionW
    +float temperatureC
    +float batteryLevelPct
    +float batteryPowerW
    +float gridPowerW
    +ControlMode mode
    +bool simulatedFault
  }
  class PanelMeasurement {
    +DateTime time
    +float productionW
    +float temperatureC
  }
  class Setpoint {
    +UUID id
    +ControlMode mode
    +int requestedBatteryShare
    +SetpointStatus status
    +int appliedBatteryShare
    +RejectionReason rejectionReason
    +DateTime createdAt
    +DateTime respondedAt
  }
  class Alert {
    +UUID id
    +AlertType type
    +AlertSeverity severity
    +String message
    +AlertStatus status
    +DateTime startedAt
    +DateTime endedAt
  }

  class UserRole {
    <<enumeration>>
    operator
    viewer
  }
  class ControlMode {
    <<enumeration>>
    manual
    automatic
    discharge
  }
  class SetpointStatus {
    <<enumeration>>
    sent
    applied
    partial
    rejected
    no_response
  }

  User "1" --> "0..*" PushToken : possède
  User "1" --> "0..*" Setpoint : émet
  Site "1" --> "1..*" Device : est équipé de
  Site "1" --> "0..*" Panel : comporte
  Site "1" --> "0..*" SiteMeasurement : historique
  Panel "1" --> "0..*" PanelMeasurement : historique
  Site "1" --> "0..*" Setpoint : reçoit
  Site "1" --> "0..*" Alert : concerne
  Panel "0..1" --> "0..*" Alert : concerne
  User ..> UserRole
  Setpoint ..> ControlMode
  Setpoint ..> SetpointStatus
```

## 4. Diagrammes de séquence

### 4.1 Connexion (UC01)

```mermaid
sequenceDiagram
  autonumber
  actor U as Utilisateur
  participant App as App mobile
  participant API as API
  participant DB as Base

  U->>App: Saisit e-mail et mot de passe
  App->>API: POST /auth/login
  API->>DB: Recherche de l'utilisateur par e-mail
  alt Identifiants valides
    API->>API: Vérification argon2id, création du JWT (8 h)
    API-->>App: 200 token, expiresAt, user
    App->>App: Stockage du jeton dans expo-secure-store
    App->>App: Demande d'autorisation des notifications (Android 13 et plus)
    App->>App: Obtention du jeton push Expo (getExpoPushTokenAsync)
    App->>API: POST /push-tokens (jeton, plateforme)
    API->>DB: Insertion ou réattribution du jeton
    API-->>App: 204
    App-->>U: Écran Supervision
  else Identifiants invalides
    API-->>App: 401 INVALID_CREDENTIALS
    App-->>U: « E-mail ou mot de passe incorrect »
  else Trop de tentatives
    API-->>App: 429 TOO_MANY_ATTEMPTS
    App-->>U: « Trop de tentatives, réessayez dans une minute »
  end
```

### 4.2 Publication et affichage des mesures (UC11, UC03)

```mermaid
sequenceDiagram
  autonumber
  participant D as Objet ESP32
  participant B as Broker Mosquitto
  participant API as API
  participant DB as Base
  participant App as App mobile

  loop Toutes les 5 s
    D->>B: PUBLISH solar/SITE01/measurements (QoS 0)
    B->>API: Message
    API->>API: Validation du message (schéma partagé)
    alt Message valide
      API->>DB: INSERT site_measurements
      API->>DB: Mise à jour devices.last_seen_at
      API->>API: Évaluation des règles d'alerte (section 6)
    else Message invalide
      API->>API: Message ignoré, avertissement dans les logs
    end
  end

  loop Toutes les 5 s tant que l'écran est affiché
    App->>API: GET /sites/{id}
    API->>DB: Dernière mesure, consigne en vigueur, état appliqué
    API-->>App: 200
    App->>App: Mise à jour de l'écran et du stockage local
  end
```

Avec le flux d'événements (bonus #60, [D037](../journal/decisions/D037-flux-evenements-sse.md)), l'app n'attend plus son interrogation suivante :

```mermaid
sequenceDiagram
  autonumber
  participant D as Objet
  participant B as Broker
  participant API
  participant App
  App->>API: GET /v1/events (JWT), flux ouvert
  D->>B: PUBLISH mesure du site
  B->>API: mesure
  API->>API: enregistrement, puis signal « site » (regroupé sur 250 ms)
  API-->>App: event: change, topic site
  App->>API: GET /v1/sites/{id}
  API-->>App: dernière mesure, affichée moins de 2 s après sa réception
```

### 4.3 Envoi et application d'une consigne (UC07, UC12)

```mermaid
sequenceDiagram
  autonumber
  actor E as Exploitant
  participant App as App mobile
  participant API as API
  participant DB as Base
  participant B as Broker Mosquitto
  participant D as Objet ESP32

  E->>App: Mode manuel, 70 % vers la batterie, « Appliquer »
  App-->>E: Demande de confirmation
  E->>App: Confirme
  App->>API: POST /sites/{id}/setpoints
  API->>API: Vérification JWT, rôle operator, bornes
  API->>DB: Objet du site en ligne ?
  alt Objet hors ligne
    API-->>App: 409 DEVICE_OFFLINE
  else Objet en ligne
    API->>DB: INSERT setpoints (status sent)
    API->>B: PUBLISH solar/SITE01/setpoint (QoS 1, retained)
    API->>API: Délai de réponse de 30 s armé
    API-->>App: 202 setpoint
    B->>D: Consigne
    D->>D: Application avec limites de sécurité (section 7)
    D->>B: PUBLISH solar/SITE01/state (QoS 1, retained)
    B->>API: État appliqué
    API->>DB: UPDATE setpoints (status, applied_battery_share, rejection_reason, responded_at)
    opt Statut rejected
      API->>DB: INSERT alerts setpoint_rejected
    end
    loop Toutes les 2 s tant que la consigne est sent (60 s au plus)
      App->>API: GET /sites/{id}
      API-->>App: consigne en vigueur et état appliqué
    end
    App-->>E: « Appliquée », « Appliquée en partie » ou « Refusée : batterie pleine »
  end
```

### 4.4 Objet hors ligne puis reconnexion (UC13)

```mermaid
sequenceDiagram
  autonumber
  participant D as Objet ESP32
  participant B as Broker Mosquitto
  participant API as API
  participant DB as Base
  participant X as Service Expo
  participant P as Téléphone
  participant App as App mobile

  D->>B: CONNECT avec Last Will solar/SITE01/status = offline (retained)
  D->>B: PUBLISH solar/SITE01/status = online (retained)
  B->>API: Statut online
  API->>DB: devices.status = online

  Note over D,B: Coupure réseau de l'objet
  B->>API: Last Will : statut offline (non retained)
  Note over API: Délai de grâce de 2 s : abandonné si le broker est perdu<br/>ou si l'objet publie entre-temps
  API->>DB: devices.status = offline
  API->>DB: INSERT alerts device_offline
  API->>X: Push « L'objet du site SITE01 est hors ligne » (jetons enregistrés)
  X-->>P: Notification, via FCM (app fermée)
  App->>API: GET /alerts?status=active (toutes les 5 s, app ouverte)
  API-->>App: Nouvelle alerte device_offline
  App->>App: Badge et écran Alertes mis à jour, aucune notification système (app ouverte)

  Note over D,B: Retour du réseau
  D->>B: CONNECT, abonnement à solar/SITE01/setpoint
  B->>D: Dernière consigne retained
  D->>D: Application de la consigne en vigueur
  D->>B: PUBLISH statut online et état appliqué
  B->>API: Statut et état
  API->>DB: devices.status = online, alerte device_offline résolue
```

Si le Last Will n'arrive pas (cas d'une connexion qui reste ouverte sans trafic), le **planificateur** passe l'objet en `offline` lorsqu'aucun message n'a été reçu depuis **60 s**.

**Broker en panne ≠ objet hors ligne** ([#145](04-besoins-fonctionnels.md)) : quand le client MQTT de l'API est déconnecté du broker, l'API ne reçoit plus rien, quel que soit l'état de l'objet. Le silence ne prouve alors rien : tant que le client est déconnecté, le planificateur ne passe aucun objet en `offline` et n'ouvre aucune alerte. À la reconnexion, le délai de 60 s repart de zéro (les objets republient, et l'API relit les messages retained) : aucun objet n'est déclaré hors ligne avant 60 s de silence **depuis le retour du broker**.

**Messages retained rejoués et Last Will d'un broker qui s'arrête** ([#164](04-besoins-fonctionnels.md)) : deux règles complètent la précédente.

- Un message `status` reçu avec le drapeau MQTT `retain` est un message **rejoué par le broker à l'abonnement** (un abonné déjà connecté reçoit un message publié avec `retain` sans ce drapeau, règle MQTT 3.1.1 [MQTT-3.3.1-8] et [MQTT-3.3.1-9]) : il peut dater d'avant une coupure. Il ne change ni `devices.status` ni les alertes ; il peut seulement mettre à jour `devices.firmware_version`. Un `state` ou un `tracker/state` retained rejoué n'est pas non plus un signe de vie de l'objet (il est traité comme donnée, sans toucher au statut). Seuls décident les messages frais de l'objet (statut non retained, mesures, état appliqué) et la règle de silence, qui reprend 60 s après la reconnexion.
- Un `offline` frais (Last Will publié par le broker) n'est appliqué qu'après un **délai de grâce** `DEVICE_OFFLINE_GRACE_S` (2 s). Il est abandonné, avec un message au journal, si le client MQTT de l'API perd la connexion au broker pendant ce délai (un broker qui s'arrête publie les Last Will des clients connectés juste avant de couper l'API) ou si un message frais de l'objet arrive pendant ce délai. Le délai de détection d'un Last Will est donc d'environ `DEVICE_OFFLINE_GRACE_S`. L'API signale l'état du broker par `GET /v1/health` (`broker`), et l'app affiche un bandeau « Broker MQTT indisponible » (état des objets inconnu), distinct du bandeau « Hors ligne » du téléphone.

### 4.5 Ouverture d'une alerte et notification (UC10)

```mermaid
sequenceDiagram
  autonumber
  participant API as API
  participant DB as Base
  participant X as Service Expo
  participant App as App mobile

  API->>API: Une règle d'alerte se déclenche
  API->>DB: Alerte active du même type ?
  alt Aucune alerte active
    API->>DB: INSERT alerts (active)
    opt Gravité warning ou critical, type autre que setpoint_rejected
      API->>DB: Lecture des jetons push de tous les utilisateurs
      API->>X: Envoi groupé des notifications push
      Note over API,X: Une erreur d'envoi est journalisée, sans effet sur le traitement ; un jeton DeviceNotRegistered est supprimé
      X-->>App: Push reçu par le téléphone
    end
  else Alerte déjà active
    API->>API: Rien à faire (pas de doublon)
  end

  alt App fermée ou en arrière-plan
    App->>App: Le système affiche le push ; l'appui ouvre le panneau concerné ou l'écran Alertes
  else App au premier plan
    App->>App: Push reçu, rien d'affiché (gestionnaire de notifications)
    loop Toutes les 5 s
      App->>API: GET /alerts?status=active
      API-->>App: Alertes actives
      App->>App: Badge de l'onglet Alertes et écran Alertes mis à jour
    end
  end
```

**Règles d'envoi** ([D030](../journal/decisions/D030-notifications-push-expo-et-locales.md), [D033](../journal/decisions/D033-regles-envoi-notifications-alerte.md)). Le message push contient l'identifiant de l'alerte (`alertId`). **Au premier plan, aucune notification système** : ni push ni notification locale (il n'y en a plus), car l'alerte est déjà visible dans l'app ; le gestionnaire de notifications de l'app ne montre rien. Hors premier plan, le push est affiché par le système, et un appui ouvre le panneau concerné ou l'écran Alertes. **Exclusion du push** : l'alerte `setpoint_rejected` est créée et visible dans l'app, mais n'envoie aucun push (constante `PUSH_EXCLUDED_ALERT_TYPES`), l'écran Pilotage affichant déjà le refus à l'exploitant qui vient d'envoyer la consigne. `setpoint_no_response` reste notifiée : elle est critique et l'exploitant peut avoir quitté l'app pendant l'attente.

### 4.6 Détection puis positionnement d'un panneau (UC14, UC17)

```mermaid
sequenceDiagram
  autonumber
  participant S as Simulateur
  participant B as Broker Mosquitto
  participant API as API
  participant DB as Base
  actor E as Exploitant
  participant App as App mobile

  S->>B: PUBLISH solar/SITE01/panels/P21/measurements
  B->>API: Mesure du panneau P21
  API->>DB: Panneau P21 connu sur SITE01 ?
  alt Panneau inconnu et limite par site non atteinte
    API->>DB: INSERT panels (code P21, name P21, source discovered, sans position, 200 W)
    API->>DB: INSERT panel_measurements
  else Limite par site atteinte
    API->>API: Message ignoré, avertissement dans les logs
  end

  E->>App: Carte, vue Liste, section « Panneaux à positionner »
  App->>API: GET /sites/{id}/panels
  API-->>App: P21 avec placed = false
  E->>App: Se place devant le panneau, « Placer ici »
  App->>App: Position GPS du téléphone (expo-location)
  App->>API: PATCH /panels/{id} (latitude, longitude, éventuellement name et ratedPowerW)
  API->>API: Vérification du rôle operator et des bornes
  API->>DB: UPDATE panels
  API-->>App: 200 panneau positionné
  App-->>E: P21 apparaît sur la carte
```

Un panneau supprimé par erreur réapparaît comme « détecté » à sa prochaine mesure : c'est voulu, la suppression sert à retirer un panneau qui ne publie plus.

### 4.7 Enrôlement puis révocation de l'objet (UC19, UC20)

Sécurité de l'objet décrite par [D027](../journal/decisions/D027-certificat-objet-et-enrolement.md) : l'objet n'a aucun secret dans son code, il obtient son certificat client à l'exécution après que l'exploitant a comparé l'empreinte de sa clé.

```mermaid
sequenceDiagram
  autonumber
  participant D as Objet ESP32
  participant API as API (module enrollment)
  participant DB as Base
  actor E as Exploitant
  participant App as App mobile
  participant B as Broker Mosquitto

  D->>D: Heure NTP, puis clé P-256 en mémoire et demande de certificat (CSR)
  D->>D: Moniteur série : nom device-site01 et empreinte de la clé publique
  D->>API: HTTPS POST, nom demandé et CSR (aucune clé privée)
  Note over D,API: Une seule connexion HTTPS, ouverte au POST et réutilisée par tout le suivi (une seule poignée de main TLS, D040)
  API->>DB: Demande « en attente », empreinte, expiration dans 30 min
  API-->>D: 202 pending et empreinte
  loop Toutes les 3 s tant que la demande est en attente
    D->>API: HTTPS GET, suivi par l'empreinte
    API-->>D: pending
  end

  E->>App: Section « Objets », demande en attente
  App-->>E: Nom, empreinte, date
  E->>E: Compare l'empreinte avec celle du moniteur série
  E->>App: Accepter (durée du certificat)
  App->>API: Acceptation (JWT, rôle operator vérifié)
  API->>API: Signature du CSR, nom commun imposé device-site01, 8 h par défaut (48 h au plus)
  API->>DB: Certificat actif, numéro de série, expiration
  API->>B: Objet ajouté à l'ACL, rechargement
  D->>API: HTTPS GET, suivi par l'empreinte
  API-->>D: approved, certificat signé et expiration
  D->>D: Nom commun et clé publique du certificat identiques aux siens ?
  Note over D,API: Connexion HTTPS fermée dès le certificat vérifié (MQTT prend le relais)

  D->>B: Connexion TLS mutuelle sur 8883 avec son certificat
  B->>B: Signé par l'autorité des objets, non expiré, absent de la liste de révocation ?
  B-->>D: CONNACK, identifiant MQTT = nom commun, droits de l'ACL
  D->>B: PUBLISH status online, puis mesures (section 4.2)

  Note over E,B: Objet volé
  E->>App: Révoquer l'objet (confirmation)
  App->>API: Révocation (rôle operator)
  API->>DB: Certificat révoqué
  API->>B: Retrait de l'ACL, certificat ajouté à la liste de révocation, rechargement
  D->>B: PUBLISH mesures
  B-->>D: Refusé (plus de droits)
  D->>B: Nouvelle connexion avec l'ancien certificat
  B-->>D: Refus pendant la négociation TLS
  D->>API: Après 3 refus : GET /enrollments/{empreinte}
  API-->>D: Statut revoked
  D->>D: Nouvelle clé et nouvelle demande (début de la séquence)
```

**Connexion conservée.** Une poignée de main TLS coûte plus de 30 s de calcul à l'ESP32 émulé par Wokwi. L'objet ouvre donc une seule connexion HTTPS vers l'API, utilisée par la demande et par toutes les interrogations de suivi, et la ferme dès qu'il a reçu et vérifié son certificat : il ne garde pas une seconde session TLS ouverte à côté de MQTT. Si Caddy a fermé la connexion entre deux requêtes (inactivité de 5 minutes par défaut), l'objet en rouvre une et rejoue la requête une seule fois. Caddy sert en outre un certificat RSA 2048, que l'ESP32 vérifie bien plus vite qu'une chaîne ECDSA ([D040](../journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md)).

**Détection côté objet.** Le contrôle du certificat auprès de l'API n'est pas une barrière de sécurité : la révocation est appliquée par le broker (ACL et liste de révocation), qui refuse aussitôt les publications et toute nouvelle connexion. Il sert seulement à ce que l'objet apprenne qu'il est révoqué ou remplacé pour relancer un enrôlement. Il est déclenché **sur événement** : après `MQTT_FAILURES_BEFORE_CHECK` (3) refus de connexion du broker. Un contrôle périodique de **secours**, toutes les heures (`CERTIFICATE_CHECK_PERIOD_MS`), couvre le cas d'un objet révoqué resté connecté ; l'expiration, elle, est vérifiée localement, sans réseau. Chaque contrôle ouvre une connexion TLS que l'ESP32 émulé par Wokwi met plus de 30 s à calculer et qui bloque sa boucle, d'où ce choix ([D039](../journal/decisions/D039-controle-du-certificat-sur-evenement.md)) ; le contrôle referme sa connexion aussitôt, pour ne pas garder une seconde session TLS à côté de MQTT. Un objet révoqué encore connecté peut donc mettre jusqu'à une heure à s'en apercevoir, sans conséquence : il n'a déjà plus aucun droit et chaque reconnexion est refusée, ce qui déclenche le contrôle. Au démarrage, aucun contrôle n'est utile : le certificat vient d'être délivré par l'enrôlement et la clé n'est jamais conservée.

La demande ne contient que des données publiques (nom, clé publique) et le certificat renvoyé l'est aussi : sans la clé privée, restée sur l'objet, il est inutilisable. Le nom ne prouve rien ; c'est la comparaison de l'**empreinte** par l'exploitant qui empêche un tiers d'obtenir un certificat à la place de l'objet. Une demande non traitée expire après 30 min, et deux demandes en attente pour le même nom ne coexistent pas : une nouvelle demande d'une autre clé est refusée (`409 ENROLLMENT_PENDING`) tant que l'exploitant n'a pas refusé la première ou qu'elle n'a pas expiré ; la même demande renvoyée (même empreinte) reçoit la réponse de la première ([D035](../journal/decisions/D035-signature-des-certificats-par-l-api.md)).

### 4.9 Ajouter un panneau sur le terrain (UC18, bonus #63)

```mermaid
sequenceDiagram
  autonumber
  actor E as Exploitant
  participant App
  participant API
  participant DB as Base
  E->>App: Carte, « Ajouter un panneau »
  App->>App: Caméra : QR code solar:panel:P21 (ou code saisi à la main)
  App->>App: Position du téléphone (ou latitude et longitude saisies)
  E->>App: Puissance nominale, nom (facultatif), « Ajouter »
  App->>API: POST /v1/sites/{id}/panels (rôle operator)
  alt Code déjà présent sur le site
    API-->>App: 409 PANEL_CODE_TAKEN
    App-->>E: « Un panneau P21 existe déjà sur ce site »
  else Nouveau code
    API->>DB: panneau, source manual, positionné
    API-->>App: 201 PanelDetail
    App-->>E: Détail du panneau ; il apparaît sur la carte
  end
```

Le panneau publiera ensuite ses mesures sous son code : l'API les rattache à ce panneau, sans en créer un nouveau.

### 4.10 Position de sécurité des panneaux (UC16, bonus #59)

```mermaid
sequenceDiagram
  autonumber
  actor E as Exploitant
  participant App as App mobile
  participant API as API
  participant DB as Base
  participant B as Broker Mosquitto
  participant D as Objet ESP32

  E->>App: Pilotage, « Position de sécurité »
  App->>API: POST /sites/{id}/tracker-commands { mode: stow }
  API->>API: Vérification JWT, rôle operator
  API->>DB: Objet du site en ligne ?
  alt Objet hors ligne
    API-->>App: 409 DEVICE_OFFLINE
  else Objet en ligne
    API->>DB: INSERT tracker_commands (status sent)
    API->>B: PUBLISH solar/SITE01/tracker/command (QoS 1, retained)
    API-->>App: 202 tracker command
    B->>D: Commande
    D->>D: Mode stow, servomoteur à 0°
    D->>B: PUBLISH solar/SITE01/tracker/state (commandId, stow, angle 0, retained)
    B->>API: État du suiveur
    API->>DB: UPDATE tracker_commands (status applied, responded_at)
    loop Toutes les 2 s tant que la commande est sent (60 s au plus)
      App->>API: GET /sites/{id}
      API-->>App: commande en vigueur et état du suiveur
    end
    App-->>E: « Position de sécurité confirmée par l'objet »
  end
```

Sans état portant son identifiant après 30 s (`TRACKER_RESPONSE_TIMEOUT_S`), la commande passe à `no_response` ; l'objet l'appliquera à son retour (message retained).

### 4.8 Marquer une alerte comme lue (UC09)

```mermaid
sequenceDiagram
  autonumber
  actor U as Utilisateur
  participant App as App mobile
  participant L as SQLite local
  participant API as API

  App->>API: GET /alerts?status=active (toutes les 5 s)
  API-->>App: Alertes actives
  App->>L: Lecture des alertes lues (table read_alerts)
  L-->>App: Identifiants lus
  App->>App: Pastille = alertes actives dont l'identifiant n'est pas lu
  App->>L: Retrait des identifiants qui ne sont plus actifs

  U->>App: Appui sur une alerte non lue (ou « Tout marquer comme lu »)
  App->>App: État partagé mis à jour : pastille et liste changent aussitôt
  App->>L: INSERT read_alerts (alert_id, read_at)

  U->>App: Appui sur « Voir le panneau »
  App->>App: Ouverture du détail du panneau (l'état lu ne change pas)

  U->>App: Déconnexion
  App->>L: Effacement de la mémoire locale, dont read_alerts
```

L'état « lu » n'est jamais envoyé à l'API : aucune route, aucune colonne ([D034](../journal/decisions/D034-alertes-lues-par-telephone.md)). Il ne concerne que les alertes **actives** ; une alerte résolue puis rouverte reçoit un nouvel identifiant et redevient non lue. Au premier lancement après la mise à jour, la table est vide : toutes les alertes actives sont non lues. Les identifiants qui ne figurent plus dans la liste des alertes actives sont retirés de la table, qui ne grossit donc pas.

## 5. Diagrammes d'états

### 5.1 Consigne (`setpoint_status`)

```mermaid
stateDiagram-v2
  [*] --> sent : création par l'API
  sent --> applied : état reçu, demande appliquée en entier
  sent --> partial : état reçu, part réduite
  sent --> rejected : état reçu, rien appliqué
  sent --> no_response : aucun état après 30 s
  no_response --> applied : réponse tardive
  no_response --> partial : réponse tardive
  no_response --> rejected : réponse tardive
  applied --> [*]
  partial --> [*]
  rejected --> [*]
```

Le statut d'une consigne reflète **la première réponse** de l'objet. Ce qui se passe ensuite (par exemple la batterie qui devient pleine une heure plus tard) n'est pas reporté sur la consigne : c'est visible dans l'**état appliqué courant** du site, affiché sur l'écran Pilotage.

Une réponse est rattachée à une consigne par son identifiant (`setpointId`). Une réponse dont l'identifiant ne correspond pas à la consigne en vigueur met à jour l'état appliqué courant, mais pas le statut des consignes.

### 5.5 Commande d'orientation (`tracker_command_status`, bonus #59)

```mermaid
stateDiagram-v2
  [*] --> sent : création par l'API
  sent --> applied : état reçu avec son identifiant, dans le mode demandé (et à 0° pour stow)
  sent --> no_response : aucun état après 30 s
  no_response --> applied : confirmation tardive
  applied --> [*]
```

Seule la commande en vigueur (la plus récente du site) peut être confirmée. L'objet accepte toute commande lisible : il n'y a pas d'état `rejected`. Une commande illisible est ignorée par l'objet et finit en `no_response`. Une commande sans réponse ne crée pas d'alerte ([D038](../journal/decisions/D038-rotation-des-panneaux.md)) : le résultat s'affiche sur l'écran Pilotage.

### 5.2 Objet (`device_status`)

```mermaid
stateDiagram-v2
  [*] --> unknown
  unknown --> online : premier message reçu
  online --> offline : Last Will frais confirmé après 2 s (broker toujours connecté, objet muet) ou silence de 60 s (broker connecté depuis au moins 60 s)
  offline --> online : statut online frais ou message frais reçu
```

Le Last Will est publié par le broker : il change le statut (après le délai de grâce de 2 s) mais pas `devices.last_seen_at`, qui ne retient que les messages de l'objet lui-même. Un statut retained rejoué à l'abonnement (`online` comme `offline`) est ignoré ([#164](04-besoins-fonctionnels.md)). Le silence de 60 s n'est évalué que lorsque le client MQTT de l'API est connecté, et seulement 60 s après chaque (re)connexion : un broker en panne ne fait jamais passer un objet `offline` ([#145](04-besoins-fonctionnels.md)).

### 5.3 Alerte (`alert_status`)

```mermaid
stateDiagram-v2
  [*] --> active : condition de déclenchement remplie
  active --> resolved : condition de résolution remplie
  resolved --> [*]
```

Une alerte résolue n'est jamais rouverte : si la condition réapparaît, une **nouvelle** alerte est créée.

### 5.4 Enrôlement d'un objet (`enrollment_status`)

```mermaid
stateDiagram-v2
  [*] --> pending : demande reçue (CSR valide, objet connu)
  pending --> active : acceptée par un exploitant, certificat signé
  pending --> rejected : refusée par un exploitant
  pending --> expired : non traitée en 30 min
  active --> revoked : révoquée par un exploitant, ou nouvel enrôlement accepté pour le même objet
  active --> expired : fin de validité du certificat
  rejected --> [*]
  revoked --> [*]
  expired --> [*]
```

À chaque entrée ou sortie de l'état `active`, l'API regénère l'ACL des objets ; à chaque entrée dans `revoked`, la liste de révocation ; puis elle fait recharger le broker. Un certificat expiré n'est pas ajouté à la liste de révocation : le broker le refuse de lui-même.

## 6. Règles d'alerte

Évaluées par l'API à la réception de chaque message, ou par le planificateur. Les seuils de résolution diffèrent des seuils de déclenchement (hystérésis), pour éviter qu'une alerte s'ouvre et se ferme en boucle. Les messages sont rédigés **en français**, car ils sont affichés tels quels dans l'app.

| Type | Déclenchement | Résolution | Gravité | Portée | Message (modèle) |
|---|---|---|---|---|---|
| `low_production` | Ensoleillement > 100 W/m² **et** production < 70 % de la production attendue, en continu pendant 60 s | Production ≥ 80 % de l'attendue, ou ensoleillement ≤ 100 W/m² | `warning` | Site ou panneau | « Production basse sur {nom} : {x} W au lieu de {y} W attendus » |
| `overheating` | Température > 75 °C | Température < 70 °C | `critical` | Site ou panneau | « Surchauffe sur {nom} : {t} °C » |
| `battery_low` | Niveau ≤ 20 % | Niveau ≥ 25 % | `warning` | Site | « Batterie faible sur {site} : {n} % » |
| `battery_full` | Niveau ≥ 95 % | Niveau ≤ 90 % | `info` | Site | « Batterie pleine sur {site} : la charge est suspendue » |
| `setpoint_rejected` | Consigne passée en `rejected` | Nouvelle consigne envoyée sur le site | `warning` | Site | « Consigne refusée sur {site} : {raison} » |
| `setpoint_no_response` | Consigne passée en `no_response` | Réponse reçue ou nouvelle consigne | `critical` | Site | « L'objet du site {site} ne répond pas à la consigne » |
| `device_offline` | Objet passé en `offline` (Last Will frais confirmé après 2 s sans perte du broker, ou silence de 60 s **broker connecté**) | Objet de nouveau `online` | `critical` | Site | « L'objet du site {site} est hors ligne » |

**Calculs :**

```
expected production of a site  = irradiance_w_m2 × sites.production_factor
expected production of a panel = irradiance_w_m2 × panels.rated_power_w / 1000
```

La durée de 60 s de `low_production` est suivie **en mémoire** par l'API, par site et par panneau : elle repart de zéro si la production repasse au-dessus du seuil de déclenchement, si l'ensoleillement tombe à 100 W/m² ou moins, si plus aucune mesure n'arrive pendant 60 s, ou si l'API redémarre. Toute ouverture et toute résolution d'alerte passent par le moteur d'alertes de l'API, qui déclenche la notification (séquence 4.5). Seule exception : l'alerte `setpoint_rejected` est créée mais n'envoie pas de push ([D033](../journal/decisions/D033-regles-envoi-notifications-alerte.md)).

L'ensoleillement utilisé pour les panneaux est celui de la **dernière mesure du site** (les panneaux simulés n'ont pas de capteur d'ensoleillement).

**Statut d'un panneau sur la carte** (calculé par l'API, non stocké) :

| Statut | Condition | Rendu sur la carte |
|---|---|---|
| `normal` | Aucune alerte active sur le panneau, mesure reçue depuis moins de 60 s | Vert, icône « validé » |
| `alert` | Au moins une alerte active sur le panneau | Orange ou rouge selon la gravité, icône « attention » |
| `no_data` | Aucune mesure depuis 60 s | Gris, icône « déconnecté » |

Un panneau **non positionné** (sans latitude ni longitude) a l'un de ces statuts, mais n'apparaît pas sur la carte : il est listé dans la section « Panneaux à positionner » de la vue Liste.

## 7. Algorithme de pilotage de l'objet

Exécuté par l'ESP32 **chaque seconde**. Le temps de la batterie est accéléré d'un facteur 60 (1 s réelle = 1 min simulée) pour que la démo soit visible : passer de 20 % à 95 % de charge prend environ 2 à 3 minutes réelles.

**Production du site `P`** (D041) : la lumière fixe la production, le potentiomètre de l'ESP32 représente les pertes du site (encrassement, ombrage), la panne simulée la divise.

```
P = clamp(peak_power_w × irradiance_w_m2 / 1000 × (1 − loss), 0, peak_power_w)    puis P ÷ 5 si panne simulée
loss = position du potentiomètre × 80 %      (0 % = aucune perte ; le simulateur en mode objet : 0 par défaut)
```

Avec `peak_power_w` = 4 000 W, 1 000 W/m² donnent 4 000 W sans perte, et au plus 80 % de pertes laissent 800 W. Les 20 panneaux simulés produisent chacun `P / 20` (à ± 5 %) : leur somme suit le site. L'alerte `low_production` (section 6) s'ouvre dès que les pertes dépassent 30 %.

Notations : `P` production (W), `level` niveau de batterie (%), `share` part vers la batterie (%), `Pbat` puissance vers la batterie (W), `Pgrid` puissance vers le réseau (W), `Pmax` puissance de charge maximale (W).

```mermaid
flowchart TD
  start(["Tick d'une seconde"]) --> read["Lire P et level"]
  read --> mode{"Mode en vigueur ?"}

  mode -- automatic --> auto{"level < 80 % ?"}
  auto -- oui --> a100["share = 100 %"]
  auto -- non --> a0["share = 0 %"]
  a100 --> full
  a0 --> full

  mode -- manual --> man["share = part demandée"]
  man --> full

  full{"share > 0 et level ≥ 95 % ?"}
  full -- oui --> rejfull["share = 0, reason = battery_full"]
  full -- non --> calc["Pbat = P × share / 100"]
  calc --> limit{"Pbat > Pmax ?"}
  limit -- oui --> capped["Pbat = Pmax, reason = charge_limit"]
  limit -- non --> ok["reason = aucune"]
  rejfull --> flows
  capped --> flows
  ok --> flows
  flows["Pgrid = P − Pbat"] --> update

  mode -- discharge --> dis{"level > 20 % ?"}
  dis -- oui --> disch["Pbat = − Pmax, Pgrid = P + Pmax"]
  dis -- non --> stop["Pbat = 0, Pgrid = P, reason = battery_low"]
  disch --> update
  stop --> update

  update["level += Pbat × 1 s × 60 / 3600 / capacité × 100, borné entre 0 et 100"] --> outputs["Relais charge = Pbat > 0, relais injection = Pgrid > 0, barre de LED = level"]
  outputs --> changed{"Part appliquée ou raison modifiée ?"}
  changed -- oui --> publish["Publier l'état (retained)"]
  changed -- non --> finish(["Fin du tick"])
  publish --> finish
```

**Statut renvoyé à la réception d'une consigne** (premier état publié après réception) :

| Situation | `status` | `appliedBatteryShare` | `reason` |
|---|---|---|---|
| Consigne mal formée ou hors bornes | `rejected` | `null` | `invalid_setpoint` |
| Manuel ou automatique, demande appliquée en entier | `applied` | part appliquée | `null` |
| Manuel, part réduite par la puissance de charge maximale | `partial` | part effective (arrondie à l'entier) | `charge_limit` |
| Manuel avec part > 0, batterie ≥ 95 % | `rejected` | 0 | `battery_full` |
| Restitution avec batterie ≤ 20 % | `rejected` | `null` | `battery_low` |
| Restitution avec batterie > 20 % | `applied` | `null` | `null` |

Quand la production est nulle (nuit), la part demandée est considérée comme appliquée : la répartition est respectée, les flux sont simplement à zéro.

## 8. Algorithme du suiveur (bonus #59)

Un seul suiveur d'un axe (est-ouest) oriente tout le parc ([D038](../journal/decisions/D038-rotation-des-panneaux.md)) : un servomoteur et deux photorésistances, l'une tournée vers l'est, l'autre vers l'ouest. L'angle va de −60° (vers l'est) à +60° (vers l'ouest) ; 0° correspond aux panneaux à plat. Le calcul se fait **à chaque tick de pilotage** (1 s), après celui de la batterie. Il est implémenté à l'identique dans le firmware (`include/tracker.h`) et dans le simulateur (`src/device/tracker.ts`), comparés par un test.

```mermaid
flowchart TD
  start(["Tick (1 s)"]) --> mode{"Mode ?"}
  mode -- stow --> flat["angle = 0°"]
  mode -- tracking --> light["E = éclairement est, W = éclairement ouest (lux)"]
  light --> night{"E + W > 0 ?"}
  night -- non --> hold["angle inchangé (nuit)"]
  night -- oui --> diff["d = (W − E) / (E + W)"]
  diff --> cmp{"d ?"}
  cmp -- "d > 0,05" --> west["angle + 1°"]
  cmp -- "d < −0,05" --> east["angle − 1°"]
  cmp -- "sinon" --> hold
  west --> clamp["angle borné entre −60° et +60°"]
  east --> clamp
  flat --> report
  hold --> report
  clamp --> report{"Écart d'au moins 5° avec le dernier angle publié ?"}
  report -- oui --> publish["Publier l'état du suiveur (retained)"]
  report -- non --> finish(["Fin du tick"])
  publish --> finish
```

| Paramètre | Constante | Valeur |
|---|---|---|
| Angle maximal, de part et d'autre | `TRACKER_MAX_ANGLE_DEG` | 60° |
| Angle de la position de sécurité | `TRACKER_STOW_ANGLE_DEG` | 0° |
| Pas par tick | `TRACKER_STEP_DEG` | 1° |
| Zone morte de l'écart relatif d'éclairement | `TRACKER_LIGHT_DEADBAND` | 0,05 |
| Écart d'angle qui déclenche une publication | `TRACKER_REPORT_STEP_DEG` | 5° |
| Délai de confirmation par l'objet | `TRACKER_RESPONSE_TIMEOUT_S` | 30 s |

**À la réception d'une commande lisible**, l'objet adopte le mode et l'identifiant, applique aussitôt l'angle (0° pour `stow` ; en `tracking`, l'angle courant, qui évolue ensuite d'un degré par tick), puis publie l'état du suiveur sans attendre le tick. Une commande retained reçue de nouveau après une reconnexion est traitée de la même façon : l'API ignore une confirmation déjà enregistrée.

Dans le simulateur, l'éclairement des deux photorésistances est déduit de la position simulée du soleil : le soleil se lève à l'est (−90°) à 6 h et se couche à l'ouest (+90°) à 20 h. Pour un écart `δ` entre l'angle du soleil et celui des panneaux, borné à ±90°, et un éclairement total `L` (ensoleillement × 100 lux par W/m²), `E = L × (1 − sin δ) / 2` et `W = L × (1 + sin δ) / 2`. Dans Wokwi, les deux photorésistances se règlent à la main.
