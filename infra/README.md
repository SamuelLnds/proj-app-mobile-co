# Infrastructure de développement

Services du Docker Compose (`infra/docker-compose.yml`), lancés depuis la racine du dépôt.

| Service | Rôle                                                                                       | Port sur la machine                                    | Préparation                                 |
| ------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------- |
| `db`    | PostgreSQL + TimescaleDB                                                                   | `DB_PORT` (5432)                                       | copier `infra/.env.example` en `infra/.env` |
| `mqtt`  | Broker Mosquitto ([D023](../docs/journal/decisions/D023-broker-mosquitto-auto-heberge.md)) | `127.0.0.1:MQTT_PORT` (1883), `MQTTS_PORT` (8883, TLS) | `pnpm mqtt:setup`                           |

`pnpm dev` démarre `db` et `mqtt`, puis l'API et le simulateur. Le fichier `infra/.env` n'est jamais versionné.

## Broker : deux écoutes, deux authentifications

| Écoute              | Clients                  | Authentification                                                                                                                   | Droits                                                     |
| ------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 1883, sur 127.0.0.1 | `api`, `simulator`       | Identifiant et mot de passe (`mosquitto/generated/passwd`)                                                                         | `mosquitto/config/acl`                                     |
| 8883, TLS, exposée  | Objets (`device-site01`) | Certificat client signé par l'autorité des objets, non expiré, absent de la liste de révocation ; le nom commun sert d'identifiant | `mosquitto/devices/acl`, écrite par l'API, vide par défaut |

Dossiers produits par `pnpm mqtt:setup`, tous ignorés par Git :

| Dossier                | Contenu                                                                                             | Monté dans le broker      |
| ---------------------- | --------------------------------------------------------------------------------------------------- | ------------------------- |
| `mosquitto/generated/` | Mots de passe hachés, autorité et certificat du serveur, certificat public de l'autorité des objets | Oui, en lecture seule     |
| `mosquitto/devices/`   | ACL des objets et liste de révocation (`crl.pem`), écrites par l'API                                | Oui, en lecture seule     |
| `mosquitto/device-ca/` | **Clé de l'autorité des objets** et base OpenSSL (`index.txt`, `serial`, `crlnumber`)               | **Non** : réservé à l'API |

Après une modification de `mosquitto/devices/`, `pnpm mqtt:reload` fait relire les deux fichiers au broker (`SIGHUP`, sans couper les clients). `pnpm mqtt:check-devices` vérifie sur le broker démarré les refus (sans certificat, expiré, autre autorité, révoqué) et les droits d'un certificat valide, puis restaure les fichiers.

Problèmes connus :

- `per_listener_settings` est déprécié dans Mosquitto 2.1 et sera retiré en 3.0 : le broker l'indique au démarrage. Il reste nécessaire ici pour avoir un mot de passe sur 1883 et un certificat sur 8883 ; à revoir si l'image passe en 3.0.
- Une liste de révocation expirée ferait refuser **tous** les objets : elle est générée pour 825 jours et regénérée à chaque révocation.
- Une liste de révocation **illisible** empêche le broker de démarrer (il redémarre en boucle, journal « Unable to load certificate revocation file »). L'API écrit l'étiquette PEM `X509 CRL` attendue par OpenSSL ; en cas de doute, recopier `mosquitto/device-ca/crl.pem` (liste vide valide) dans `mosquitto/devices/crl.pem` puis redémarrer le broker.
- Depuis #81, l'API **regénère `mosquitto/devices/` à son démarrage et à chaque décision** à partir de la base ([D035](../docs/journal/decisions/D035-signature-des-certificats-par-l-api.md)) : une modification à la main de l'ACL des objets est écrasée.

## Alertes sur le téléphone

Les alertes `warning` et `critical` arrivent app fermée par le **push Expo** (Firebase Cloud Messaging sur Android, [D030](../docs/journal/decisions/D030-notifications-push-expo-et-locales.md)) : aucun service d'infrastructure n'est nécessaire, l'API envoie directement au service Expo. La configuration Firebase se fait une seule fois par le développeur, voir [`apps/mobile/README.md`](../apps/mobile/README.md). La variable facultative `EXPO_ACCESS_TOKEN` de `apps/api/.env` renforce la sécurité du compte Expo.

## Relier l'ESP32 de Wokwi au broker (tunnel bore)

L'ESP32 simulé par Wokwi (offre gratuite) ne joint que des services accessibles depuis Internet. Tant que le VPS n'existe pas, on expose le port TLS du broker avec un tunnel TCP **bore** ([D031](../docs/journal/decisions/D031-tunnel-bore-pour-wokwi.md)). Le chiffrement reste celui du broker : bore ne transporte que du trafic TLS.

1. **Installer bore** : télécharger l'archive de votre système sur la [page des releases officielles](https://github.com/ekzhang/bore/releases) (par exemple `bore-v0.6.0-x86_64-pc-windows-msvc.zip`), extraire `bore` (ou `bore.exe`) et le placer dans un dossier du `PATH`.
2. **Autoriser le nom du tunnel** : dans `infra/.env`, `MQTT_TLS_HOSTS=localhost,bore.pub`, puis `pnpm mqtt:setup` et `docker compose -f infra/docker-compose.yml up -d --force-recreate mqtt`. Une seule fois : le certificat du broker doit contenir `bore.pub`, sinon l'ESP32 le refuse.
3. **Lancer le tunnel** (broker démarré, port `MQTTS_PORT`, 8883 par défaut) : `bore local 8883 --to bore.pub`. bore affiche `listening at bore.pub:<port>`. Le port est attribué au hasard ; `--port <port>` en demande un précis s'il est libre (utile pour ne pas recompiler à chaque fois). Laisser le terminal ouvert : fermer le tunnel coupe l'objet.
4. **Reporter le port** dans le firmware : `pnpm firmware:secrets --host bore.pub --port <port>` (génère `firmware/site-device/include/secrets.h`, voir le [README du firmware](../firmware/site-device/README.md)), puis `python -m platformio run` dans `firmware/site-device` (la commande `pio` n'est souvent pas dans le `PATH`).
5. **Vérifier depuis l'extérieur** : l'écoute 8883 exige un certificat client signé par l'autorité des objets ([D027](../docs/journal/decisions/D027-certificat-objet-et-enrolement.md)). Un client sans certificat est refusé : `mosquitto_sub -h bore.pub -p <port> --cafile infra/mosquitto/generated/ca.crt -t "solar/SITE01/status"` échoue pendant la négociation TLS. Les vérifications complètes se font en local avec `pnpm mqtt:check-devices`.

À savoir :

- **Un seul émetteur pour le site** : quand l'ESP32 est connecté, ne pas lancer le simulateur en mode objet du site (`SIMULATE_DEVICE=true`), sinon deux objets publient les mesures de `SITE01`.
- Tant que le tunnel est ouvert, le port est joignable par n'importe qui sur Internet : il n'accepte que les certificats d'objet signés par le projet. Fermer le tunnel (Ctrl+C) dès que la démonstration est finie.
- **L'ESP32 n'a pas de mot de passe** : il demande son certificat à l'API par un **second tunnel** (`bore local 3000 --to bore.pub`), dont l'adresse est passée à `pnpm firmware:secrets --api-url` (#83). Ce tunnel expose l'API en HTTP : la demande et le certificat sont publics, mais fermer aussi ce tunnel après la démonstration.
- Si le tunnel est instable, le repli est la passerelle privée de Wokwi (abonnement Hobby) ou un vrai ESP32 ; le noter alors dans le journal.

## Déploiement sur le VPS (#54)

Hébergement de démonstration ([D028](../docs/journal/decisions/D028-hebergement-vps.md)) : `samuel-landais.angers.mds-project.fr`, Debian 12 en conteneur LXC. La base et le broker tournent dans Docker Compose ; l'API tourne **sur la machine**, sous systemd, dans le dépôt cloné en `/opt/solar` : même arborescence qu'en développement, donc chemins de l'autorité des objets et rechargement du broker par défaut. Caddy, installé sur la machine, fait le HTTPS.

| Fichier                       | Rôle                                                                                                    | Copié dans             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------- |
| `docker-compose.vps.yml`      | Surcharge : la base n'est publiée que sur 127.0.0.1                                                     | (utilisé sur place)    |
| `vps/Caddyfile`               | Proxy HTTPS vers 127.0.0.1:3000, certificat Let's Encrypt RSA 2048 par le défi TLS-ALPN (port 80 fermé) | `/etc/caddy/Caddyfile` |
| `vps/solar-api.service`       | API, compte `solar` (groupe `docker` pour recharger le broker)                                          | `/etc/systemd/system/` |
| `vps/solar-simulator.service` | Simulateur des panneaux, démarré à la main pendant la démonstration                                     | `/etc/systemd/system/` |

### Préparation du serveur (une fois)

1. **SSH** : clé uniquement, dans `/etc/ssh/sshd_config.d/10-solar-hardening.conf` (`PasswordAuthentication no`, `KbdInteractiveAuthentication no`, `PermitRootLogin prohibit-password`, `MaxAuthTries 3`), puis `sshd -t && systemctl reload ssh`. Tester une nouvelle connexion par clé avant de fermer la session ouverte.
2. **Paquets** : Docker et le greffon compose (dépôt officiel Docker), `unattended-upgrades` (mises à jour de sécurité automatiques), Node.js 22 (dépôt NodeSource) puis `corepack enable`, `git`, `build-essential`, Caddy (dépôt officiel Caddy).
3. **Pare-feu** : table nftables `inet solar_filter` (`/etc/nftables.d/solar-filter.nft`), entrée refusée sauf 22, 443 et 8081 (broker TLS, voir plus bas), chargée au démarrage par un service `solar-firewall`. Appliquer avec un retour arrière programmé (`sleep 120; nft delete table inet solar_filter` en arrière-plan), vérifier une nouvelle connexion SSH, puis annuler le retour arrière. **Docker publie ses ports hors de cette table** : ne jamais publier 1883, 3000 ou 5432 ailleurs que sur 127.0.0.1.
4. **Compte et dépôt** : `useradd --system --create-home --shell /usr/sbin/nologin solar`, `usermod -aG docker solar`, dépôt cloné par `solar` dans `/opt/solar`, puis `pnpm install --frozen-lockfile --filter api... --filter simulator...`.

### Déploiement

Toutes les commandes en `root` dans `/opt/solar`, celles du dépôt exécutées par le compte `solar` (`runuser -u solar -- …`).

1. **Secrets**, générés sur place et jamais affichés (`openssl rand`, fichiers en `0600` appartenant à `solar`) : `infra/.env` (mots de passe de la base et des clients MQTT, `MQTT_TLS_HOSTS=localhost,<domaine>`, `MQTTS_PORT=8081`), `apps/api/.env` (`NODE_ENV=production`, `TRUST_PROXY=true`, `DATABASE_URL` vers `127.0.0.1:5432`, `JWT_SECRET`, mot de passe MQTT de `api`, mots de passe du seed) et `tools/simulator/.env` (mot de passe MQTT de `simulator`).
2. **Broker** : `node infra/mosquitto/setup.mjs`, puis `chown -R solar:solar infra/mosquitto`.
3. **Base et broker** : dans `infra/`, `docker compose -f docker-compose.yml -f docker-compose.vps.yml up -d`.
4. **Migrations et seed** : dans `apps/api/`, `node_modules/.bin/tsx --env-file=.env src/db/migrate.ts`, puis `src/db/seed.ts`.
5. **API** : copier `infra/vps/solar-api.service` et `solar-simulator.service` dans `/etc/systemd/system/`, `systemctl daemon-reload && systemctl enable --now solar-api`. Le journal (`journalctl -u solar-api`) doit afficher « ACL des objets et liste de révocation du broker à jour ».
6. **HTTPS** : copier `infra/vps/Caddyfile` dans `/etc/caddy/Caddyfile`, déclarer le domaine dans `/etc/systemd/system/caddy.service.d/solar.conf` (`[Service]` puis `Environment=SOLAR_DOMAIN=<domaine>`), puis `systemctl daemon-reload && systemctl restart caddy`.
7. **Vérifier** : `curl https://<domaine>/v1/health` renvoie 200 depuis un autre réseau.

**Certificat RSA de Caddy** ([D040](../docs/journal/decisions/D040-connexion-https-conservee-et-certificat-rsa.md)). Le `Caddyfile` demande un certificat RSA 2048 (`key_type rsa2048` dans le bloc `tls`) : l'ESP32 émulé par Wokwi vérifie une chaîne RSA en une fraction de seconde, alors qu'une chaîne ECDSA (P-384, `YE2`) lui prenait de 34 à plus de 60 s. La chaîne obtenue est feuille RSA 2048, `YR1`, `Root YR` ; elle se vérifie avec `infra/mosquitto/letsencrypt-roots.pem` (ISRG Root X1 et X2), donc le firmware n'a rien à changer. Changer `key_type` ne suffit pas, car Caddy garde le certificat déjà obtenu et ne le renouvelle qu'à l'approche de son expiration. Pour passer un serveur existant à RSA :

1. Mettre à jour `/etc/caddy/Caddyfile` avec celui du dépôt (ligne `key_type rsa2048`).
2. **Mettre de côté** l'ancien certificat, sans le supprimer : `mv /var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/<domaine> /root/<domaine>.ecdsa.bak` (le dossier exact se trouve avec `ls /var/lib/caddy/.local/share/caddy/certificates/`).
3. **Redémarrer** Caddy : `systemctl restart caddy`. Un simple rechargement (`systemctl reload caddy`) ne suffit pas, il ne demande pas de nouveau certificat. Le nouveau est obtenu au démarrage par le défi TLS-ALPN (`journalctl -u caddy` : « certificate obtained successfully »). Let's Encrypt limite le nombre de certificats par domaine : ne pas répéter l'opération sans nécessité.
4. **Vérifier** : `openssl s_client -connect <domaine>:443 -servername <domaine> </dev/null 2>/dev/null | grep -E "Server public key|Peer signature type|Verification"` doit afficher `Server public key is 2048 bit` et un type de signature RSA ; `openssl s_client … -showcerts` montre la chaîne feuille, `YR1`, `Root YR`.

**Simulateur sur le VPS.** Les panneaux suivent l'ensoleillement mesuré par l'objet du site : sans objet connecté, ils ne publient rien. Deux modes, dans `tools/simulator/.env` du serveur, puis `systemctl restart solar-simulator` :

- **Sans ESP32** : `SIMULATE_DEVICE=true` et `DEVICE_MQTT_URL=mqtts://localhost:8081`. Le simulateur joue aussi l'objet du site : il s'enrôle comme l'ESP32. L'empreinte s'affiche dans `journalctl -u solar-simulator -f` ; elle est à comparer puis à accepter dans l'app. Chaque redémarrage crée une nouvelle demande.
- **Avec l'ESP32 de Wokwi** : `SIMULATE_DEVICE=false`, sinon deux objets publieraient les mesures de `SITE01`.

Mise à jour : `runuser -u solar -- git pull`, `pnpm install --frozen-lockfile --filter api... --filter simulator...`, migrations, puis `systemctl restart solar-api`.

Les mots de passe des comptes de démonstration sont dans `apps/api/.env` du serveur, lisible seulement par `root` et `solar`. Pour les lire, se connecter au serveur soi-même.

**Broker TLS sur 8081** : le réseau de l'hébergeur ne laisse entrer que certains ports (relevé du 15 décembre, de 1 à 10000 : 20, 21, 53, 81, 110, 143, 443, 465, 587, 993, 995, 5804, 8080 et 8081) ; 8883 n'en fait pas partie. Sur le VPS, le broker est donc publié sur 8081 (`MQTTS_PORT=8081`, l'écoute TLS mutuel du conteneur reste 8883) et l'ESP32 s'y connecte directement. Secrets du firmware : voir la variante « VPS » du [README du firmware](../firmware/site-device/README.md).
