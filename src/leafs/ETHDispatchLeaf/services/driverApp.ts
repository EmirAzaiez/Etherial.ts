import { Op, QueryTypes } from 'sequelize'

import { DocumentApproval } from '../models/DriverDocument.js'
import { LedgerEntryType } from '../models/DriverLedgerEntry.js'
import { VehicleApproval } from '../models/DriverVehicle.js'
import { DispatchError, violatedConstraint } from './errors.js'
import { afterCommit, plain, withTransaction } from './events.js'
import { GeoPoint, latLng } from './geo.js'
import { ledger } from './ledger.js'
import { availabilityProblems, driverOfUser, driverPayload, lockDriver, recordLocation, LocationInput } from './drivers.js'
import { offerPayload } from './dispatch.js'
import { assignDriver, missionPayload, transition } from './missions.js'
import { ACTIVE_STATUSES, actors, DriverApproval, DriverStatus, MissionStatus, OfferStatus } from './machine.js'
import { adminText, debtLimit, dispatchModels, sequelize, settings, state, tableOf } from './options.js'
import { tellStaff } from './staff.js'

// ──────────────────────────────────────────────────────────────────────────
// What the driver app's routes do, apart from the HTTP: its account, its
// vehicles and documents, its missions' steps. The back-office's Live Map too.
// ──────────────────────────────────────────────────────────────────────────

/** Vehicles a driver may keep in use at once: enough for a family car and a moto, not a fleet. */
export const MAX_VEHICLES = 10

/** The account's driver row, or a 403: the account never signed up to drive. */
export async function requireDriver(userId: number): Promise<any> {
    const driver = await driverOfUser(userId)
    if (!driver) {
        throw new DispatchError('not_a_driver', 403)
    }
    return driver
}

/**
 * Signs the account up to drive: a `pending` driver, offline, for the staff
 * to approve. Twice is harmless: the existing row comes back.
 */
export async function becomeDriver(userId: number): Promise<{ driver: any; created: boolean }> {
    const existing = await driverOfUser(userId)
    if (existing) {
        return { driver: existing, created: false }
    }
    const { Driver } = dispatchModels()
    try {
        const driver = await Driver.create({ user_id: userId, status: DriverStatus.OFFLINE, approval: DriverApproval.PENDING })
        tellStaff({
            collection: 'drivers',
            recordId: driver.id,
            type: 'dispatch_driver_signed_up',
            title: adminText('A new driver signed up'),
            body: adminText('Check their vehicle and documents, then approve them.'),
        })
        return { driver, created: true }
    } catch (err) {
        // Two sign-ups at once: the unique index on user_id kept one.
        if (violatedConstraint(err)) {
            const again = await driverOfUser(userId)
            if (again) {
                return { driver: again, created: false }
            }
        }
        throw err
    }
}

export function vehiclePayload(vehicle: any, driver?: any): Record<string, unknown> {
    const row = plain(vehicle)
    return {
        id: row.id,
        vehicle_type: row.vehicle_type ?? null,
        make: row.make ?? null,
        model: row.model ?? null,
        color: row.color ?? null,
        plate: row.plate ?? null,
        year: row.year ?? null,
        approval: row.approval,
        rejection_reason: row.rejection_reason ?? null,
        active: row.active,
        ...(driver ? { current: driver.active_vehicle_id === row.id } : {}),
    }
}

export function documentPayload(document: any): Record<string, unknown> {
    const row = plain(document)
    return {
        id: row.id,
        type: row.type,
        vehicle_id: row.vehicle_id ?? null,
        media_id: row.media_id ?? null,
        expires_at: row.expires_at ?? null,
        approval: row.approval,
        rejection_reason: row.rejection_reason ?? null,
        created_at: row.created_at,
    }
}

/**
 * Everything the driver app shows at launch or after a reconnection, when a
 * socket event may have been missed: the driver, why they may not go online,
 * their vehicles and documents, the mission in progress, the scheduled ones
 * assigned to them, the offer waiting for an answer, the balance, and the
 * settings the app needs (an offer's life, the wait before a no-show…).
 */
export async function driverSnapshot(driver: any, options: { now?: Date } = {}): Promise<Record<string, unknown>> {
    const now = options.now ?? new Date()
    const config = settings()
    const { DriverVehicle, DriverDocument, Mission, MissionOffer } = dispatchModels()

    const [vehicles, documents, mission, scheduled, offer, balance, problems, limit] = await Promise.all([
        DriverVehicle.findAll({ where: { driver_id: driver.id, active: true }, order: [['created_at', 'DESC']] }),
        DriverDocument.findAll({ where: { driver_id: driver.id }, order: [['created_at', 'DESC']], limit: 100 }),
        Mission.findOne({ where: { driver_id: driver.id, status: ACTIVE_STATUSES } }),
        Mission.findAll({ where: { driver_id: driver.id, status: MissionStatus.SCHEDULED }, order: [['scheduled_at', 'ASC']], limit: 20 }),
        MissionOffer.findOne({ where: { driver_id: driver.id, status: OfferStatus.PENDING, expires_at: { [Op.gt]: now } } }),
        ledger.balance(driver.id),
        availabilityProblems(driver, { now }),
        debtLimit(),
    ])
    const offered = offer ? await Mission.findByPk(offer.mission_id) : null

    // Each document the config asks for, with the latest sent: for the active vehicle when it is the vehicle's.
    const required = (state.config.documents ?? []).map((wanted) => {
        const latest = documents.find(
            (d: any) => d.type === wanted.key && (!wanted.perVehicle || (driver.active_vehicle_id && d.vehicle_id === driver.active_vehicle_id))
        )
        return {
            key: wanted.key,
            label: wanted.label,
            expires: !!wanted.expires,
            per_vehicle: !!wanted.perVehicle,
            latest: latest ? documentPayload(latest) : null,
        }
    })

    return {
        driver: driverPayload(driver),
        can_go_online: problems.length === 0,
        problems,
        vehicles: vehicles.map((v: any) => vehiclePayload(v, driver)),
        documents: { required, sent: documents.map(documentPayload) },
        mission: mission ? missionPayload(mission) : null,
        scheduled: scheduled.map((row: any) => missionPayload(row)),
        offer: offer && offered ? offerPayload(offer, offered) : null,
        balance,
        currency: config.currency,
        settings: {
            offer_seconds: config.offerSeconds,
            wait_minutes: config.waitMinutes,
            pickup_meters: config.pickupMeters,
            dropoff_meters: config.dropoffMeters,
            dropoff: config.dropoff,
            fresh_seconds: config.freshSeconds,
            start_before_minutes: config.startBeforeMinutes,
            debt_limit: limit,
            vehicle_types: state.config.vehicleTypes ?? [],
        },
    }
}

export interface VehicleInput {
    vehicle_type?: string | null
    make?: string | null
    model?: string | null
    color?: string | null
    plate?: string | null
    year?: number | null
}

const clean = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

/**
 * The driver offers a vehicle, `pending` for the staff. The first one becomes
 * the active one; another is picked with `chooseVehicle`.
 */
export async function addVehicle(driver: any, input: VehicleInput): Promise<any> {
    const types = (state.config.vehicleTypes ?? []).map((t) => t.key)
    const vehicleType = clean(input.vehicle_type)
    if (vehicleType && !types.includes(vehicleType)) {
        throw new DispatchError('invalid_vehicle', 422, { field: 'vehicle_type', allowed: types })
    }
    const year = input.year ?? null
    if (year !== null && (!Number.isInteger(year) || year < 1950 || year > new Date().getFullYear() + 1)) {
        throw new DispatchError('invalid_vehicle', 422, { field: 'year' })
    }

    const { DriverVehicle } = dispatchModels()
    return withTransaction(null, async (transaction) => {
        const locked = await lockDriver(driver.id, transaction)
        const count = await DriverVehicle.count({ where: { driver_id: driver.id, active: true }, transaction })
        if (count >= MAX_VEHICLES) {
            throw new DispatchError('too_many_vehicles', 422, { max: MAX_VEHICLES })
        }
        const vehicle = await DriverVehicle.create(
            {
                driver_id: driver.id,
                vehicle_type: vehicleType,
                make: clean(input.make),
                model: clean(input.model),
                color: clean(input.color),
                plate: clean(input.plate)?.toUpperCase() ?? null,
                year,
                approval: VehicleApproval.PENDING,
                active: true,
            },
            { transaction }
        )
        if (!locked.active_vehicle_id) {
            await locked.update({ active_vehicle_id: vehicle.id }, { transaction })
        }
        afterCommit(transaction, () =>
            tellStaff({
                collection: 'vehicles',
                recordId: vehicle.id,
                type: 'dispatch_vehicle_pending',
                title: adminText('A vehicle waits for approval'),
                body: [vehicle.make, vehicle.model, vehicle.plate].filter(Boolean).join(' · ') || undefined,
            })
        )
        return vehicle
    })
}

/** The driver picks the vehicle they drive. Offline only: an available driver's type is what the search reads. */
export async function chooseVehicle(driver: any, vehicleId: number): Promise<any> {
    const { DriverVehicle } = dispatchModels()
    return withTransaction(null, async (transaction) => {
        const locked = await lockDriver(driver.id, transaction)
        if (locked.status !== DriverStatus.OFFLINE) {
            throw new DispatchError('driver_not_offline', 409, { status: locked.status })
        }
        const vehicle = await DriverVehicle.findByPk(vehicleId, { transaction })
        if (!vehicle || vehicle.driver_id !== driver.id || !vehicle.active) {
            throw new DispatchError('vehicle_not_found', 404, { vehicle_id: vehicleId })
        }
        await locked.update({ active_vehicle_id: vehicle.id }, { transaction })
        return locked
    })
}

export interface DocumentInput {
    type: string
    media_id: number
    vehicle_id?: number | null
    expires_at?: string | Date | null
}

/**
 * The driver sends a document already uploaded through ETHMediaLeaf (their
 * own, confirmed). It waits for the staff; an approved one it replaces keeps
 * counting until then.
 */
export async function addDocument(driver: any, input: DocumentInput, options: { now?: Date } = {}): Promise<any> {
    const now = options.now ?? new Date()
    const wanted = (state.config.documents ?? []).find((d) => d.key === input.type)
    if (!wanted) {
        throw new DispatchError('invalid_document', 422, { field: 'type', allowed: (state.config.documents ?? []).map((d) => d.key) })
    }

    let expiresAt: Date | null = null
    if (wanted.expires) {
        expiresAt = input.expires_at ? new Date(input.expires_at) : null
        if (!expiresAt || Number.isNaN(expiresAt.getTime())) {
            throw new DispatchError('invalid_document', 422, { field: 'expires_at', code: 'required' })
        }
        if (expiresAt.getTime() <= now.getTime()) {
            throw new DispatchError('invalid_document', 422, { field: 'expires_at', code: 'expired' })
        }
    }

    const { DriverVehicle, DriverDocument } = dispatchModels()
    let vehicleId: number | null = null
    if (wanted.perVehicle) {
        vehicleId = input.vehicle_id ?? driver.active_vehicle_id ?? null
        const vehicle = vehicleId ? await DriverVehicle.findByPk(vehicleId) : null
        if (!vehicle || vehicle.driver_id !== driver.id) {
            throw new DispatchError(vehicleId ? 'vehicle_not_found' : 'invalid_document', vehicleId ? 404 : 422, { field: 'vehicle_id' })
        }
    }

    await checkMedia(input.media_id, driver.user_id)

    const document = await DriverDocument.create({
        driver_id: driver.id,
        vehicle_id: vehicleId,
        type: wanted.key,
        media_id: input.media_id,
        expires_at: expiresAt,
        approval: DocumentApproval.PENDING,
    })
    tellStaff({
        collection: 'documents',
        recordId: document.id,
        type: 'dispatch_document_pending',
        title: adminText('A document waits for approval: {label}', { label: wanted.label }),
    })
    return document
}

/** The media must be the driver's own upload, confirmed and not deleted. */
async function checkMedia(mediaId: number, userId: number): Promise<void> {
    const Media = sequelize()?.models?.Media
    if (!Media) {
        throw new DispatchError('media_unavailable', 422)
    }
    const media = await Media.findByPk(mediaId)
    if (!media || media.uploaded_by !== userId || media.status !== 'uploaded' || media.deleted_at) {
        throw new DispatchError('invalid_media', 422, { media_id: mediaId })
    }
}

const page = (limit: unknown, offset: unknown): { limit: number; offset: number } => ({
    limit: Math.min(Math.max(Math.floor(Number(limit)) || 20, 1), 50),
    offset: Math.max(Math.floor(Number(offset)) || 0, 0),
})

/** The driver's statement: the balance and the lines, the latest first. */
export async function ledgerPage(driver: any, query: { limit?: unknown; offset?: unknown } = {}): Promise<Record<string, unknown>> {
    const { DriverLedgerEntry } = dispatchModels()
    const { limit, offset } = page(query.limit, query.offset)
    const [balance, lines] = await Promise.all([
        ledger.balance(driver.id),
        DriverLedgerEntry.findAll({ where: { driver_id: driver.id }, order: [['created_at', 'DESC'], ['id', 'DESC']], limit, offset }),
    ])
    return {
        balance,
        currency: settings().currency,
        limit,
        offset,
        lines: lines.map((line: any) => ({
            id: line.id,
            type: line.type,
            amount: line.amount,
            currency: line.currency,
            mission_id: line.mission_id ?? null,
            note: line.note ?? null,
            created_at: line.created_at,
        })),
    }
}

const DAY_MS = 86_400_000

/** An IANA zone the runtime knows, else UTC: the driver's days are the ones of their phone. */
const zoneOf = (value: unknown): string => {
    if (typeof value !== 'string' || !value) return 'UTC'
    try {
        new Intl.DateTimeFormat('en-CA', { timeZone: value })
        return value
    } catch {
        return 'UTC'
    }
}

/**
 * What the driver earned (their EARNING lines), by day in their zone: today, each of the last `days`
 * days (7, at most 31, the oldest first, days without a mission included) and the month so far.
 * One query of a month's lines, summed here: no SQL of a given database for the zones.
 */
export async function earningsSummary(driver: any, query: { days?: unknown; tz?: unknown } = {}): Promise<Record<string, unknown>> {
    const { DriverLedgerEntry } = dispatchModels()
    const zone = zoneOf(query.tz)
    const count = Math.min(Math.max(Math.floor(Number(query.days)) || 7, 1), 31)
    const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    const now = new Date()
    const today = dayOf.format(now)

    // 32 days back hold the month and the days asked, in any zone.
    const lines = await DriverLedgerEntry.findAll({
        attributes: ['amount', 'created_at'],
        where: { driver_id: driver.id, type: LedgerEntryType.EARNING, created_at: { [Op.gte]: new Date(now.getTime() - 32 * DAY_MS) } },
        raw: true,
    })
    const byDay = new Map<string, { earning: number; missions: number }>()
    for (const line of lines as any[]) {
        const day = dayOf.format(new Date(line.created_at))
        const total = byDay.get(day) ?? { earning: 0, missions: 0 }
        total.earning += Number(line.amount)
        total.missions += 1
        byDay.set(day, total)
    }

    // Counted back from today's date, not in hours: a day with a change of hour stays one day.
    const [y, m, d] = today.split('-').map(Number)
    const days = Array.from({ length: count }, (_, index) => {
        const date = new Date(Date.UTC(y, m - 1, d - (count - 1 - index))).toISOString().slice(0, 10)
        return { date, ...(byDay.get(date) ?? { earning: 0, missions: 0 }) }
    })
    const month = { month: today.slice(0, 7), earning: 0, missions: 0 }
    for (const [day, total] of byDay) {
        if (day.startsWith(month.month)) {
            month.earning += total.earning
            month.missions += total.missions
        }
    }
    return {
        currency: settings().currency,
        timezone: zone,
        today: { date: today, ...(byDay.get(today) ?? { earning: 0, missions: 0 }) },
        days,
        month,
    }
}

/** The driver's missions, the latest first; `status` narrows them. A mission they withdrew from is no longer theirs. */
export async function driverMissions(driver: any, query: { limit?: unknown; offset?: unknown; status?: unknown } = {}): Promise<Record<string, unknown>> {
    const { Mission } = dispatchModels()
    const { limit, offset } = page(query.limit, query.offset)
    const statuses = typeof query.status === 'string' && query.status ? query.status.split(',').map((s) => s.trim()) : null
    const missions = await Mission.findAll({
        where: { driver_id: driver.id, ...(statuses ? { status: statuses } : {}) },
        order: [['created_at', 'DESC'], ['id', 'DESC']],
        limit,
        offset,
    })
    return { limit, offset, missions: missions.map((row: any) => missionPayload(row)) }
}

/** One of the driver's missions, or a 404: another's mission is not found, not forbidden. */
export async function driverMission(driver: any, missionId: number): Promise<any> {
    const { Mission } = dispatchModels()
    const mission = Number.isInteger(missionId) && missionId > 0 ? await Mission.findByPk(missionId) : null
    if (!mission || mission.driver_id !== driver.id) {
        throw new DispatchError('mission_not_found', 404, { mission_id: missionId })
    }
    return mission
}

export type MissionStep = 'start' | 'arrived' | 'picked-up' | 'complete' | 'withdraw' | 'cancel'

/**
 * A step of the driver's mission. `arrived` is at the pickup or at the
 * dropoff depending on where the mission is. A position sent with the step
 * is recorded first: the arrival is checked against it. Withdrawing from a
 * scheduled mission gives it back to the staff (and to the search, at its
 * time); from a mission in progress, it starts the search again.
 */
export async function missionStep(
    driver: any,
    missionId: number,
    step: MissionStep,
    input: { reason?: string | null; location?: LocationInput | null } = {}
): Promise<any> {
    const mission = await driverMission(driver, missionId)
    if (input.location) {
        await recordLocation(driver.id, input.location)
    }
    const actor = actors.driver(driver.id)
    const reason = input.reason ?? null

    if (step === 'withdraw' && mission.status === MissionStatus.SCHEDULED) {
        const released = await assignDriver(mission, null, { actor })
        tellStaff({
            collection: 'missions',
            recordId: mission.id,
            type: 'dispatch_driver_withdrew',
            title: adminText('A driver gave back a scheduled mission'),
            body: reason ?? undefined,
        })
        return released
    }

    const to = {
        start: MissionStatus.EN_ROUTE_TO_PICKUP,
        arrived: mission.status === MissionStatus.EN_ROUTE_TO_DROPOFF ? MissionStatus.AT_DROPOFF : MissionStatus.AT_PICKUP,
        'picked-up': MissionStatus.EN_ROUTE_TO_DROPOFF,
        complete: MissionStatus.COMPLETED,
        withdraw: MissionStatus.SEARCHING,
        cancel: MissionStatus.CANCELLED,
    }[step]
    if (!to) {
        throw new DispatchError('invalid_transition', 409, { step })
    }
    return transition(mission, to, { actor, reason })
}

/**
 * The Live Map: the drivers online (available or on a mission) with their
 * exact position, and the missions not over (searching, scheduled within the
 * day, in progress). For the staff only: the route checks the page's right.
 */
export async function liveMap(options: { now?: Date } = {}): Promise<Record<string, unknown>> {
    const now = options.now ?? new Date()
    const config = settings()
    const { Driver, DriverVehicle, DriverLocation, Mission } = dispatchModels()

    const drivers: any[] = await sequelize().query(
        `SELECT d.id, d.user_id, d.status, v.vehicle_type, v.plate,
                ST_AsGeoJSON(l.position)::json AS position, l.heading, l.recorded_at
         FROM ${tableOf(Driver)} d
         LEFT JOIN ${tableOf(DriverLocation)} l ON l.driver_id = d.id
         LEFT JOIN ${tableOf(DriverVehicle)} v ON v.id = d.active_vehicle_id AND v.driver_id = d.id
         WHERE d.status <> :offline
         ORDER BY d.id
         LIMIT 5000`,
        { replacements: { offline: DriverStatus.OFFLINE }, type: QueryTypes.SELECT }
    )

    const missions = await Mission.findAll({
        where: {
            [Op.or]: [
                { status: [MissionStatus.SEARCHING, ...ACTIVE_STATUSES] },
                { status: MissionStatus.SCHEDULED, scheduled_at: { [Op.lte]: new Date(now.getTime() + 24 * 3600 * 1000) } },
            ],
        },
        order: [['created_at', 'ASC']],
        limit: 2000,
    })

    return {
        at: now,
        fresh_seconds: config.freshSeconds,
        drivers: drivers.map((row) => {
            const recordedAt = row.recorded_at ? new Date(row.recorded_at) : null
            return {
                id: row.id,
                user_id: row.user_id,
                status: row.status,
                vehicle_type: row.vehicle_type ?? null,
                plate: row.plate ?? null,
                position: row.position ? latLng(row.position as GeoPoint) : null,
                heading: row.heading ?? null,
                recorded_at: recordedAt,
                fresh: !!recordedAt && now.getTime() - recordedAt.getTime() <= config.freshSeconds * 1000,
            }
        }),
        missions: missions.map((m: any) => ({
            id: m.id,
            status: m.status,
            user_id: m.user_id,
            driver_id: m.driver_id ?? null,
            vehicle_type: m.vehicle_type ?? null,
            pickup: latLng(m.pickup),
            dropoff: latLng(m.dropoff),
            pickup_address: m.pickup_address ?? null,
            dropoff_address: m.dropoff_address ?? null,
            scheduled_at: m.scheduled_at ?? null,
            search_started_at: m.search_started_at ?? null,
            created_at: m.created_at,
        })),
    }
}
