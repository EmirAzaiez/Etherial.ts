import { Op, QueryTypes } from 'sequelize'
import type { Transaction } from 'sequelize'

import { runExclusive } from '../../../components/database/lock.js'
import { DocumentApproval } from '../models/DriverDocument.js'
import { DispatchError, violatedConstraint } from './errors.js'
import { afterCommit, emitToUser, notify, plain, withTransaction } from './events.js'
import { geographySql, GeoPoint, latLng, toPoint } from './geo.js'
import { setDriverStatus } from './drivers.js'
import { actors, DriverApproval, DriverStatus, MissionStatus, OfferStatus } from './machine.js'
import { missionPayload, transition } from './missions.js'
import { DispatchCandidate, dispatchModels, sequelize, settings, state, tableOf } from './options.js'

// ──────────────────────────────────────────────────────────────────────────
// The search for a driver, and the task that runs it every second on one
// server. Everything it knows is in the database: after a restart it goes on
// where it was.
//
// Lock order, as in missions.ts: the mission, then the driver, then the offers.
// ──────────────────────────────────────────────────────────────────────────

const ONE_PENDING_INDEX = 'mission_offers_one_pending_per_driver'
const ONCE_INDEX = 'mission_offers_once_per_search'

const SECOND = 1000
const MINUTE = 60 * SECOND

/**
 * The drivers who may be offered `mission`, the best first: available and
 * approved, with no offer in progress, a fresh position within
 * `radiusMeters` of the pickup, the mission's vehicle type, not yet offered
 * it in this search. The `candidates` nearest as the crow flies, then the
 * project's `canReceive` and `rank`.
 */
export async function findCandidates(mission: any, options: { transaction?: Transaction | null; now?: Date } = {}): Promise<DispatchCandidate[]> {
    const pickup = toPoint(mission?.pickup)
    if (!pickup) {
        return []
    }
    const config = settings()
    const now = options.now ?? new Date()
    const { Driver, DriverVehicle, DriverLocation, MissionOffer } = dispatchModels()
    const vehicleType: string | null = (state.config.vehicleTypes ?? []).length ? (mission.vehicle_type ?? null) : null

    const rows: { id: number; meters: number }[] = await sequelize().query(
        `SELECT d.id, ST_Distance(l.position, ${geographySql(pickup)}) AS meters
         FROM ${tableOf(Driver)} d
         JOIN ${tableOf(DriverLocation)} l ON l.driver_id = d.id
         ${vehicleType ? `JOIN ${tableOf(DriverVehicle)} v ON v.id = d.active_vehicle_id AND v.driver_id = d.id AND v.vehicle_type = :vehicleType` : ''}
         WHERE d.status = :available
           AND d.approval = :approved
           AND l.recorded_at >= :freshSince
           AND ST_DWithin(l.position, ${geographySql(pickup)}, :radius)
           AND NOT EXISTS (SELECT 1 FROM ${tableOf(MissionOffer)} o WHERE o.mission_id = :missionId AND o.driver_id = d.id AND o.search_started_at = :search)
           AND NOT EXISTS (SELECT 1 FROM ${tableOf(MissionOffer)} o WHERE o.driver_id = d.id AND o.status = :pending)
         ORDER BY meters ASC, d.id ASC
         LIMIT :limit`,
        {
            replacements: {
                available: DriverStatus.AVAILABLE,
                approved: DriverApproval.APPROVED,
                pending: OfferStatus.PENDING,
                freshSince: new Date(now.getTime() - config.freshSeconds * SECOND),
                radius: config.radiusMeters,
                missionId: mission.id,
                // Only this search's offers: after « Réessayer » the drivers who let the last one pass are asked again,
                // or with few drivers around a retry could never reach anyone.
                search: searchOf(mission),
                vehicleType,
                limit: config.candidates,
            },
            type: QueryTypes.SELECT,
            transaction: options.transaction ?? undefined,
        }
    )
    if (!rows.length) {
        return []
    }

    const drivers = await Driver.findAll({ where: { id: rows.map((r) => r.id) }, transaction: options.transaction ?? undefined })
    const byId = new Map<number, any>(drivers.map((d: any) => [d.id, d]))
    let candidates: DispatchCandidate[] = rows.filter((r) => byId.has(r.id)).map((r) => ({ driver: byId.get(r.id), distance_meters: Math.round(Number(r.meters)) }))

    const canReceive = state.config.canReceive
    if (canReceive) {
        const kept: DispatchCandidate[] = []
        for (const candidate of candidates) {
            if (await canReceive(candidate.driver, mission)) {
                kept.push(candidate)
            }
        }
        candidates = kept
    }
    if (state.config.rank && candidates.length > 1) {
        candidates = (await state.config.rank(candidates, mission)) ?? candidates
    }
    return candidates
}

/** An offer as the driver's app receives it: the mission, and until when to answer. */
export function offerPayload(offer: any, mission: any): Record<string, unknown> {
    const row = plain(offer)
    return {
        id: row.id,
        mission_id: row.mission_id,
        status: row.status,
        expires_at: row.expires_at,
        distance_meters: row.distance_meters ?? null,
        mission: missionPayload(mission, 'offer'),
    }
}

/**
 * Offers a searching mission to the next drivers, up to `parallel` offers in
 * progress. Locks the mission, then each driver before writing their offer:
 * a driver who just went offline or took another mission is skipped. Returns
 * the offers written.
 */
export async function sendOffers(mission: any, options: { now?: Date } = {}): Promise<any[]> {
    const now = options.now ?? new Date()
    const config = settings()
    const { Mission, Driver, MissionOffer } = dispatchModels()

    return withTransaction(null, async (transaction) => {
        const locked = await Mission.findByPk(mission.id ?? mission, { transaction, lock: transaction.LOCK.UPDATE })
        if (!locked || locked.status !== MissionStatus.SEARCHING) {
            return []
        }
        const pending = await MissionOffer.count({ where: { mission_id: locked.id, status: OfferStatus.PENDING, expires_at: { [Op.gt]: now } }, transaction })
        let wanted = config.parallel - pending
        if (wanted <= 0) {
            return []
        }

        const sent: any[] = []
        for (const candidate of await findCandidates(locked, { transaction, now })) {
            if (wanted <= 0) {
                break
            }
            const driver = await Driver.findByPk(candidate.driver.id, { transaction, lock: transaction.LOCK.UPDATE })
            if (!driver || driver.status !== DriverStatus.AVAILABLE || driver.approval !== DriverApproval.APPROVED) {
                continue
            }
            // A savepoint: a unique index refusing this driver must not undo the others.
            let offer: any = null
            try {
                offer = await sequelize().transaction({ transaction }, (savepoint: Transaction) =>
                    MissionOffer.create(
                        {
                            mission_id: locked.id,
                            driver_id: driver.id,
                            status: OfferStatus.PENDING,
                            expires_at: new Date(now.getTime() + config.offerSeconds * SECOND),
                            search_started_at: searchOf(locked),
                            distance_meters: candidate.distance_meters,
                        },
                        { transaction: savepoint }
                    )
                )
            } catch (err) {
                const index = violatedConstraint(err)
                if (index === ONE_PENDING_INDEX || index === ONCE_INDEX) {
                    continue
                }
                throw err
            }
            sent.push(offer)
            wanted -= 1
            afterCommit(transaction, () => {
                emitToUser(driver.user_id, 'dispatch:offer', offerPayload(offer, locked))
                notify({ kind: 'offer', to: 'driver', user_id: driver.user_id, mission: plain(locked), driver: plain(driver), offer: plain(offer) })
            })
        }
        return sent
    })
}

/**
 * Pending offers past their time become `expired`, and their driver is told.
 * One offer per statement: an acceptance holds its offers' locks, never
 * waits on ours.
 */
export async function expireOffers(options: { now?: Date } = {}): Promise<number> {
    const now = options.now ?? new Date()
    const { MissionOffer, Driver } = dispatchModels()
    const due = await MissionOffer.findAll({
        attributes: ['id'],
        where: { status: OfferStatus.PENDING, expires_at: { [Op.lte]: now } },
        order: [['expires_at', 'ASC']],
        limit: 500,
    })
    let expired = 0
    for (const { id } of due) {
        const [count, rows]: [number, any[]] = await MissionOffer.update(
            { status: OfferStatus.EXPIRED, responded_at: now },
            { where: { id, status: OfferStatus.PENDING, expires_at: { [Op.lte]: now } }, returning: true }
        )
        if (!count) {
            continue
        }
        expired += 1
        const offer = rows[0]
        const driver = await Driver.findByPk(offer.driver_id, { attributes: ['id', 'user_id'] })
        emitToUser(driver?.user_id, 'dispatch:offer_closed', { offer_id: offer.id, mission_id: offer.mission_id, status: OfferStatus.EXPIRED })
    }
    return expired
}

/**
 * Every searching mission: past `timeoutSeconds` with no offer in progress,
 * `no_driver`; otherwise the next offers. A driver who goes available during
 * the search is offered it: the search lasts its whole time.
 */
export async function advanceSearches(options: { now?: Date } = {}): Promise<{ offered: number; noDriver: number }> {
    const now = options.now ?? new Date()
    const config = settings()
    const { Mission, MissionOffer } = dispatchModels()
    const missions = await Mission.findAll({ where: { status: MissionStatus.SEARCHING }, order: [['search_started_at', 'ASC']], limit: 500 })
    const result = { offered: 0, noDriver: 0 }

    for (const mission of missions) {
        try {
            const startedAt = new Date(mission.search_started_at ?? mission.created_at).getTime()
            const over = now.getTime() >= startedAt + config.timeoutSeconds * SECOND
            if (over) {
                // A driver reading an offer is not cut short: the search ends with it.
                const live = await MissionOffer.count({ where: { mission_id: mission.id, status: OfferStatus.PENDING, expires_at: { [Op.gt]: now } } })
                if (!live) {
                    await transition(mission, MissionStatus.NO_DRIVER, { actor: actors.system(), now })
                    result.noDriver += 1
                }
                continue
            }
            result.offered += (await sendOffers(mission, { now })).length
        } catch (err) {
            if (!stale(err)) {
                logOnce(`search of mission ${mission.id}`, err)
            }
        }
    }
    return result
}

/**
 * Scheduled missions with no driver, `searchBeforeMinutes` before their
 * time: the search starts. The staff hears of them through the back-office.
 */
export async function startScheduled(options: { now?: Date } = {}): Promise<number> {
    const now = options.now ?? new Date()
    const config = settings()
    const { Mission } = dispatchModels()
    const due = await Mission.findAll({
        where: {
            status: MissionStatus.SCHEDULED,
            driver_id: null,
            scheduled_at: { [Op.lte]: new Date(now.getTime() + config.searchBeforeMinutes * MINUTE) },
        },
        order: [['scheduled_at', 'ASC']],
        limit: 200,
    })
    let started = 0
    for (const mission of due) {
        try {
            await transition(mission, MissionStatus.SEARCHING, { actor: actors.system(), now })
            started += 1
            for (const listener of scheduledListeners) {
                Promise.resolve()
                    .then(() => listener(mission))
                    .catch((err) => logOnce('scheduled listener', err))
            }
        } catch (err) {
            if (!stale(err)) {
                logOnce(`start of scheduled mission ${mission.id}`, err)
            }
        }
    }
    return started
}

/** Called when the task starts the search of a scheduled mission no driver took: the back-office tells the staff. */
const scheduledListeners: ((mission: any) => unknown)[] = []
export function onScheduledSearch(listener: (mission: any) => unknown): void {
    scheduledListeners.push(listener)
}

/**
 * Available drivers silent for `offlineAfterMinutes` (no position, since they
 * went available or since the last one) go offline. They are told by socket.
 */
export async function offlineSilentDrivers(options: { now?: Date } = {}): Promise<number> {
    const now = options.now ?? new Date()
    const config = settings()
    const { Driver, DriverLocation } = dispatchModels()
    const rows: { id: number }[] = await sequelize().query(
        `SELECT d.id FROM ${tableOf(Driver)} d
         LEFT JOIN ${tableOf(DriverLocation)} l ON l.driver_id = d.id
         WHERE d.status = :available
           AND COALESCE(GREATEST(l.recorded_at, d.status_changed_at), d.created_at) < :cutoff
         LIMIT 500`,
        {
            replacements: { available: DriverStatus.AVAILABLE, cutoff: new Date(now.getTime() - config.offlineAfterMinutes * MINUTE) },
            type: QueryTypes.SELECT,
        }
    )
    let changed = 0
    for (const { id } of rows) {
        try {
            await setDriverStatus(id, DriverStatus.OFFLINE, { actor: actors.system() })
            changed += 1
        } catch (err) {
            if (!stale(err)) {
                logOnce(`offline of driver ${id}`, err)
            }
        }
    }
    return changed
}

/** A document that expires is announced this long before. */
export const EXPIRING_DAYS = 15

/**
 * Approved documents expiring within `EXPIRING_DAYS`: the driver is told
 * once (`document_expiring`), unless a newer approved one already replaces it.
 */
export async function warnExpiringDocuments(options: { now?: Date } = {}): Promise<number> {
    const now = options.now ?? new Date()
    const wanted = (state.config.documents ?? []).filter((d) => d.expires)
    if (!wanted.length) {
        return 0
    }
    const { Driver, DriverDocument } = dispatchModels()
    const documents = await DriverDocument.findAll({
        where: {
            type: wanted.map((d) => d.key),
            approval: DocumentApproval.APPROVED,
            expiry_notified_at: null,
            expires_at: { [Op.gt]: now, [Op.lte]: new Date(now.getTime() + EXPIRING_DAYS * 24 * 60 * MINUTE) },
        },
        order: [['expires_at', 'ASC']],
        limit: 200,
    })
    let warned = 0
    for (const document of documents) {
        // Marked first: two servers, or a crash after the notice, never tell twice.
        const [marked] = await DriverDocument.update({ expiry_notified_at: now }, { where: { id: document.id, expiry_notified_at: null } })
        if (!marked) {
            continue
        }
        const newer = await DriverDocument.findOne({
            where: {
                driver_id: document.driver_id,
                type: document.type,
                vehicle_id: document.vehicle_id ?? null,
                approval: DocumentApproval.APPROVED,
                expires_at: { [Op.gt]: document.expires_at },
            },
        })
        const driver = newer ? null : await Driver.findByPk(document.driver_id)
        if (!driver) {
            continue
        }
        const label = wanted.find((d) => d.key === document.type)?.label ?? document.type
        notify({
            kind: 'document_expiring',
            to: 'driver',
            user_id: driver.user_id,
            driver: plain(driver),
            data: { document_id: document.id, type: document.type, label, vehicle_id: document.vehicle_id ?? null, expires_at: document.expires_at },
        })
        warned += 1
    }
    return warned
}

export interface TickResult {
    expired: number
    offered: number
    noDriver: number
    started: number
    offline: number
    documents: number
}

/**
 * One turn of the task: expire the offers, start the scheduled missions due,
 * move the searches on; every 30 s put the silent drivers offline, every hour
 * warn of the documents expiring. The tests call it with their own clock.
 */
export async function tick(options: { now?: Date; silent?: boolean; documents?: boolean } = {}): Promise<TickResult> {
    const now = options.now ?? new Date()
    const result: TickResult = { expired: 0, offered: 0, noDriver: 0, started: 0, offline: 0, documents: 0 }
    result.expired = await expireOffers({ now })
    result.started = await startScheduled({ now })
    const searches = await advanceSearches({ now })
    result.offered = searches.offered
    result.noDriver = searches.noDriver
    if (options.silent ?? true) {
        result.offline = await offlineSilentDrivers({ now })
    }
    if (options.documents ?? true) {
        result.documents = await warnExpiringDocuments({ now })
    }
    return result
}

/** The task: every second on the server holding the lease, never two turns at once in a process. */
const TICK_MS = 1000
const SILENT_EVERY_MS = 30 * SECOND
const DOCUMENTS_EVERY_MS = 60 * MINUTE
let timer: NodeJS.Timeout | null = null
let running = false
let lastSilent = 0
let lastDocuments = 0

export function startTask(): void {
    if (timer) {
        return
    }
    timer = setInterval(() => {
        if (running) {
            return
        }
        running = true
        runExclusive('eth_dispatch.tick', { ttlMs: TICK_MS - 100, release: false }, async () => {
            const silent = Date.now() - lastSilent >= SILENT_EVERY_MS
            if (silent) {
                lastSilent = Date.now()
            }
            const documents = Date.now() - lastDocuments >= DOCUMENTS_EVERY_MS
            if (documents) {
                lastDocuments = Date.now()
            }
            return tick({ silent, documents })
        })
            .catch((err) => logOnce('tick', err))
            .finally(() => {
                running = false
            })
    }, TICK_MS)
    timer.unref?.()
}

export function stopTask(): void {
    if (timer) {
        clearInterval(timer)
        timer = null
    }
}

/**
 * The available drivers around a point, for the customer's map: positions
 * rounded to about 100 m and no driver id, so a driver can't be followed.
 */
export async function nearbyDrivers(
    point: unknown,
    options: { vehicleType?: string | null; radiusMeters?: number; limit?: number; now?: Date } = {}
): Promise<{ lat: number; lng: number; heading: number | null; vehicle_type: string | null }[]> {
    const center = toPoint(point)
    if (!center) {
        throw new DispatchError('invalid_point', 422, { field: 'point' })
    }
    const config = settings()
    const now = options.now ?? new Date()
    const { Driver, DriverVehicle, DriverLocation } = dispatchModels()
    const rows: any[] = await sequelize().query(
        `SELECT ST_AsGeoJSON(l.position)::json AS position, l.heading, v.vehicle_type
         FROM ${tableOf(Driver)} d
         JOIN ${tableOf(DriverLocation)} l ON l.driver_id = d.id
         LEFT JOIN ${tableOf(DriverVehicle)} v ON v.id = d.active_vehicle_id AND v.driver_id = d.id
         WHERE d.status = :available
           AND d.approval = :approved
           AND l.recorded_at >= :freshSince
           AND ST_DWithin(l.position, ${geographySql(center)}, :radius)
           ${options.vehicleType ? 'AND v.vehicle_type = :vehicleType' : ''}
         ORDER BY ST_Distance(l.position, ${geographySql(center)}) ASC
         LIMIT :limit`,
        {
            replacements: {
                available: DriverStatus.AVAILABLE,
                approved: DriverApproval.APPROVED,
                freshSince: new Date(now.getTime() - config.freshSeconds * SECOND),
                radius: Math.min(options.radiusMeters ?? config.radiusMeters, 20000),
                vehicleType: options.vehicleType ?? null,
                limit: Math.min(Math.max(options.limit ?? 20, 1), 50),
            },
            type: QueryTypes.SELECT,
        }
    )
    return rows.map((row) => ({
        ...latLng(row.position as GeoPoint, 3)!,
        heading: row.heading === null || row.heading === undefined ? null : Math.round(Number(row.heading) / 15) * 15,
        vehicle_type: row.vehicle_type ?? null,
    }))
}

/** A move someone else made first (accepted, cancelled meanwhile): nothing to log. */
/** Which search of the mission runs: its start (a mission searching always has one; its creation for an old row). */
function searchOf(mission: any): Date {
    return new Date(mission.search_started_at ?? mission.created_at)
}

function stale(err: any): boolean {
    return err instanceof DispatchError && err.status === 409
}

/** The same failure every second is logged once a minute. */
const logged = new Map<string, number>()
function logOnce(what: string, err: any): void {
    const message = `${what}: ${err?.message || err}`
    const last = logged.get(message) ?? 0
    if (Date.now() - last < MINUTE) {
        return
    }
    logged.set(message, Date.now())
    console.error(`[ETHDispatchLeaf] Dispatch task, ${message}`)
}
