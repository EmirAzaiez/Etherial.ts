import { QueryTypes } from 'sequelize'
import type { Transaction } from 'sequelize'

import { DocumentApproval } from '../models/DriverDocument.js'
import { VehicleApproval } from '../models/DriverVehicle.js'
import { DispatchError } from './errors.js'
import { afterCommit, emitToUser, notify, plain, withTransaction } from './events.js'
import { geographySql, GeoPoint, latLng, toPoint } from './geo.js'
import { ledger, overDebtLimit } from './ledger.js'
import { ACTIVE_STATUSES, Actor, DriverApproval, DriverStatus, OfferStatus } from './machine.js'
import { debtLimit, dispatchModels, sequelize, settings, state, tableOf } from './options.js'

// ──────────────────────────────────────────────────────────────────────────
// The drivers: may they go available, their status, their position.
// ──────────────────────────────────────────────────────────────────────────

export type ProblemCode =
    | 'not_approved'
    | 'suspended'
    | 'no_vehicle'
    | 'vehicle_not_approved'
    | 'vehicle_type_missing'
    | 'document_missing'
    | 'document_pending'
    | 'document_expired'
    | 'debt_limit'
    | 'project'

/** Why a driver may not go available. The app translates `code`; `message` is the fallback. */
export interface AvailabilityProblem {
    code: ProblemCode
    message: string
    /** The document's key and label, the balance and the limit… */
    data?: Record<string, unknown>
}

const MESSAGES: Record<Exclude<ProblemCode, 'project'>, string> = {
    not_approved: 'Your account is not approved yet.',
    suspended: 'Your account is suspended.',
    no_vehicle: 'Choose the vehicle you drive.',
    vehicle_not_approved: 'Your vehicle is not approved yet.',
    vehicle_type_missing: 'Your vehicle has no type yet: staff set it.',
    document_missing: 'A document is missing.',
    document_pending: 'A document is waiting for approval.',
    document_expired: 'A document has expired.',
    debt_limit: 'Settle your balance before going online again.',
}

const problem = (code: Exclude<ProblemCode, 'project'>, data?: Record<string, unknown>): AvailabilityProblem => ({ code, message: MESSAGES[code], ...(data ? { data } : {}) })

/**
 * Every reason the driver may not go available, all at once so the app shows
 * them together: the account approved, an approved active vehicle, the
 * config's documents approved and valid, a debt under the limit, and the
 * project's `canGoOnline`. The project's check is left out when a mission
 * ends (`withProject: false`): it judges the request, not the driver.
 */
export async function availabilityProblems(
    driver: any,
    options: { transaction?: Transaction | null; appVersion?: string | null; withProject?: boolean; now?: Date } = {}
): Promise<AvailabilityProblem[]> {
    const { DriverVehicle, DriverDocument } = dispatchModels()
    const transaction = options.transaction ?? undefined
    const now = options.now ?? new Date()
    const problems: AvailabilityProblem[] = []

    if (driver.approval === DriverApproval.SUSPENDED) {
        problems.push(problem('suspended', driver.approval_note ? { note: driver.approval_note } : undefined))
    } else if (driver.approval !== DriverApproval.APPROVED) {
        problems.push(problem('not_approved'))
    }

    const vehicle = driver.active_vehicle_id ? await DriverVehicle.findByPk(driver.active_vehicle_id, { transaction }) : null
    if (!vehicle || vehicle.driver_id !== driver.id || !vehicle.active) {
        problems.push(problem('no_vehicle'))
    } else if (vehicle.approval !== VehicleApproval.APPROVED) {
        problems.push(problem('vehicle_not_approved'))
    } else if ((state.config.vehicleTypes ?? []).length && !vehicle.vehicle_type) {
        problems.push(problem('vehicle_type_missing'))
    }

    const required = state.config.documents ?? []
    if (required.length) {
        const documents = await DriverDocument.findAll({
            where: { driver_id: driver.id, type: required.map((d) => d.key) },
            order: [['created_at', 'DESC']],
            transaction,
        })
        for (const wanted of required) {
            const data = { key: wanted.key, label: wanted.label }
            // A vehicle's document counts for the active vehicle only.
            const mine = documents.filter((d: any) => d.type === wanted.key && (!wanted.perVehicle || (vehicle && d.vehicle_id === vehicle.id)))
            const approved = mine.filter((d: any) => d.approval === DocumentApproval.APPROVED)
            const valid = approved.filter((d: any) => !wanted.expires || (d.expires_at && new Date(d.expires_at).getTime() > now.getTime()))
            if (valid.length) {
                continue
            }
            if (approved.length) {
                problems.push(problem('document_expired', data))
            } else if (mine.some((d: any) => d.approval === DocumentApproval.PENDING)) {
                problems.push(problem('document_pending', data))
            } else {
                problems.push(problem('document_missing', data))
            }
        }
    }

    const limit = await debtLimit()
    if (limit !== null) {
        const current = await ledger.balance(driver.id, { transaction: options.transaction })
        if (overDebtLimit(current, limit)) {
            problems.push(problem('debt_limit', { balance: current, limit }))
        }
    }

    const canGoOnline = state.config.canGoOnline
    if (canGoOnline && options.withProject !== false) {
        const objection = await canGoOnline(driver, { appVersion: options.appVersion ?? driver.app_version ?? null })
        if (objection) {
            problems.push({ code: 'project', message: objection })
        }
    }

    return problems
}

/** The driver row of an account, or null. */
export async function driverOfUser(userId: number, options: { transaction?: Transaction | null } = {}): Promise<any> {
    const { Driver } = dispatchModels()
    return Driver.findOne({ where: { user_id: userId }, transaction: options.transaction ?? undefined })
}

/** Locks the driver row: always after the mission's, never before (the lock order of the leaf). */
export async function lockDriver(driverId: number, transaction: Transaction): Promise<any> {
    const { Driver } = dispatchModels()
    const driver = await Driver.findByPk(driverId, { transaction, lock: transaction.LOCK.UPDATE })
    if (!driver) {
        throw new DispatchError('driver_not_found', 404, { driver_id: driverId })
    }
    return driver
}

/** Closes the driver's pending offers (offline, on a mission) and tells them after the commit. */
export async function closePendingOffers(driver: any, transaction: Transaction): Promise<void> {
    const { MissionOffer } = dispatchModels()
    const offers = await MissionOffer.findAll({ where: { driver_id: driver.id, status: OfferStatus.PENDING }, transaction, lock: transaction.LOCK.UPDATE })
    for (const offer of offers) {
        await offer.update({ status: OfferStatus.CLOSED, responded_at: new Date() }, { transaction })
        afterCommit(transaction, () => emitToUser(driver.user_id, 'dispatch:offer_closed', { offer_id: offer.id, mission_id: offer.mission_id, status: OfferStatus.CLOSED }))
    }
}

/**
 * The driver goes `available` or `offline`. Available is refused with every
 * reason at once (422 cannot_go_online); neither is possible during a mission
 * (409 on_mission): the mission's end decides.
 */
export async function setDriverStatus(
    driverId: number,
    status: DriverStatus.AVAILABLE | DriverStatus.OFFLINE | 'available' | 'offline',
    options: { appVersion?: string | null; actor?: Actor; transaction?: Transaction | null } = {}
): Promise<any> {
    if (status !== DriverStatus.AVAILABLE && status !== DriverStatus.OFFLINE) {
        throw new DispatchError('invalid_status', 422, { status })
    }
    return withTransaction(options.transaction, async (transaction) => {
        const driver = await lockDriver(driverId, transaction)
        if (driver.status === DriverStatus.ON_MISSION) {
            throw new DispatchError('on_mission', 409)
        }

        if (status === DriverStatus.AVAILABLE) {
            const problems = await availabilityProblems(driver, { transaction, appVersion: options.appVersion })
            if (problems.length) {
                throw new DispatchError('cannot_go_online', 422, { reasons: problems })
            }
        } else {
            await closePendingOffers(driver, transaction)
        }

        const changed = driver.status !== status
        await driver.update(
            {
                status,
                ...(options.appVersion !== undefined ? { app_version: options.appVersion } : {}),
                ...(changed ? { status_changed_at: new Date() } : {}),
            },
            { transaction }
        )
        // Told when someone else did it: the task, the staff.
        if (changed && options.actor && options.actor.kind !== 'driver') {
            afterCommit(transaction, () => emitToUser(driver.user_id, 'dispatch:driver', driverPayload(driver)))
        }
        return driver
    })
}

/**
 * A mission ended for this driver (completed, cancelled, withdrawn): back to
 * available, or offline when something now stops them (a document expired,
 * suspended, over the debt limit). Inside the mission's transaction.
 */
export async function releaseDriver(driver: any, transaction: Transaction): Promise<{ status: DriverStatus; problems: AvailabilityProblem[] }> {
    const problems = await availabilityProblems(driver, { transaction, withProject: false })
    const status = problems.length ? DriverStatus.OFFLINE : DriverStatus.AVAILABLE
    await driver.update({ status, status_changed_at: new Date() }, { transaction })

    afterCommit(transaction, () => emitToUser(driver.user_id, 'dispatch:driver', driverPayload(driver)))
    const debt = problems.find((p) => p.code === 'debt_limit')
    if (debt) {
        afterCommit(transaction, () => notify({ kind: 'debt_limit_reached', to: 'driver', user_id: driver.user_id, driver: plain(driver), data: debt.data }))
    }
    return { status, problems }
}

/** A position the app sends. `recorded_at` defaults to now. */
export interface LocationInput {
    lat?: number
    lng?: number
    latitude?: number
    longitude?: number
    heading?: number | null
    speed?: number | null
    accuracy?: number | null
    recorded_at?: string | Date | null
}

const finiteOrNull = (value: unknown): number | null => (value === null || value === undefined || value === '' ? null : Number.isFinite(Number(value)) ? Number(value) : null)

/** The last time the client of each mission was sent its driver's position: at most every 2 s. */
const lastSent = new Map<number, number>()
const SEND_EVERY_MS = 2000

/**
 * One position, or a batch the app kept while in the background. The latest
 * becomes the driver's position (an older one never overwrites a newer one);
 * during a mission every point goes to its trace, and the customer receives
 * the latest. An offline driver's positions are dropped: they are not followed.
 */
export async function recordLocation(driverId: number, input: LocationInput | LocationInput[], options: { now?: Date } = {}): Promise<{ recorded: number }> {
    const now = options.now ?? new Date()
    const points = (Array.isArray(input) ? input : [input])
        .map((raw) => {
            const point = toPoint(raw)
            const at = raw?.recorded_at ? new Date(raw.recorded_at) : now
            if (!point || Number.isNaN(at.getTime())) {
                return null
            }
            // A phone's clock ahead of ours doesn't make a point newer than now.
            const recordedAt = at.getTime() > now.getTime() ? now : at
            return { point, recorded_at: recordedAt, heading: finiteOrNull(raw.heading), speed: finiteOrNull(raw.speed), accuracy: finiteOrNull(raw.accuracy) }
        })
        .filter((p): p is NonNullable<typeof p> => p !== null)
        .sort((a, b) => a.recorded_at.getTime() - b.recorded_at.getTime())

    if (!points.length) {
        throw new DispatchError('invalid_point', 422, { field: 'location' })
    }

    const { Driver, DriverLocation, Mission, MissionRoutePoint } = dispatchModels()
    const latest = points[points.length - 1]

    const sent = await withTransaction(null, async (transaction) => {
        const driver = await Driver.findByPk(driverId, { transaction })
        if (!driver) {
            throw new DispatchError('driver_not_found', 404, { driver_id: driverId })
        }
        if (driver.status === DriverStatus.OFFLINE) {
            return null
        }

        const values = { position: latest.point, heading: latest.heading, speed: latest.speed, accuracy: latest.accuracy, recorded_at: latest.recorded_at }
        const current = await DriverLocation.findByPk(driverId, { transaction, lock: transaction.LOCK.UPDATE })
        if (!current) {
            await DriverLocation.create({ driver_id: driverId, ...values }, { transaction })
        } else if (new Date(current.recorded_at).getTime() < latest.recorded_at.getTime()) {
            await current.update(values, { transaction })
        }

        if (driver.status !== DriverStatus.ON_MISSION) {
            return { driver, mission: null }
        }
        const mission = await Mission.findOne({ where: { driver_id: driverId, status: ACTIVE_STATUSES }, transaction })
        if (!mission) {
            return { driver, mission: null }
        }
        const since = mission.accepted_at ? new Date(mission.accepted_at).getTime() : 0
        const trace = points.filter((p) => p.recorded_at.getTime() >= since)
        if (trace.length) {
            await MissionRoutePoint.bulkCreate(
                trace.map((p) => ({ mission_id: mission.id, position: p.point, recorded_at: p.recorded_at })),
                { transaction }
            )
        }
        return { driver, mission }
    })

    if (sent?.mission) {
        const last = lastSent.get(sent.mission.id) ?? 0
        if (now.getTime() - last >= SEND_EVERY_MS) {
            lastSent.set(sent.mission.id, now.getTime())
            emitToUser(sent.mission.user_id, 'dispatch:driver_location', {
                mission_id: sent.mission.id,
                ...latLng(latest.point),
                heading: latest.heading,
                recorded_at: latest.recorded_at,
            })
        }
    }
    return { recorded: sent ? points.length : 0 }
}

/** How far the driver's last position is from `point`, and whether it is fresh. Null without a position. */
export async function distanceFrom(
    driverId: number,
    point: GeoPoint,
    options: { transaction?: Transaction | null; now?: Date } = {}
): Promise<{ meters: number; recorded_at: Date; fresh: boolean } | null> {
    const { DriverLocation } = dispatchModels()
    const rows: any[] = await sequelize().query(
        `SELECT ST_Distance(position, ${geographySql(point)}) AS meters, recorded_at FROM ${tableOf(DriverLocation)} WHERE driver_id = :driverId`,
        { replacements: { driverId }, type: QueryTypes.SELECT, transaction: options.transaction ?? undefined }
    )
    if (!rows.length) {
        return null
    }
    const recordedAt = new Date(rows[0].recorded_at)
    const now = options.now ?? new Date()
    return { meters: Number(rows[0].meters), recorded_at: recordedAt, fresh: now.getTime() - recordedAt.getTime() <= settings().freshSeconds * 1000 }
}

/** The driver as their own app and the socket see them. */
export function driverPayload(driver: any): Record<string, unknown> {
    const row = plain(driver)
    return {
        id: row.id,
        user_id: row.user_id,
        status: row.status,
        approval: row.approval,
        approval_note: row.approval_note ?? null,
        active_vehicle_id: row.active_vehicle_id ?? null,
    }
}
