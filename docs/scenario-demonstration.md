# Déroulé de l'oral

L'oral a trois temps : une courte présentation avec quelques diapos, la démonstration de l'app, qui en occupe la plus grande partie, puis les questions. Pendant la démonstration, l'écran partagé montre le téléphone de test, recopié sur le PC par [scrcpy](https://github.com/Genymobile/scrcpy), et Wokwi à côté. Chaque étape montre une fonctionnalité et explique le choix technique qui la porte ; les gestes du module ([étude de faisabilité, section 3](etude-faisabilite-parc-solaire.md#les-cinq-gestes)) sont indiqués entre parenthèses.

## 1. Présentation

Une diapo par point, tirées du [dossier de projet](dossier-projet.md) :

1. **Le projet** : superviser et piloter un parc de 20 panneaux ; deux profils, lecteur et exploitant.
2. **Architecture** : ESP32 dans Wokwi, broker Mosquitto, API Fastify, PostgreSQL et TimescaleDB sur un VPS, app Expo (le schéma de la synthèse).
3. **Choix techniques** : MQTT, Expo, TimescaleDB, chacun avec l'option écartée et sa raison (synthèse, « Pourquoi ces choix »).
4. **Sécurité en une phrase par couche** : objet par certificat, broker en TLS mutuel, API en HTTPS avec JWT, mots de passe en argon2id.
5. **Le montage Wokwi** : une capture du schéma, pour que le jury reconnaisse chaque composant quand Wokwi s'affichera pendant la démonstration (tableau ci-dessous).
6. **Transition** : « on passe à l'app ».

**Le montage Wokwi, composant par composant** ([README du firmware](../firmware/site-device/README.md)) :

| Composant | Rôle dans le parc | Ce qu'on verra pendant la démo |
|---|---|---|
| ESP32 | L'objet installé sur le site : il mesure, applique les consignes et publie en MQTT | Le moniteur série : mesures publiées toutes les 5 s, empreinte de la clé à l'enrôlement |
| Photorésistance (curseur de lux) | L'ensoleillement : 100 000 lux valent 1 000 W/m², soit 4 000 W de production | On bouge le curseur, la production suit dans l'app |
| Potentiomètre | Les pertes du site (encrassement, ombrage), de 0 à 80 % | On le tourne, la production passe sous l'attendue |
| Sonde DS18B20 | La température des panneaux | La température dans l'écran Supervision |
| Relais 1 et 2 | La charge de la batterie et l'injection sur le réseau | Ils basculent quand on envoie une consigne |
| Barre de 10 LED | Le niveau de la batterie, une LED par 10 % | Elle monte pendant la charge ; batterie pleine, la charge est refusée |
| Servomoteur et deux photorésistances est / ouest | Le suiveur solaire, qui oriente les panneaux vers la plus éclairée | L'angle des panneaux dans la vue 3D |
| Bouton rouge | Une panne simulée : la production est divisée par 5 | Facultatif : une alerte de production basse |

## 2. Démonstration

**Avant l'oral.**

- Téléphone branché en USB, sur la **4G** (l'API est sur le VPS : la démonstration ne dépend pas du Wi-Fi de la salle), APK installée, notifications autorisées.
- Recopie de l'écran, les appuis affichés et l'écran gardé allumé :

  ```powershell
  scrcpy --show-touches --stay-awake --no-audio --window-title "Parc solaire"
  ```

- Écran partagé : la fenêtre scrcpy à gauche, Wokwi et son moniteur série à droite ; les diapos dans une autre fenêtre.
- Pilotage en mode **automatique** pour partir d'un état connu.

**Au début de la présentation**, démarrer la simulation Wokwi : l'ESP32 génère sa clé et envoie sa demande d'enrôlement pendant qu'on présente. Sa connexion est lente (poignée de main TLS émulée), elle doit être prête quand la démonstration commence.

1. **Connexion.**
   - Montrer : connexion avec le compte exploitant.
   - Expliquer : le jeton JWT (8 h) est rangé dans le stockage chiffré du téléphone (SecureStore), jamais dans SQLite ; le mot de passe est haché en argon2id côté API, lent par choix, et les tentatives sont limitées. Deux rôles, lecteur et exploitant, vérifiés par l'API et pas seulement masqués dans l'app.

2. **Acceptation de l'enrôlement.**
   - Montrer : écran **Objets** : la demande de l'ESP32 attend. Comparer l'empreinte affichée dans l'app avec celle du moniteur série de Wokwi, accepter (durée « 24 h »). L'objet passe « En ligne ».
   - Expliquer : l'objet n'a pas de mot de passe ([D027](journal/decisions/D027-certificat-objet-et-enrolement.md)). Il a généré sa clé au démarrage et envoyé une demande de certificat, sans clé privée. Comparer l'empreinte, c'est vérifier que la demande vient bien de cet objet. L'API signe le certificat ([D035](journal/decisions/D035-signature-des-certificats-par-l-api.md)) et inscrit l'objet dans les droits du broker, qui exige ce certificat (TLS mutuel).

3. **Supervision (lire et afficher une grandeur).**
   - Montrer : production, ensoleillement, batterie et répartition en direct ; bouger le curseur d'ensoleillement dans Wokwi, l'app suit en quelques secondes.
   - Expliquer : le chemin d'une mesure, de l'ESP32 au broker en MQTT, puis à l'API qui l'enregistre, puis à l'app en REST. Pourquoi MQTT plutôt que BLE ou HTTP ([D006](journal/decisions/D006-protocole-mqtt.md)) : la portée d'un parc, et le Last Will et le retained qu'on verra plus loin. L'app est prévenue d'un changement par un flux d'événements (SSE) et relit alors la donnée : 289 ms mesurées, pour moins de 2 s exigées ([D037](journal/decisions/D037-flux-evenements-sse.md)).

4. **Historique.**
   - Montrer : toucher la courbe, changer de période (1 h, 24 h, 7 jours).
   - Expliquer : PostgreSQL avec TimescaleDB ([D009](journal/decisions/D009-base-timescaledb.md)) : une seule base pour le relationnel et les séries temporelles, environ 190 000 mesures par jour, découpées par jour, gardées 30 jours, et agrégées à la demande (minute, quart d'heure, heure).

5. **Carte et vue 3D.**
   - Montrer : le plan des 20 panneaux colorés selon leur état, la fiche d'un panneau ; passer en 3D, toucher la batterie ou le poste réseau.
   - Expliquer : un panneau est en alerte quand il produit moins de 70 % de ce que le soleil devrait donner (ensoleillement × puissance / 1 000) pendant une minute, et l'alerte ne se ferme qu'à 80 % : l'écart évite qu'elle clignote. Le plan est dessiné en SVG, sans clé Google ; la 3D est en React Three Fiber, un bonus réalisé après le socle ([D013](journal/decisions/D013-vue-3d-bonus.md)), et les flux montrent où part l'énergie.

6. **Ajouter un panneau.**
   - Montrer : « Ajouter un panneau », scanner le QR code `solar:panel:P21` ; il apparaît à la position du téléphone.
   - Expliquer : l'inventaire ([D020](journal/decisions/D020-inventaire-des-panneaux.md)) : un panneau inconnu qui publie est créé tout seul « à positionner », et l'exploitant le place avec le GPS du téléphone, debout devant lui. Pas de saisie de coordonnées à la main.

7. **Pilotage : consigne appliquée (communication avec l'objet).**
   - Montrer : mode manuel, 70 % vers la batterie, confirmer : « En attente », puis « Consigne appliquée ».
   - Expliquer : la boucle aller-retour ([D003](journal/decisions/D003-pilotage-batterie-reseau.md)). L'API vérifie le rôle et publie la consigne en **retained** : le broker la garde, et un objet qui redémarre la retrouve. L'objet répond par ce qu'il a **réellement** appliqué ; l'app n'affiche « appliquée » qu'à ce moment-là. Sans réponse en 30 s, une alerte s'ouvre.

8. **Consigne refusée.**
   - Montrer : batterie pleine (le temps est accéléré : une seconde vaut une minute), l'objet refuse la charge et l'app affiche la raison.
   - Expliquer : la double validation. L'API valide le format, mais c'est l'objet qui applique les limites physiques (charge maximale de 3 000 W, batterie pleine, plancher de 20 % en restitution, [D004](journal/decisions/D004-mode-restitution.md)) : la sécurité reste sur le terrain, même si l'app ou l'API se trompent.

9. **Alertes et objet hors ligne (alerter au seuil).**
   - Montrer : les alertes actives ; arrêter Wokwi : « Hors ligne » en quelques secondes, alerte critique et notification si l'app est en arrière-plan ; relancer Wokwi, l'alerte se ferme.
   - Expliquer : le **Last Will** de MQTT : le broker annonce lui-même la disparition de l'objet, 2,2 à 3,9 s mesurées, contre plus de 60 s en attendant le silence. Pas de notification quand l'app est ouverte, l'alerte y est déjà visible ([D033](journal/decisions/D033-regles-envoi-notifications-alerte.md)), et chaque téléphone retient ce qu'il a déjà lu ([D034](journal/decisions/D034-alertes-lues-par-telephone.md)).

10. **Mode avion.**
    - Montrer : activer le mode avion du téléphone : l'app garde les dernières données, affiche leur heure et désactive le pilotage.
    - Expliquer : chaque réponse de l'API est copiée dans SQLite et les écrans lisent d'abord cette copie ([D014](journal/decisions/D014-stockage-local-sqlite.md)). Le pilotage est désactivé parce qu'une consigne envoyée sur des données périmées serait dangereuse.

11. **Révocation (pour finir).**
    - Montrer : écran **Objets**, révoquer le certificat de l'ESP32 et confirmer : l'objet passe hors ligne.
    - Expliquer : la révocation est appliquée par le broker, pas par l'objet : le certificat entre dans la liste de révocation et l'objet perd ses droits immédiatement. C'est la dernière étape, car l'objet devra ensuite s'enrôler à nouveau.

## 3. Questions

Dernière diapo : les limites et les améliorations de la synthèse, pour ouvrir la discussion.

## Si quelque chose ne marche pas

- **L'enrôlement n'arrive pas à temps** : le simulateur joue l'objet du site (`SIMULATE_DEVICE=true` sur le VPS) ; il s'enrôle de la même façon, en quelques secondes, et tout le tour reste faisable, sans les composants Wokwi.
- **Pas de réseau ou serveur indisponible** : APK de démonstration (source `mock`), qui propose à la connexion les scénarios « Fonctionnement normal », « Batterie pleine », « Objet hors ligne » et « Téléphone hors ligne ».
- **Tout lâche** : vidéo de la démonstration enregistrée pendant la répétition (`scrcpy --record demo.mp4`), commentée en direct.
- **La notification n'arrive pas** : montrer l'alerte dans l'écran Alertes.

## Répétition

| Date | Conditions | Incidents | Correctifs |
|---|---|---|---|
| À compléter | Téléphone en 4G, VPS, scrcpy | | |
