# ETHDispatchLeaf

> Le leaf est écrit et testé : 72 tests sur une base PostGIS (section 11). Faster (VTC à Dakar) est son premier projet ; un test de livraison de repas garde le leaf générique.

Le côté chauffeur d'une app de VTC ou de livraison : qui peut rouler, où il est, à qui proposer une mission, le suivi de la mission jusqu'au dépôt, et l'argent liquide qu'il encaisse. Le client commande dans l'app du projet ; le chauffeur (ou le livreur : le leaf ne fait pas la différence) reçoit l'offre, l'accepte et suit la mission dans l'app chauffeur ; le staff voit tout sur la carte du back-office.

Une mission, c'est aller à un point de prise en charge, y faire quelque chose, aller à un point de dépôt, y faire quelque chose. Une course de VTC et une livraison de repas ont cette forme, comme chez Uber, dont la même plateforme sert les courses et Uber Eats.

Le leaf apporte :

- **les chauffeurs** : leur validation par le staff, leurs véhicules, leurs documents avec date d'expiration, et leur état (`offline`, `available`, `on_mission`) avec les règles pour passer disponible ;
- **les positions** : une ligne par chauffeur en PostGIS, la route d'envoi, le passage hors ligne d'un chauffeur qui n'envoie plus rien ;
- **les missions** : une machine à états avec ses acteurs, l'arrivée vérifiée par la distance, l'historique, la trace du trajet, les missions programmées ;
- **le dispatch** : les candidats cherchés en base, les offres qui expirent, une tâche chaque seconde sous `runExclusive`, qui reprend après un redémarrage ;
- **la garantie** : une mission n'a qu'un chauffeur, un chauffeur n'a qu'une mission et qu'une offre en cours, par verrous et index uniques, même avec deux acceptations simultanées ;
- **le registre de chaque chauffeur** : le liquide encaissé, sa part, ses règlements, le plafond de dette ;
- **les routes de l'app chauffeur**, la même pour tous les projets (section 7) ;
- **le temps réel** par Reactive : offres, statuts, position du chauffeur vers le client ;
- **le back-office** : les collections Drivers, Vehicles, Documents, Missions, Offers et Ledger, la page **Live Map** et les actions du staff ;
- **les messages** par le `notify` du projet.

Le projet garde :

- **ses tables** : il étend les modèles de base du leaf (section 2). La course de Faster est une mission, la livraison d'une commande aussi ;
- **ce qu'on transporte et pour qui** : le passager et son devis, la commande et son restaurant. Ce sont les colonnes qu'il ajoute à sa mission ;
- **les prix, et la part du chauffeur** : il les écrit sur la mission à sa création (section 6) ;
- **les routes de l'app client** : créer, suivre, annuler une mission. Elles appellent les services du leaf (section 7) ;
- **ses propres règles** de disponibilité et de choix des chauffeurs, par `canGoOnline`, `canReceive` et `rank` ;
- **le texte des messages** : `notify` reçoit l'événement et choisit le push, le SMS, la langue.

---

## 1. Brancher le leaf

### Prérequis

- **PostGIS** : `CREATE EXTENSION postgis` sur la base. Les positions et les points de la mission sont des `geography(Point, 4326)`.
- **Reactive** activé dans `Config.ts` : le leaf envoie les offres et les statuts par socket.
- **ETHMediaLeaf** pour les documents des chauffeurs (permis, carte grise…), en fichiers privés.

### Config.ts

L'ordre des clés ne compte pas : le leaf déclare son back-office pendant son `run`, et relie les comptes du projet pendant son `afterRun`, quand toutes les collections existent.

```ts
import ETHDispatchLeaf from 'etherial/leafs/ETHDispatchLeaf/app'
import { dispatchConfig } from './dispatch'

export default {
    // ...
    eth_dispatch_leaf: {
        module: ETHDispatchLeaf,
        config: dispatchConfig,
    },
    eth_admin_leaf: { /* ... */ },
}
```

### src/dispatch.ts

```ts
import type { ETHDispatchLeafConfig } from 'etherial/leafs/ETHDispatchLeaf/app'

export const dispatchConfig: ETHDispatchLeafConfig = {
    currency: 'XOF',
    models: { Mission: 'Ride' },
    vehicleTypes: [
        { key: 'eco', label: 'Eco' },
        { key: 'confort', label: 'Confort' },
        { key: 'van', label: 'Van' },
    ],
    documents: [
        { key: 'license', label: 'Permis de conduire', expires: true },
        { key: 'registration', label: 'Carte grise', expires: true, perVehicle: true },
        { key: 'insurance', label: 'Assurance', expires: true, perVehicle: true },
    ],
    search: { radiusMeters: 6000, candidates: 5, offerSeconds: 12, timeoutSeconds: 60 },
    arrival: { pickupMeters: 150, dropoff: false },
    ledger: { debtLimit: 5000 },
    canGoOnline: async (driver, { appVersion }) => (isOutdated(appVersion) ? 'Mettez l\'app à jour.' : null),
    rank: async (candidates, mission) => sortByDrivingTime(candidates, mission.pickup),
    // Les messages d'un changement de statut, écrits dans le même commit que lui.
    onTransition: ({ notices, transaction }) => Outbox.record(notices, transaction),
    notify: async (notice) => {
        // Ceux d'un changement de statut sont déjà dans l'outbox (ils portent `transition`).
        if (!notice.transition) await Outbox.record([notice])
        Outbox.kick()
    },
}
```

---

## 2. Les tables

Le leaf fournit neuf modèles de base, sans `@Table`. Le projet les étend, choisit le nom des tables et ajoute ses clés étrangères et ses associations, comme pour ETHBookingLeaf :

| Base | Table habituelle | Ce que le projet ajoute |
|---|---|---|
| `BaseDriver` | `drivers` | la FK `user_id` (le compte) et son association ; ce qui lui est propre (code de parrainage…) |
| `BaseDriverVehicle` | `driver_vehicles` | la FK `driver_id` |
| `BaseDriverDocument` | `driver_documents` | les FK `driver_id`, `vehicle_id` (document d'un véhicule) et celle du fichier (ETHMediaLeaf) |
| `BaseDriverLocation` | `driver_locations` | la FK `driver_id`, qui est aussi sa clé primaire : une ligne par chauffeur |
| `BaseMission` | `missions`, ou `rides`, `deliveries` | les FK `user_id` (le client) et `driver_id` ; ce qu'on transporte (`quote_id`, `order_id`…) et leurs associations |
| `BaseMissionStatusHistory` | `mission_status_history` | la FK `mission_id` |
| `BaseMissionOffer` | `mission_offers` | les FK `mission_id` et `driver_id` |
| `BaseMissionRoutePoint` | `mission_route_points` | la FK `mission_id` |
| `BaseDriverLedgerEntry` | `driver_ledger_entries` | les FK `driver_id` et `mission_id` |

Les noms de modèle par défaut sont `Driver`, `DriverVehicle`, `DriverDocument`, `DriverLocation`, `Mission`, `MissionStatusHistory`, `MissionOffer`, `MissionRoutePoint` et `DriverLedgerEntry`. L'option `models` en change : Faster appelle sa mission `Ride`. Il en manque un au démarrage : le serveur s'arrête avec son nom.

**Les associations.** Le leaf déclare lui-même les liens dont le back-office a besoin, sans contrainte en base : `driver.user`, `driver.active_vehicle`, `driver.vehicles`, `driver.documents`, `driver.ledger_entries`, `driver.missions`, `vehicle.driver`, `document.driver`, `document.vehicle`, `document.media`, `mission.driver`, `mission.user`, `mission.offers`, `mission.history`, `offer.mission`, `offer.driver`, `entry.driver`, `entry.mission`. Un lien que le projet a déjà déclaré sous le même nom est gardé. Le compte est le modèle `User`, ou celui d'`admin.users.model`.

### Ce que contient une mission

- **le statut** (section 4), `scheduled_at` (vide pour une mission immédiate) et `driver_id` (rempli à l'acceptation, ou par le staff sur une mission programmée) ;
- **les deux points** : `pickup` et `dropoff` (`geography`), avec `pickup_address`, `dropoff_address` et une note pour chacun (« portail bleu », « code 1234 ») ;
- **le type de véhicule** demandé, `vehicle_type` (vide : tous) ;
- **l'argent** : `cash_to_collect` (ce que le chauffeur encaisse au dépôt), `cash_to_pay` (ce qu'il paie à la prise en charge, 0 par défaut) et `driver_earning` (sa part). Section 6 ;
- **l'annulation** : `cancelled_by` (`client`, `driver`, `support`, `system`) et `cancel_reason` (`no_show`, `driver_late`, `safety`, `other`, ou une valeur du projet) ;
- **les dates** : `accepted_at`, `arrived_at_pickup_at`, `picked_up_at`, `arrived_at_dropoff_at`, `completed_at`, `cancelled_at`.

### Les index obligatoires

Le leaf les reconnaît par leur nom dans l'erreur Postgres, comme ETHBookingLeaf :

```ts
// sur les missions : un chauffeur n'a qu'une mission en cours
{ name: 'missions_one_active_per_driver', unique: true, fields: ['driver_id'],
  where: { status: ['en_route_to_pickup', 'at_pickup', 'en_route_to_dropoff', 'at_dropoff'] } }

// sur les offres : une seule offre en cours par chauffeur, et une seule offre par chauffeur et par recherche
// (une relance « Réessayer » peut redemander aux chauffeurs de la recherche d'avant)
{ name: 'mission_offers_one_pending_per_driver', unique: true, fields: ['driver_id'], where: { status: 'pending' } }
{ name: 'mission_offers_once_per_search', unique: true, fields: ['mission_id', 'driver_id', 'search_started_at'] }

// sur le registre : une mission n'écrit chaque type de ligne qu'une fois
{ name: 'driver_ledger_entries_once', unique: true, fields: ['mission_id', 'type'], where: { mission_id: { [Op.ne]: null } } }
```

Plus un index GiST sur `driver_locations.position`, et un sur `missions.status`.

Les montants sont des entiers dans la plus petite unité de la devise : 2 500 FCFA s'écrit `2500`, 12,50 € s'écrit `1250`.

---

## 3. Les options

| Option | Par défaut | Rôle |
|---|---|---|
| `currency` | obligatoire | La devise du registre et des montants de mission : `XOF`, `EUR`. |
| `models` | voir section 2 | Les noms des modèles du projet. |
| `vehicleTypes` | `[]` | `{ key, label }`. Les types que le staff choisit pour un véhicule et que le projet demande sur une mission. Vide : pas de tri par type. |
| `documents` | `[]` | `{ key, label, expires?, perVehicle? }`. Les documents requis pour passer disponible : un approuvé et pas expiré de chaque, pour le chauffeur ou pour son véhicule actif. |
| `search` | voir ci-dessous | La recherche de chauffeur (section 5). |
| `scheduled` | `{ searchBeforeMinutes: 20, startBeforeMinutes: 45 }` | Une mission programmée sans chauffeur part en recherche `searchBeforeMinutes` avant l'heure. Son chauffeur attribué peut la démarrer `startBeforeMinutes` avant. |
| `arrival` | `{ pickupMeters: 150, dropoffMeters: 150, dropoff: true, waitMinutes: 5 }` | L'arrivée n'est acceptée qu'à cette distance du point. `dropoff: false` saute `at_dropoff` : un passager descend sans qu'on l'attende. `waitMinutes` : l'attente avant de pouvoir déclarer le client absent. |
| `location` | `{ freshSeconds: 30, offlineAfterMinutes: 5 }` | Une position plus vieille que `freshSeconds` ne compte pas. Un chauffeur `available` muet depuis `offlineAfterMinutes` repasse `offline`. |
| `ledger` | `{}` | `{ debtLimit? }`. Au-delà de cette dette, le chauffeur ne peut plus passer disponible (section 6). Sans `debtLimit` (ou `null`), pas de plafond. Une fonction `() => number \| null` (async possible) est relue à chaque contrôle : le plafond peut vivre dans un réglage du back-office. Si elle échoue, pas de plafond, et une ligne dans le log. |
| `canGoOnline` | aucun | `(driver, { appVersion }) => string \| null`. Pourquoi ce chauffeur ne peut pas passer disponible, en une phrase pour lui, ou `null`. S'ajoute aux règles du leaf. |
| `canReceive` | aucun | `(driver, mission) => boolean`. Écarte un candidat après la requête (un livreur à vélo trop loin pour ce restaurant). |
| `rank` | par distance | `(candidates, mission) => candidates`. Classe les candidats. Faster les classe par temps de trajet réel. |
| `onTransition` | aucun | `({ mission, from, to, actor, reason, transaction, notices }) => …`. Tourne **dans** la transaction du changement de statut : le projet y écrit ses lignes (outbox, commande livrée…). Une erreur annule le changement. `notices` : les messages que `notify` recevra après le commit pour ce changement, déjà construits. |
| `notify` | aucun | `(notice) => …`, avec `notice` : `{ kind, to, user_id, mission?, driver?, offer?, data?, transition? }`. Prévient le client ou le chauffeur (section 8). Tourne en arrière-plan après le commit : son échec ne fait jamais échouer le changement. |
| `hiddenFields` | `{}` | `{ client?, driver?, offer? }` : les colonnes du projet qu'une mission ne montre pas à ce public. `client` : ce que reçoit le client (socket) ; `driver` : le chauffeur de la mission (instantané, historique, socket) ; `offer` : en plus de `driver`, ce qu'un chauffeur voit d'une mission qu'on lui propose. Faster cache au client la commission (`platform_fee`, `driver_earning`) et au chauffeur le téléphone du passager tant qu'il n'a pas accepté. |
| `task` | `true` | `false` : ce processus ne fait pas tourner la tâche du dispatch (un script, un worker qui la fait tourner ailleurs). |
| `routes` | `true` | `false` : les routes de l'app chauffeur ne sont pas montées ; le projet écrit les siennes sur les services. |
| `admin` | — | `{ group?, extend?, collections?, users?, translate? }`. Le groupe du menu (`Dispatch`), une fonction qui modifie une collection avant sa déclaration, les noms des collections, les comptes (`{ model, collection, displayField, secondaryField }`, par défaut `User`, `users`, `email`) et la traduction du back-office (section 9). |

`search` : `radiusMeters` (6 000), `candidates` (5), `offerSeconds` (12), `timeoutSeconds` (60), `parallel` (1 : nombre de chauffeurs sollicités en même temps pour une mission).

**`timeoutSeconds`** compte depuis le début de la recherche (`search_started_at`), relancée comprise. Une offre en cours n'est pas coupée : la recherche s'arrête avec elle. Et un chauffeur qui passe disponible pendant la recherche la reçoit : elle dure tout son temps, même sans candidat au départ.

**Messages garantis.** `notify` part une fois, sans nouvel essai, comme dans ETHBookingLeaf. Un projet qui veut qu'un message ne se perde jamais écrit les `notices` reçues par `onTransition` dans son outbox, dans la même transaction, et les envoie lui-même. Ce sont les mêmes objets que `notify` reçoit ensuite : ils portent `transition` (`{ from, to, actor }`), et `notify` les saute. Les autres messages (offres, documents, validation, plafond de dette) n'ont pas de changement de statut : `notify` les écrit dans l'outbox à leur arrivée. C'est le choix de Faster.

---

## 4. Les missions et leurs statuts

| Statut | Faster | Livraison de repas |
|---|---|---|
| `scheduled` | Réservation | Repas en préparation |
| `searching` | Recherche d'un chauffeur | Recherche d'un livreur |
| `en_route_to_pickup` | Chauffeur en route | Livreur en route vers le restaurant |
| `at_pickup` | Chauffeur arrivé | Livreur au restaurant |
| `en_route_to_dropoff` | Passager à bord | Repas récupéré, en route |
| `at_dropoff` | Sauté (`arrival.dropoff: false`) | Devant chez le client |
| `completed` | Terminée | Livrée |
| `cancelled` | Annulée | Annulée |
| `no_driver` | Sans chauffeur | Sans livreur |

### Qui peut faire quoi

| Transition | Qui | Règle |
|---|---|---|
| `scheduled → searching` | Tâche, support | Pas de chauffeur attribué `searchBeforeMinutes` avant l'heure. |
| `scheduled → en_route_to_pickup` | Chauffeur attribué | À partir de `startBeforeMinutes` avant l'heure. |
| `searching → en_route_to_pickup` | Chauffeur qui a une offre en cours | Verrou sur la mission puis sur le chauffeur ; les autres offres sont fermées. |
| `searching → no_driver` | Tâche | Après `timeoutSeconds`, ou plus aucun candidat. |
| `en_route_to_pickup → at_pickup` | Chauffeur | À moins de `pickupMeters`, d'après sa dernière position fraîche. |
| `at_pickup → en_route_to_dropoff` | Chauffeur | Passager à bord, repas récupéré. |
| `en_route_to_dropoff → at_dropoff` | Chauffeur | À moins de `dropoffMeters`. Sauté si `arrival.dropoff: false`. |
| `at_dropoff → completed` (ou `en_route_to_dropoff →`) | Chauffeur, support | Le chauffeur confirme l'encaissement ; le registre est écrit dans la même transaction. |
| `en_route_to_pickup` ou `at_pickup → searching` | Chauffeur, support | Le chauffeur se désiste : la mission repart en recherche sans lui. Le désistement reste dans l'historique. |
| `→ cancelled` | Client | Jusqu'à `at_pickup`. Le projet peut être plus strict (frais, délai) dans sa route. |
| `at_pickup` ou `at_dropoff → cancelled`, motif `no_show` | Chauffeur | Après `waitMinutes` sur place. |
| `→ cancelled` | Support | À tout moment. |
| `no_driver → searching` | Client, support | Relancer la recherche. |

Chaque changement passe par `transition(mission, to, { actor, reason, transaction })` : il verrouille la mission, vérifie la règle, écrit la mission et son historique, appelle `onTransition`, puis, après le commit, envoie le temps réel et `notify`. Une transition refusée lève une erreur 409 (`api.errors.dispatch.invalid_transition`) ; une arrivée trop loin, une 422 (`api.errors.dispatch.too_far`).

### L'état du chauffeur

`offline ⇄ available ⇄ on_mission`, séparé de sa validation par le staff (`approval` : `pending`, `approved`, `suspended`).

- Passer `available` demande : un compte `approved`, un véhicule actif approuvé, les documents de `documents` approuvés et valides, une dette sous le plafond, et `canGoOnline` sans objection. Tout est vérifié à ce moment-là. La route renvoie toutes les raisons d'un coup, pour que l'app les affiche.
- Une offre en cours n'est pas un état : elle se lit dans `mission_offers`.
- Un chauffeur `available` sans position depuis `offlineAfterMinutes` repasse `offline`. Un document qui expire, un compte suspendu ou une dette au-delà du plafond aussi, à la fin de la mission en cours.

---

## 5. Le dispatch

1. **Candidats** : en `available`, sans offre en cours, du bon type de véhicule, avec une position fraîche, dans `radiusMeters`, jamais sollicités pour cette mission. Les `candidates` plus proches à vol d'oiseau, puis `canReceive`, puis `rank`.
2. **Offre** : une ligne `mission_offers` en `pending`, qui expire après `offerSeconds`, envoyée au premier candidat (aux `parallel` premiers) par socket et par `notify` (`kind: 'offer'`).
3. **Réponse** : acceptée, l'offre passe `accepted` et la mission `en_route_to_pickup`. Refusée ou expirée, elle passe `declined` ou `expired`, et le chauffeur n'est plus sollicité pour cette mission. Les offres encore en cours d'une mission prise ou annulée passent `closed`.
4. **La tâche** : chaque seconde, un seul serveur (`runExclusive('eth_dispatch.tick')`) expire les offres, démarre la recherche des missions programmées arrivées à `searchBeforeMinutes`, envoie les offres suivantes et passe en `no_driver` les recherches trop longues. Toutes les 30 s, elle passe hors ligne les chauffeurs muets ; toutes les heures, elle prévient les chauffeurs dont un document approuvé expire dans 15 jours (`document_expiring`, une fois par document, sauf s'il est déjà remplacé). Tout est en base : après un redémarrage, elle reprend là où elle en était.

Les tests appellent `tick({ now })` avec leur propre horloge. `findCandidates`, `sendOffers`, `expireOffers`, `advanceSearches`, `startScheduled`, `offlineSilentDrivers` et `warnExpiringDocuments` sont exportés un par un. `onScheduledSearch(listener)` écoute les missions programmées dont la recherche démarre sans chauffeur : le back-office y branche son alerte au staff.

L'acceptation verrouille toujours dans le même ordre, la mission puis le chauffeur. Deux chauffeurs qui acceptent en même temps : le premier gagne, le second reçoit une 409 (`api.errors.dispatch.mission_taken`). Une offre expirée renvoie une 410 (`api.errors.dispatch.offer_expired`).

---

## 6. Le registre et l'argent liquide

Chaque mouvement d'argent entre la plateforme et un chauffeur est une ligne de `driver_ledger_entries` : type, montant signé, mission, note. Le solde est la somme des lignes, jamais un nombre écrit à la main. Positif, la plateforme doit au chauffeur. Négatif, le chauffeur doit à la plateforme.

| Type | Sens | Écrit par |
|---|---|---|
| `cash_collected` | − | Le leaf, à `completed` : `cash_to_collect`, l'argent du client que le chauffeur garde en poche. |
| `cash_paid_out` | + | Le leaf, à `completed` : `cash_to_pay`, ce que le chauffeur a avancé (le repas payé au restaurant). |
| `earning` | + | Le leaf, à `completed` : `driver_earning`, sa part. |
| `settlement` | + | Le staff : le chauffeur règle sa dette (au bureau, par mobile money). |
| `payout` | − | Le staff : la plateforme verse au chauffeur ce qu'elle lui doit. |
| `adjustment` | ± | Le staff, avec une note visible du chauffeur. |

Le projet peut écrire ses propres types par `ledger.add(driverId, { type, amount, mission_id, note }, { transaction })`.

Exemples à Dakar, avec 20 % de commission :

- **Course de 2 500 FCFA en espèces** : `cash_to_collect` 2 500, `driver_earning` 2 000. Lignes −2 500 et +2 000 : le chauffeur doit 500.
- **La même avec un bon de 500** : le client paie 2 000. `cash_to_collect` 2 000, `driver_earning` 2 000 : il ne doit rien, la plateforme paie le bon.
- **Livraison d'un repas de 6 000, frais de livraison 1 000, part du livreur 800** : le livreur paie 6 000 au restaurant et encaisse 7 000 chez le client. Lignes +6 000, −7 000, +800 : il doit 200.
- **Plus tard, une course payée par carte** : `cash_to_collect` 0, `driver_earning` 2 000. Une ligne +2 000 : la plateforme lui doit 2 000, versés par un `payout`.

**Le plafond de dette** : quand le solde passe sous −`debtLimit`, le chauffeur finit sa mission, repasse `offline`, reçoit `notify` (`kind: 'debt_limit_reached'`) et ne peut plus passer disponible avant un `settlement`.

L'index `driver_ledger_entries_once` empêche d'écrire deux fois les lignes d'une mission, même sur un double clic.

---

## 7. Les routes

### App chauffeur (fournie)

La même pour tous les projets : c'est ce qui permet une app chauffeur commune. Réservée aux comptes qui ont une ligne `drivers`.

| Route | Rôle |
|---|---|
| `POST /dispatch/me` | Devenir chauffeur : crée la ligne `drivers` en `pending` (201), ou la renvoie si elle existe (200). |
| `GET /dispatch/me` | Le chauffeur : état, validation, véhicules, documents (ceux qui manquent compris), mission et offre en cours, solde, et ce qui l'empêche de passer disponible. |
| `PUT /dispatch/me/status` | `{ status: 'available' \| 'offline', app_version? }`. Refusé en 422 `cannot_go_online` avec toutes les raisons. |
| `POST /dispatch/me/location` | `{ lat, lng, heading?, speed?, accuracy?, recorded_at? }`, ou `{ locations: [...] }` : un lot de 200 positions au plus, bufferisées par l'app en arrière-plan. |
| `POST /dispatch/me/vehicles` | `{ make, model, plate, color?, year?, vehicle_type? }`. Proposer un véhicule, en attente du staff. |
| `PUT /dispatch/me/vehicle` | `{ vehicle_id }`. Choisir le véhicule conduit, hors ligne seulement : c'est son type que lit la recherche. |
| `POST /dispatch/me/documents` | `{ type, media_id, vehicle_id?, expires_at? }`. Un fichier que le chauffeur a lui-même téléversé par ETHMediaLeaf. Il attend le staff ; celui qu'il remplace, s'il était approuvé, compte jusque-là. |
| `GET /dispatch/me/ledger` | Le relevé : lignes et solde, `?limit&offset`. |
| `GET /dispatch/me/earnings` | Les gains (lignes `earning`) par jour du chauffeur : aujourd'hui, chacun des `?days` derniers jours (7, au plus 31, les jours sans mission compris) et le mois en cours. `?tz=Africa/Dakar` : le fuseau du téléphone, UTC s'il est inconnu. |
| `POST /dispatch/offers/:id/accept`, `POST /dispatch/offers/:id/decline` | Répondre à une offre. |
| `GET /dispatch/missions`, `GET /dispatch/missions/:id` | L'historique du chauffeur (`?status&limit&offset`), une de ses missions. |
| `POST /dispatch/missions/:id/start` | Démarrer une mission programmée attribuée. |
| `POST /dispatch/missions/:id/arrived` | Arrivé à la prise en charge ou au dépôt, selon le statut. |
| `POST /dispatch/missions/:id/picked-up` | Passager à bord, repas récupéré. |
| `POST /dispatch/missions/:id/complete` | Mission terminée, liquide encaissé. |
| `POST /dispatch/missions/:id/withdraw` | Se désister. |
| `POST /dispatch/missions/:id/cancel` | Annuler, avec un motif (`no_show`). |

### Back-office (fournie)

Les routes d'ETHAdminLeaf : les collections, leurs actions (`POST /admin/collections/:c/:id/actions`) et la page Live Map par `POST /admin/pages/dispatch-live-map/submit` (section 9).

### App client (dans le projet)

Les étapes d'une mission prennent `{ reason?, location? }` : la position du moment sert à vérifier l'arrivée sans attendre le prochain envoi. Les erreurs sont des clés `api.errors.dispatch.*` avec leur code HTTP.

Le projet écrit les routes de son app, avec ses URL et sa forme de réponse, et appelle les services :

| Service | Rôle |
|---|---|
| `createMission(payload, { transaction })` | Crée la mission en `searching`, ou en `scheduled` avec `scheduled_at`. |
| `transition(mission, to, { actor, reason, transaction })` | Change le statut (section 4). |
| `cancelMission(mission, { by, reason })` | Annule, et ferme les offres en cours. |
| `assignDriver(mission, driverId)` | Attribue une mission programmée. |
| `acceptOffer(offerId, driverId)`, `declineOffer(offerId, driverId)` | Répondre à une offre, pour un projet qui écrit ses propres routes chauffeur. |
| `nearbyDrivers(point, { vehicleType, radiusMeters, limit })` | Les chauffeurs disponibles autour d'un point, pour la carte de l'app client : position arrondie à 100 m environ, cap au quart de 15°, sans identifiant. On ne suit pas un chauffeur avec. 50 au plus, 20 km au plus. |
| `currentPosition(mission)` | La position du chauffeur d'une mission en cours. |
| `ledger.add(...)`, `ledger.balance(driverId)` | Le registre (section 6). |

---

## 8. Le temps réel et les messages

### Par socket (Reactive)

Envoyés après le commit, dans la salle du compte (`user_<id>`) :

| Événement | À qui | Quand |
|---|---|---|
| `dispatch:offer` | Chauffeur | Une offre, avec la mission et `expires_at`. |
| `dispatch:offer_closed` | Chauffeur | Son offre ne tient plus : prise par un autre, annulée, expirée. |
| `dispatch:mission` | Client et chauffeur | La mission a changé de statut. |
| `dispatch:driver_location` | Client | La position de son chauffeur, de l'acceptation au dépôt, au plus toutes les 2 s. |
| `dispatch:driver` | Chauffeur | Son état a changé (passé hors ligne par la tâche ou le staff). |
| `dispatch:balance` | Chauffeur | Le staff a écrit une ligne dans son registre : le nouveau solde. |

Le socket ne suffit pas quand l'app est en arrière-plan : `notify` envoie aussi le push.

### Par `notify`

Chaque message dit à qui il va (`to` : `client` ou `driver`) et le compte à joindre (`user_id`, l'utilisateur du client ou du chauffeur ; sans lui, `notify` n'est pas appelé). `data` porte ce que le `kind` demande en plus : `{ balance, limit }` pour `debt_limit_reached`, `{ note }` pour `suspended`, le véhicule (`vehicle_id`, `plate`, `reason`) ou le document (`document_id`, `type`, `label`, `vehicle_id`, `reason`, `expires_at`). `transition` n'existe que sur les messages d'un changement de statut.

| `kind` | À qui | Quand |
|---|---|---|
| `offer` | Chauffeur | Une offre. L'app ignore un push d'offre déjà expirée. |
| `accepted` | Client | Un chauffeur a accepté. |
| `driver_withdrew` | Client | Le chauffeur s'est désisté, la recherche reprend. |
| `at_pickup` | Client | Le chauffeur est arrivé. |
| `picked_up` | Client | La mission est partie vers le dépôt. |
| `at_dropoff` | Client | Le livreur est devant chez lui. |
| `completed` | Client et chauffeur | Mission terminée. |
| `cancelled` | L'autre partie | Mission annulée. |
| `no_driver` | Client | Personne n'a accepté. |
| `scheduled_assigned` | Chauffeur | Le staff lui a attribué une mission programmée. |
| `approved`, `suspended` | Chauffeur | Sa validation, sa suspension (avec le motif). |
| `vehicle_approved`, `vehicle_rejected`, `document_approved`, `document_rejected` | Chauffeur | Le staff a vérifié un véhicule ou un document ; un refus vient avec son motif. |
| `document_expiring` | Chauffeur | Un document qui expire dans 15 jours. |
| `debt_limit_reached` | Chauffeur | Il doit régler avant de reprendre. |

Le staff reçoit une notification du back-office (`tellStaff`) quand un chauffeur s'inscrit, qu'un véhicule ou un document attend sa validation, qu'un chauffeur rend une mission programmée, et pour une mission programmée sans chauffeur `searchBeforeMinutes` avant l'heure.

---

## 9. Le back-office

Déclaré par le leaf quand ETHAdminLeaf est là, dans le groupe `admin.group` (`Dispatch`). Entre parenthèses, le nom par défaut de la collection.

| Collection | Droits | Actions |
|---|---|---|
| **Drivers** (`drivers`) | liste, fiche | **Approve Driver**, **Suspend Driver** (motif obligatoire, lu par le chauffeur), **Set Offline**, **Record Cash Received**, **Record Payout**, **Adjust Balance** (montant signé et note obligatoires). |
| **Vehicles** (`driver-vehicles`) | liste, fiche, modification | **Approve Vehicle**, **Reject Vehicle** (motif obligatoire). |
| **Documents** (`driver-documents`) | liste, fiche | **Approve Document**, **Reject Document** (motif obligatoire). |
| **Missions** (`missions`) | liste, fiche | **Assign Driver** (mission programmée ; vide : la reprendre), **Restart Search**, **Complete Mission**, **Cancel Mission** (motif obligatoire). |
| **Offers** (`mission-offers`), **Ledger** (`driver-ledger`) | liste, fiche | — |

- **La fiche d'un chauffeur** montre ses véhicules, ses documents, ses missions et son relevé en sous-listes ; le compte est affiché par son `displayField` et le véhicule actif par sa plaque.
- **Les gardes** : on ne supprime ni un chauffeur, ni une mission, ni une ligne du registre, ni un véhicule (400 `delete_prevented`). On suspend, on annule, on corrige, on décoche « In use ». Une plaque modifiée passe en majuscules ; la validation d'un véhicule et son chauffeur ne changent que par les actions.
- **Les actions** passent par les services de `services/backoffice.ts` (`approveDriver`, `suspendDriver`, `setDriverOffline`, `reviewVehicle`, `reviewDocument`, `recordCash`, `staffAssign`, `staffRestartSearch`, `staffComplete`, `staffCancel`), avec le membre du staff comme auteur. Un refus revient en 400 avec une phrase pour le staff (`staffMessage`), pas une clé.
- **Live Map** (`dispatch-live-map`) : une page dont les données viennent de `POST /admin/pages/dispatch-live-map/submit` : les chauffeurs en ligne avec leur position exacte et sa fraîcheur, et les missions pas finies (en recherche, en cours, programmées dans les 24 h). L'écran est un composant `dispatch-live-map` du repo commun etherial-admin, comme la page Calendar d'ETHBookingLeaf.

Les droits sont ceux du back-office, collection par collection ; la page Live Map a son propre droit. Le projet complète une collection avec `admin.extend` et garde ses anciens noms avec `admin.collections`, comme dans ETHBookingLeaf. Les clés : `drivers`, `vehicles`, `documents`, `missions`, `offers`, `ledger`.

### Dans la langue du projet

Le leaf écrit son back-office en anglais. `admin.translate` reçoit chaque texte (titres, champs, aides, options, sections, actions, formulaires, refus, alertes du staff) et renvoie sa traduction, ou rien pour garder l'anglais :

```ts
const FR: Record<string, string> = {
    Drivers: 'Chauffeurs',
    'Approve Driver': 'Valider le chauffeur',
    'Cash to collect': 'À encaisser',
    '{field} is required.': '{field} : obligatoire.',
    'Scheduled mission #{id}: no driver assigned': 'Course programmée n°{id} : aucun chauffeur assigné',
    // …
}

admin: { translate: (text) => FR[text] }
```

- `{field}`, `{max}`, `{id}`, `{label}` sont remplis après la traduction : on les garde tels quels.
- Un libellé avec une unité entre parenthèses (`Cash to collect (XOF)`) est d'abord demandé entier, puis sans l'unité, que le leaf remet derrière.
- Les libellés du projet (`vehicleTypes`, `documents`) passent aussi par `translate` : déjà dans sa langue, il les renvoie tels quels ou ne renvoie rien.
- `adminText(text, vars)` traduit et remplit un texte : le projet s'en sert pour ses propres alertes autour du dispatch.

Faster garde son dictionnaire dans `src/admin/dispatch.ts`, et liste au démarrage, en développement, les textes qui lui manquent.

---

## 10. Ce que le leaf ne fait pas (encore)

- **Plusieurs arrêts, plusieurs missions par chauffeur, retour à l'expéditeur** : des ajouts, quand un projet les demandera.
- **Les prix et les zones** : le projet calcule le prix et remplit `cash_to_collect` et `driver_earning`.
- **Le paiement du client** : ETHPaymentLeaf. Le leaf ne voit que ce qui touche le chauffeur.
- **Les notes, le partage de trajet, le parrainage** : dans le projet.
- **Le côté restaurant d'une app de livraison** (catalogue, panier, commandes) : un autre leaf, plus tard. Le projet relie une commande à sa mission.
- **Les propriétaires de flotte** (un patron, plusieurs voitures et chauffeurs) : pas prévu.

---

## 11. Projets et tests

- **Faster** (VTC, Dakar) : premier projet. Mission nommée `Ride` (table `rides`), devise `XOF`, `arrival.dropoff: false`, espèces seulement au lancement. `onTransition` écrit l'outbox de Faster. `rank` par temps de trajet (matrice Google ou OSRM, à trancher). Plafond de dette à trancher.
- **Test de livraison** (dans le leaf, sans projet réel) : une mission programmée à la fin de préparation d'un repas, avec `at_dropoff`, `cash_to_pay` payé au restaurant et un livreur à moto. Il casse si le leaf penche vers le VTC.

Le framework n'a pas encore de tests : ce leaf apporte les siens, 72 tests sur une base PostGIS, qui importent le leaf compilé comme le fait un projet :

```sh
createdb eth_dispatch_test && psql eth_dispatch_test -c 'CREATE EXTENSION postgis'
sh src/leafs/ETHDispatchLeaf/tests/run.sh   # DISPATCH_TEST_DATABASE_URL pour une autre base ; elle est vidée à chaque fois
```

| Fichier | Ce qu'il vérifie |
|---|---|
| `machine.test.ts` | Les transitions, leurs acteurs et leurs refus, sans base. |
| `drivers.test.ts` | Le passage disponible et toutes ses raisons, les positions, le plafond de dette et les montants refusés. |
| `missions.test.ts` | Une mission de bout en bout, en VTC et en livraison (`at_dropoff`) ; deux acceptations simultanées (un seul gagne) ; une offre expirée (410) ; deux `complete` en même temps (le registre n'est écrit qu'une fois) ; l'arrivée de trop loin ; le désistement. |
| `dispatch.test.ts` | La tâche : candidats, offres, refus, expiration, `parallel`, `timeoutSeconds`, missions programmées, reprise après redémarrage, chauffeurs muets, `canReceive` et `rank`, `nearbyDrivers`. |
| `driverApp.test.ts` | Les routes de l'app chauffeur, de l'inscription à l'encaissement ; les documents qui expirent ; la page Live Map. |
| `backoffice.test.ts` | Les collections, les actions, les gardes, la Live Map, les droits, et `admin.translate` (rien ne reste en anglais). |
