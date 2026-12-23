import etherial, { Etherial } from 'etherial'
import * as path from 'path'
import { fileURLToPath } from 'url'

import { ETHDispatchLeafConfig, adminText, dispatchModels, state, validateConfig } from './services/options.js'
import { onScheduledSearch, startTask, stopTask } from './services/dispatch.js'
import { associateDispatchModels } from './services/associations.js'
import { tellStaff } from './services/staff.js'
import { registerDispatchActions, registerDispatchHooks } from './admin/features.js'
import { linkDispatchUsers, registerDispatchCollections, registerLiveMapPage } from './admin/collections.js'

export * from './services/options.js'
export * from './services/machine.js'
export * from './services/errors.js'
export * from './services/geo.js'
export { ledger, completionLines, overDebtLimit, LEDGER_ONCE_INDEX } from './services/ledger.js'
export type { LedgerLine } from './services/ledger.js'
export { availabilityProblems, setDriverStatus, recordLocation, distanceFrom, driverOfUser, driverPayload } from './services/drivers.js'
export type { AvailabilityProblem, ProblemCode, LocationInput } from './services/drivers.js'
export {
    createMission,
    transition,
    acceptOffer,
    declineOffer,
    cancelMission,
    assignDriver,
    currentPosition,
    missionPayload,
    type MissionAudience,
    ONE_ACTIVE_INDEX,
} from './services/missions.js'
export type { MissionInput, TransitionOptions } from './services/missions.js'
export {
    findCandidates,
    sendOffers,
    expireOffers,
    advanceSearches,
    startScheduled,
    offlineSilentDrivers,
    onScheduledSearch,
    nearbyDrivers,
    offerPayload,
    tick,
    warnExpiringDocuments,
    EXPIRING_DAYS,
} from './services/dispatch.js'
export type { TickResult } from './services/dispatch.js'
export {
    requireDriver,
    becomeDriver,
    driverSnapshot,
    addVehicle,
    chooseVehicle,
    addDocument,
    ledgerPage,
    earningsSummary,
    driverMissions,
    driverMission,
    missionStep,
    liveMap,
    vehiclePayload,
    documentPayload,
    MAX_VEHICLES,
} from './services/driverApp.js'
export type { MissionStep, VehicleInput, DocumentInput } from './services/driverApp.js'
export { tellStaff } from './services/staff.js'
export {
    approveDriver,
    suspendDriver,
    setDriverOffline,
    reviewVehicle,
    reviewDocument,
    recordCash,
    staffAssign,
    staffRestartSearch,
    staffComplete,
    staffCancel,
    staffMessage,
} from './services/backoffice.js'
export type { Review, CashMove } from './services/backoffice.js'
export { associateDispatchModels } from './services/associations.js'
export { DISPATCH_ACTIONS, registerDispatchActions, registerDispatchHooks } from './admin/features.js'
export { registerDispatchCollections, registerLiveMapPage, linkDispatchUsers } from './admin/collections.js'
export * from './models/Driver.js'
export * from './models/DriverVehicle.js'
export * from './models/DriverDocument.js'
export * from './models/DriverLocation.js'
export * from './models/Mission.js'
export * from './models/MissionStatusHistory.js'
export * from './models/MissionOffer.js'
export * from './models/MissionRoutePoint.js'
export * from './models/DriverLedgerEntry.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/** The driver app's routes, the same in every project (README, section 7). */
const DRIVER_ROUTES = [
    'become',
    'me',
    'status',
    'location',
    'addVehicle',
    'chooseVehicle',
    'addDocument',
    'ledger',
    'earnings',
    'accept',
    'decline',
    'missions',
    'mission',
    'start',
    'arrived',
    'pickedUp',
    'complete',
    'withdraw',
    'cancel',
]

/**
 * ETHDispatchLeaf — the driver side of a ride-hailing or delivery app: who may
 * drive, where they are, who to offer a mission to, the mission from pickup to
 * dropoff, and the cash they collect.
 *
 * The project owns the tables (it extends the base models), what a mission
 * carries and for whom, the prices, its customer app's routes (which call the
 * services) and the words of its messages (`notify`). See README.md.
 *
 * The leaf brings the models, the state machine, the dispatch task (offers,
 * timeouts, scheduled missions, silent drivers), the driver app's routes,
 * the ledger, and the back-office (collections, actions, the Live Map).
 */
export default class ETHDispatchLeaf {
    readonly etherial_module_name = 'eth_dispatch_leaf'

    public config: ETHDispatchLeafConfig
    private routes: { route: string; methods: string[] }[] = []

    constructor(config: ETHDispatchLeafConfig) {
        validateConfig(config)
        this.config = config
        state.config = config
        if (config.routes !== false) {
            this.routes.push({ route: path.join(__dirname, 'routes/driver'), methods: DRIVER_ROUTES })
        }
    }

    /**
     * Lifecycle: run — the routes, the links between the tables (the models
     * exist: the database ran), and the back-office when the admin leaf is
     * there: actions and hooks before their collections, which resolve them
     * when registered.
     */
    run({ http }: Etherial) {
        http?.routes_leafs?.push(...this.routes)
        associateDispatchModels()

        const adminLeaf = (etherial as any).eth_admin_leaf
        if (adminLeaf?.registerCollection) {
            registerDispatchActions(adminLeaf)
            registerDispatchHooks(adminLeaf)
            registerDispatchCollections(adminLeaf)
            registerLiveMapPage(adminLeaf)
            // A scheduled mission whose time came, with nobody on it: the staff may find someone.
            onScheduledSearch((mission) =>
                tellStaff({
                    collection: 'missions',
                    recordId: mission.id,
                    type: 'dispatch_scheduled_unassigned',
                    title: adminText('Scheduled mission #{id}: no driver assigned', { id: mission.id }),
                    body: adminText('Its time came with nobody on it: the search started. Assign a driver if nobody takes it.'),
                    data: { mission_id: mission.id, scheduled_at: mission.scheduled_at ?? null },
                })
            )
        }
    }

    /**
     * Lifecycle: afterRun — the project's models must exist: a missing one
     * stops the boot with its name. After every run, where the database
     * registers them: the order of the config doesn't matter.
     */
    afterRun(_etherial: Etherial) {
        dispatchModels()
        // The accounts' collection is the project's, registered in its own run (the last one).
        const adminLeaf = (etherial as any).eth_admin_leaf
        if (adminLeaf?.getCollection) {
            linkDispatchUsers(adminLeaf)
        }
        // Every second on one server; the first turn a second after the boot, once the tables are synced.
        if (this.config.task !== false) {
            startTask()
        }
    }

    /** Stops the dispatch task (a clean shutdown, the tests). */
    stop() {
        stopTask()
    }
}
