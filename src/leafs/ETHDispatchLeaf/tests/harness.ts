import assert from 'node:assert/strict'

import etherial from 'etherial'
import { Sequelize, Table } from 'etherial/components/database/provider'
import { Op } from 'sequelize'

import ETHDispatchLeaf, {
    ACTIVE_STATUSES,
    BaseDriver,
    BaseDriverDocument,
    BaseDriverLedgerEntry,
    BaseDriverLocation,
    BaseDriverVehicle,
    BaseMission,
    BaseMissionOffer,
    BaseMissionRoutePoint,
    BaseMissionStatusHistory,
    createMission,
    DispatchNotice,
    DocumentApproval,
    DriverApproval,
    DriverStatus,
    ETHDispatchLeafConfig,
    GeoPoint,
    OfferStatus,
    toPoint,
    VehicleApproval,
} from 'etherial/leafs/ETHDispatchLeaf/app'

// ──────────────────────────────────────────────────────────────────────────
// The test bench: a project's tables, as a project declares them, on a real
// PostGIS base. Each test file is its own process; files run one at a time.
// ──────────────────────────────────────────────────────────────────────────

@Table({ tableName: 'drivers', freezeTableName: true, indexes: [{ name: 'drivers_user_unique', unique: true, fields: ['user_id'] }] })
export class Driver extends BaseDriver {}

@Table({ tableName: 'driver_vehicles', freezeTableName: true, indexes: [{ fields: ['driver_id'] }] })
export class DriverVehicle extends BaseDriverVehicle {}

@Table({ tableName: 'driver_documents', freezeTableName: true, indexes: [{ fields: ['driver_id', 'type'] }] })
export class DriverDocument extends BaseDriverDocument {}

@Table({
    tableName: 'driver_locations',
    freezeTableName: true,
    timestamps: false,
    indexes: [{ fields: ['position'], using: 'gist' }, { fields: ['recorded_at'] }],
})
export class DriverLocation extends BaseDriverLocation {}

@Table({
    tableName: 'missions',
    freezeTableName: true,
    indexes: [
        { name: 'missions_one_active_per_driver', unique: true, fields: ['driver_id'], where: { status: [...ACTIVE_STATUSES] } },
        { fields: ['status'] },
    ],
})
export class Mission extends BaseMission {}

@Table({ tableName: 'mission_status_history', freezeTableName: true, updatedAt: false, indexes: [{ fields: ['mission_id'] }] })
export class MissionStatusHistory extends BaseMissionStatusHistory {}

@Table({
    tableName: 'mission_offers',
    freezeTableName: true,
    indexes: [
        { name: 'mission_offers_one_pending_per_driver', unique: true, fields: ['driver_id'], where: { status: 'pending' } },
        { name: 'mission_offers_once_per_search', unique: true, fields: ['mission_id', 'driver_id', 'search_started_at'] },
        { fields: ['status', 'expires_at'] },
    ],
})
export class MissionOffer extends BaseMissionOffer {}

@Table({ tableName: 'mission_route_points', freezeTableName: true, timestamps: false, indexes: [{ fields: ['mission_id', 'recorded_at'] }] })
export class MissionRoutePoint extends BaseMissionRoutePoint {}

@Table({
    tableName: 'driver_ledger_entries',
    freezeTableName: true,
    updatedAt: false,
    indexes: [
        { name: 'driver_ledger_entries_once', unique: true, fields: ['mission_id', 'type'], where: { mission_id: { [Op.ne]: null } } },
        { fields: ['driver_id', 'created_at'] },
    ],
})
export class DriverLedgerEntry extends BaseDriverLedgerEntry {}

const MODELS = [Driver, DriverVehicle, DriverDocument, DriverLocation, Mission, MissionStatusHistory, MissionOffer, MissionRoutePoint, DriverLedgerEntry]

/** What the sockets and `notify` received. */
export const events: { user_id: number; event: string; data: any }[] = []
export const notices: DispatchNotice[] = []

let sequelize: any = null

/** The config of the tests; a test changes it with `configure`. */
export const BASE_CONFIG: ETHDispatchLeafConfig = {
    currency: 'XOF',
    // The tests run the task's turns themselves, with their own clock.
    task: false,
    vehicleTypes: [
        { key: 'car', label: 'Voiture' },
        { key: 'moto', label: 'Moto' },
    ],
    documents: [
        { key: 'license', label: 'Permis', expires: true },
        { key: 'insurance', label: 'Assurance', expires: true, perVehicle: true },
    ],
    notify: (notice) => {
        notices.push(notice)
    },
}

/** Boots the leaf as `run` would, on an emptied base. */
export async function setup(): Promise<void> {
    const url = process.env.DISPATCH_TEST_DATABASE_URL || 'postgres://localhost:5432/eth_dispatch_test'
    sequelize = new Sequelize(url, {
        dialect: 'postgres',
        logging: false,
        define: { underscored: true, timestamps: true },
        pool: { max: 8 },
        models: MODELS,
    })
    ;(etherial as any).database = { sequelize }
    ;(etherial as any).reactive = {
        emitToUser: (user_id: number, event: string, data: any) => {
            events.push({ user_id, event, data })
        },
    }
    await sequelize.query('CREATE EXTENSION IF NOT EXISTS postgis')
    await sequelize.sync({ force: true })
    configure()
}

export async function teardown(): Promise<void> {
    await sequelize?.close()
}

/** A new leaf with the tests' config, changed by `overrides`. */
export function configure(overrides: Partial<ETHDispatchLeafConfig> = {}): void {
    const leaf = new ETHDispatchLeaf({ ...BASE_CONFIG, ...overrides })
    leaf.afterRun(etherial as any)
}

/** Empties the tables and the received events, between tests. */
export async function reset(overrides: Partial<ETHDispatchLeafConfig> = {}): Promise<void> {
    const tables = MODELS.map((model) => `"${model.getTableName()}"`).join(', ')
    await sequelize.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`)
    events.length = 0
    notices.length = 0
    configure(overrides)
}

/** Lets the after-commit work and `notify` (in the background) run. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

// Dakar: the Plateau to Almadies, about 9 km.
export const PICKUP = { lat: 14.6681, lng: -17.4386 }
export const DROPOFF = { lat: 14.7445, lng: -17.5136 }

/** A point `meters` north of `point`. */
export function north(point: { lat: number; lng: number }, meters: number): { lat: number; lng: number } {
    return { lat: point.lat + meters / 111320, lng: point.lng }
}

const inDays = (days: number) => new Date(Date.now() + days * 86400000)
let nextUserId = 500

export interface DriverOptions {
    approved?: boolean
    vehicle?: boolean
    vehicleType?: string
    documents?: boolean
    status?: DriverStatus
    at?: { lat: number; lng: number }
}

/** An approved driver with an approved car and valid documents, available; `at` places them. */
export async function makeDriver(options: DriverOptions = {}): Promise<any> {
    const driver: any = await Driver.create({
        user_id: nextUserId++,
        approval: options.approved === false ? DriverApproval.PENDING : DriverApproval.APPROVED,
        approved_at: options.approved === false ? null : new Date(),
        status: DriverStatus.OFFLINE,
    })
    let vehicle: any = null
    if (options.vehicle !== false) {
        vehicle = await DriverVehicle.create({
            driver_id: driver.id,
            vehicle_type: options.vehicleType ?? 'car',
            make: 'Toyota',
            model: 'Corolla',
            color: 'Blanc',
            plate: `DK-${driver.id}-AA`,
            approval: VehicleApproval.APPROVED,
        })
        await driver.update({ active_vehicle_id: vehicle.id })
    }
    if (options.documents !== false) {
        await DriverDocument.create({ driver_id: driver.id, type: 'license', expires_at: inDays(365), approval: DocumentApproval.APPROVED })
        if (vehicle) {
            await DriverDocument.create({ driver_id: driver.id, vehicle_id: vehicle.id, type: 'insurance', expires_at: inDays(180), approval: DocumentApproval.APPROVED })
        }
    }
    await driver.update({ status: options.status ?? DriverStatus.AVAILABLE })
    if (options.at) {
        await placeDriver(driver.id, options.at)
    }
    return driver.reload()
}

/** Writes the driver's position directly (recordLocation drops an offline driver's). */
export async function placeDriver(driverId: number, at: { lat: number; lng: number }, recordedAt = new Date()): Promise<void> {
    await DriverLocation.upsert({ driver_id: driverId, position: toPoint(at) as GeoPoint, recorded_at: recordedAt })
}

/** A mission from the Plateau to Almadies, 2 500 FCFA in cash, 2 000 for the driver. */
export async function makeMission(overrides: Record<string, unknown> = {}): Promise<any> {
    return createMission({
        user_id: 1000,
        pickup: PICKUP,
        dropoff: DROPOFF,
        pickup_address: 'Place de l’Indépendance',
        dropoff_address: 'Almadies',
        vehicle_type: 'car',
        cash_to_collect: 2500,
        driver_earning: 2000,
        ...overrides,
    } as any)
}

/** An offer as the dispatch task writes it (step 4 of the leaf). */
export async function offer(mission: any, driver: any, seconds = 12): Promise<any> {
    return MissionOffer.create({
        mission_id: mission.id,
        driver_id: driver.id,
        status: OfferStatus.PENDING,
        expires_at: new Date(Date.now() + seconds * 1000),
        search_started_at: mission.search_started_at ?? mission.created_at,
        distance_meters: 500,
    })
}

/**
 * Runs `fn` with every read of a mission slowed down, so that two requests
 * both read it before either writes: what the row lock must hold against.
 */
export async function withSlowMissionReads<T>(fn: () => Promise<T>, ms = 150): Promise<T> {
    Mission.addHook('afterFind', 'slow', () => new Promise((resolve) => setTimeout(resolve, ms)))
    try {
        return await fn()
    } finally {
        Mission.removeHook('afterFind', 'slow')
    }
}

/** Expects a DispatchError with this key and status. */
export async function rejectsWith(promise: Promise<unknown>, key: string, status: number): Promise<any> {
    let caught: any = null
    await assert.rejects(promise, (err: any) => {
        caught = err
        assert.equal(err?.key, key, `expected ${key}, got ${err?.key ?? err?.message}`)
        assert.equal(err?.status, status)
        return true
    })
    return caught
}
