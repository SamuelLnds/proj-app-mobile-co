# D043 · Présence de l'objet : statut retained ignoré et délai de grâce du Last Will

| | |
|---|---|
| **Date** | 2026-12-17 |
| **Statut** | Acceptée |
| **Décideurs** | Le binôme |
| **Liens** | Issue [#164](https://github.com/SamuelLnds/proj-app-mobile-co/issues/164) · [UML, section 5.2](../../conception/02-uml.md) · [Cartographie, section 8](../../conception/03-cartographie-technique.md) · [#145](https://github.com/SamuelLnds/proj-app-mobile-co/issues/145) |

## Contexte

Les essais en production du 17 décembre 2026 ont montré que la suspension de la détection de silence pendant une coupure du broker (#145) ne suffit pas. À l'arrêt propre du broker, Mosquitto publie le Last Will des clients encore connectés juste avant de fermer : l'API a reçu `offline` 8 ms avant de perdre sa connexion. Au redémarrage, le broker rejoue à l'abonnement les messages retained sauvegardés, dont un `offline` périmé ou un `online` qui ferme une alerte trop tôt. Dans les deux cas, une fausse alerte `device_offline` est ouverte avec notification.

## Options étudiées

| Critère | A · Délai de grâce et statut retained ignoré | B · Confirmer par un message récent | C · Retirer le retain du statut |
|---|---|---|---|
| Arrêt propre du broker | Last Will abandonné si le broker est perdu dans les 2 s | Last Will appliqué puis annulé a posteriori : alerte et notification déjà envoyées | Non traité |
| Redémarrage du broker | Le statut rejoué est reconnu par son drapeau `retain` et ignoré | Statut rejoué en attente d'un message récent, plus complexe | Plus de statut rejoué, mais un nouvel abonné ne connaît plus l'état de l'objet |
| Portée | API seule | API seule, état d'attente par objet | Firmware, simulateur, broker et API |
| Coût sur la détection | Environ 2 s de plus pour un Last Will | Variable | Aucun |

## Décision

Un message `status` reçu avec le drapeau MQTT `retain` (rejoué à l'abonnement) ne modifie ni le statut ni les alertes, et un `offline` frais n'est appliqué qu'après `DEVICE_OFFLINE_GRACE_S` (2 s), abandonné si l'API perd le broker ou reçoit un message de l'objet pendant ce délai.

## Justification

Le drapeau `retain` distingue sans ambiguïté un message rejoué (MQTT 3.1.1, [MQTT-3.3.1-8] et [MQTT-3.3.1-9]) d'un message frais, y compris pour un message publié avec retain par l'objet et livré à un abonné déjà connecté. Le délai de 2 s est très supérieur aux 8 ms observées et très inférieur à la période de reconnexion de l'API (5 s), de sorte que la perte du broker est constatée avant l'expiration. Il reste négligeable devant les 60 s de la règle de silence. La constante est dans `@solar/contracts` avec les autres délais de l'API.

## Conséquences

- Le délai de détection d'un Last Will passe de moins d'une seconde à environ 2 s.
- Un `state` ou un `tracker/state` retained rejoué reste traité comme donnée mais n'est plus un signe de vie : seule la règle de silence ou un message frais décident.
- Le statut persisté en base fait foi au redémarrage de l'API : un objet disparu pendant l'arrêt de l'API est détecté par la règle de silence, 60 s après la reconnexion.
- Le délai étant en mémoire, un arrêt de l'API pendant les 2 s abandonne le Last Will en attente ; la règle de silence prend le relais.

## Sources

- [MQTT 3.1.1, section 3.3.1.3 (RETAIN)](https://docs.oasis-open.org/mqtt/mqtt/v3.1.1/os/mqtt-v3.1.1-os.html)
- Journaux de l'API et du broker du 17 décembre 2026 (`docs/preuves/broker-coupures-2026-12-17.txt`)
