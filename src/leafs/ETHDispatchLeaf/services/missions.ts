import type { Transaction } from 'sequelize'

import { DispatchError, violatedConstraint } from './errors.js'
import { afterCommit, emitToUser, notify, plain, withTransaction } from './events.js'
import { latLng, requirePoint } from './geo.js'
import { completionLines, ledger } from './ledger.js'
import { closePendingOffers, distanceFrom, lockDriver, releaseDriver } from './drivers.js'
import {
    Actor,
    actors,
    DriverApproval,
    DriverStatus,
    isActive,
    MissionStatus,
    noticesFor,
    OfferStatus,
    refusal,
} from './machine.js'
import { DispatchNotice, dispatchModels, settings, state } from './options.js'

// ──────────────────────────────────────────────────────────────────────────
// The missions: created by the project, moved only by `transition()`.
//
// Lock order, everywhere: the mission, then the driver, then the offers. Two
// requests on the same mission wait for each other; none waits in a circle.
// ──────────────────────────────────────────────────────────────────────────

/** The index that keeps a driver to one mission in progress. */
export const ONE_ACTIVE_INDEX = 'missions_one_active_per_driver'

/** What a project gives `createMission`: the leaf's columns, plus its own (`quote_id`…). */
export interface MissionInput {
    user_id: number
    pickup: unknown
    dropoff: unknown
    pickup_address?: string | null
    pickup_note?: string | null
    dropoff_address?: string | null
    dropoff_note?: string | null
    vehicle_type?: string | null
    scheduled_at?: Date | string | null
    cash_to_collect?: number
    cash_to_pay?: number
    driver_earning?: number
    [column: string]: unknown
}

const AMOUNTS = ['cash_to_collect', 'cash_to_pay', 'driver_earning'] as const

/** The columns the leaf writes itself: a payload can't set them. */
const LEAF_COLUMNS = [
    'id',
    'status',
    'driver_id',
    'currency',
    'cancelled_by',
    'cancel_reason',
    'search_started_at',
    'accepted_at',
    'arrived_at_pickup_at',
    'picked_up_at',
    'arrived_at_dropoff_at',
    'completed_at',
    'cancelled_at',
]

/**
 * Creates a mission: `searching` now, or `scheduled` with `scheduled_at`. The
 * project has priced it: the amounts are its own, integers in the smallest
 * unit of the currency.
 */
export async function createMission(payload: MissionInput, options: { transaction?: Transaction | null; actor?: Actor; now?: Date } = {}): Promise<any> {
    const now = options.now ?? new Date()
    if (!Number.isInteger(payload?.user_id) || payload.user_id <= 0) {
        throw new DispatchError('invalid_mission', 422, { field: 'user_id' })
    }
    const pickup = requirePoint(payload.pickup, 'pickup')
    const dropoff = requirePoint(payload.dropoff, 'dropoff')

    const types = state.config.vehicleTypes ?? []
    if (payload.vehicle_type && !types.some((t) => t.key === payload.vehicle_type)) {
        throw new DispatchError('invalid_mission', 422, { field: 'vehicle_type' })
    }
    for (const field of AMOUNTS) {
        const value = payload[field]
        if (value !== undefined && (!Number.isInteger(value) || (value as number) < 0)) {
            throw new DispatchError('invalid_mission', 422, { field })
        }
    }

    let scheduledAt: Date | null = null
    if (payload.scheduled_at) {
        scheduledAt = new Date(payload.scheduled_at)
        if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= now.getTime()) {
            throw new DispatchError('invalid_mission', 422, { field: 'scheduled_at' })
        }
    }

    const own: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(payload)) {
        if (!LEAF_COLUMNS.includes(key)) {
            own[key] = value
        }
    }

    const { Mission } = dispatchModels()
    const status = scheduledAt ? MissionStatus.SCHEDULED : MissionStatus.SEARCHING
    const actor = options.actor ?? actors.client(payload.user_id)

    return withTransaction(options.transaction, async (transaction) => {
        const mission = await Mission.create(
            {
                ...own,
                pickup,
                dropoff,
                vehicle_type: payload.vehicle_type || null,
                scheduled_at: scheduledAt,
                status,
                driver_id: null,
                currency: settings().currency,
                search_started_at: status === MissionStatus.SEARCHING ? now : null,
            },
            { transaction }
        )
        await writeHistory(mission, null, status, actor, null, transaction)
        await state.config.onTransition?.({ mission, from: null, to: status, actor, reason: null, transaction, notices: [] })
        afterCommit(transaction, () => emitToUser(mission.user_id, 'dispatch:mission', missionPayload(mission, 'client')))
        return mission
    })
}

async function writeHistory(mission: any, from: string | null, to: string, actor: Actor, reason: string | null, transaction: Transaction, driverId?: number | null) {
    const { MissionStatusHistory } = dispatchModels()
    await MissionStatusHistory.create(
        {
            mission_id: mission.id,
            from_status: from,
            to_status: to,
            actor: actor.kind,
            actor_id: actor.id ?? null,
            driver_id: driverId === undefined ? (mission.driver_id ?? null) : driverId,
            reason,
        },
        { transaction }
    )
}

const idOf = (mission: any): number => (typeof mission === 'number' ? mission : Number(mission?.id))

async function lockMission(missionId: number, transaction: Transaction): Promise<any> {
    const { Mission } = dispatchModels()
    const mission = await Mission.findByPk(missionId, { transaction, lock: transaction.LOCK.UPDATE })
    if (!mission) {
        throw new DispatchError('mission_not_found', 404, { mission_id: missionId })
    }
    return mission
}

export interface TransitionOptions {
    actor: Actor
    /** Why: a cancellation's reason (`no_show`, `safety`…), a withdrawal's. */
    reason?: string | null
    transaction?: Transaction | null
    now?: Date
}

/**
 * Moves a mission, the only way its status changes: locks it, checks the
 * rule (409 invalid_transition, 422 too_far), writes the mission and its
 * history, the ledger on completion, the driver's status, closes the offers,
 * calls `onTransition` in the transaction; after the commit, the sockets and
 * `notify`.
 */
export async function transition(mission: any, to: MissionStatus | string, options: TransitionOptions): Promise<any> {
    return withTransaction(options.transaction, async (transaction) => {
        const locked = await lockMission(idOf(mission), transaction)
        return applyTransition(locked, to as MissionStatus, options, transaction, null)
    })
}

/**
 * Accepts an offer: the driver takes a searching mission. Locks the mission,
 * then the driver, then the offer. The first of two drivers accepting at once
 * wins; the second gets a 409 mission_taken. An expired offer, a 410.
 */
export async function acceptOffer(offerId: number, driverId: number, options: { transaction?: Transaction | null; now?: Date } = {}): Promise<any> {
    const { MissionOffer } = dispatchModels()
    return withTransaction(options.transaction, async (transaction) => {
        const found = await MissionOffer.findByPk(offerId, { transaction })
        if (!found || found.driver_id !== driverId) {
            throw new DispatchError('offer_not_found', 404, { offer_id: offerId })
        }
        const mission = await lockMission(found.mission_id, transaction)
        await lockDriver(driverId, transaction)
        const offer = await MissionOffer.findByPk(offerId, { transaction, lock: transaction.LOCK.UPDATE })
        return applyTransition(mission, MissionStatus.EN_ROUTE_TO_PICKUP, { actor: actors.driver(driverId), now: options.now }, transaction, offer)
    })
}

/** Declines an offer: the driver won't be offered this mission again. */
export async function declineOffer(offerId: number, driverId: number, options: { transaction?: Transaction | null; now?: Date } = {}): Promise<any> {
    const { MissionOffer } = dispatchModels()
    const now = options.now ?? new Date()
    return withTransaction(options.transaction, async (transaction) => {
        const offer = await MissionOffer.findByPk(offerId, { transaction, lock: transaction.LOCK.UPDATE })
        if (!offer || offer.driver_id !== driverId) {
            throw new DispatchError('offer_not_found', 404, { offer_id: offerId })
        }
        if (offer.status !== OfferStatus.PENDING) {
            return offer
        }
        await offer.update({ status: OfferStatus.DECLINED, responded_at: now }, { transaction })
        return offer
    })
}

/** Cancels a mission and closes its offers. */
export async function cancelMission(mission: any, options: { by: Actor; reason?: string | null; transaction?: Transaction | null; now?: Date }): Promise<any> {
    return transition(mission, MissionStatus.CANCELLED, { actor: options.by, reason: options.reason ?? null, transaction: options.transaction, now: options.now })
}

/**
 * Gives a scheduled mission to a driver (staff). The driver starts it from
 * `startBeforeMinutes` before its time. Not a move: the status stays scheduled.
 */
export async function assignDriver(mission: any, driverId: number | null, options: { actor?: Actor; transaction?: Transaction | null } = {}): Promise<any> {
    return withTransaction(options.transaction, async (transaction) => {
        const locked = await lockMission(idOf(mission), transaction)
        if (locked.status !== MissionStatus.SCHEDULED) {
            throw new DispatchError('invalid_transition', 409, { from: locked.status, code: 'not_scheduled' })
        }
        let driver: any = null
        if (driverId !== null) {
            driver = await lockDriver(driverId, transaction)
            if (driver.approval !== DriverApproval.APPROVED) {
                throw new DispatchError('driver_not_approved', 409, { driver_id: driverId })
            }
        }
        await locked.update({ driver_id: driverId }, { transaction })
        if (driver) {
            afterCommit(transaction, () => {
                emitToUser(driver.user_id, 'dispatch:mission', missionPayload(locked))
                notify({ kind: 'scheduled_assigned', to: 'driver', user_id: driver.user_id, mission: plain(locked), driver: plain(driver) })
            })
        }
        return locked
    })
}

/** The time column each status stamps. */
const STAMPS: Partial<Record<MissionStatus, string>> = {
    [MissionStatus.EN_ROUTE_TO_PICKUP]: 'accepted_at',
    [MissionStatus.AT_PICKUP]: 'arrived_at_pickup_at',
    [MissionStatus.EN_ROUTE_TO_DROPOFF]: 'picked_up_at',
    [MissionStatus.AT_DROPOFF]: 'arrived_at_dropoff_at',
    [MissionStatus.COMPLETED]: 'completed_at',
    [MissionStatus.CANCELLED]: 'cancelled_at',
}

/**
 * Checks an accepting driver's offer: 410 expired, 409 taken. A pending offer
 * past its time is refused as expired; the task writes the expiry.
 */
function checkOffer(mission: any, offer: any, driverId: number, now: Date): void {
    if (!offer || offer.driver_id !== driverId || offer.mission_id !== mission.id) {
        throw new DispatchError('offer_not_found', 404)
    }
    const late = offer.status === OfferStatus.PENDING && new Date(offer.expires_at).getTime() <= now.getTime()
    if (late || offer.status === OfferStatus.EXPIRED) {
        throw new DispatchError('offer_expired', 410, { offer_id: offer.id })
    }
    if (mission.status !== MissionStatus.SEARCHING || offer.status === OfferStatus.CLOSED) {
        throw new DispatchError(mission.status === MissionStatus.CANCELLED ? 'mission_cancelled' : 'mission_taken', 409, { mission_id: mission.id })
    }
    if (offer.status !== OfferStatus.PENDING) {
        throw new DispatchError('invalid_transition', 409, { offer_status: offer.status })
    }
}

async function applyTransition(mission: any, to: MissionStatus, options: TransitionOptions, transaction: Transaction, offer: any): Promise<any> {
    const now = options.now ?? new Date()
    const config = settings()
    const { actor } = options
    const reason = options.reason ?? null
    const from = mission.status as MissionStatus
    const accepting = from === MissionStatus.SEARCHING && to === MissionStatus.EN_ROUTE_TO_PICKUP

    // The driver taking the mission: locked after the mission, before the offers.
    let driver: any = null
    if (accepting) {
        if (actor.kind !== 'driver' || !actor.id) {
            throw new DispatchError('invalid_transition', 409, { from, to, code: 'no_rule' })
        }
        driver = await lockDriver(actor.id, transaction)
        if (!offer) {
            const { MissionOffer } = dispatchModels()
            offer = await MissionOffer.findOne({ where: { mission_id: mission.id, driver_id: actor.id }, transaction, lock: transaction.LOCK.UPDATE })
        }
        checkOffer(mission, offer, actor.id, now)
    } else if (offer && mission.status !== MissionStatus.SEARCHING) {
        throw new DispatchError(mission.status === MissionStatus.CANCELLED ? 'mission_cancelled' : 'mission_taken', 409, { mission_id: mission.id })
    }

    const refused = refusal(mission, to, actor, config, now, reason)
    if (refused) {
        throw new DispatchError('invalid_transition', 409, { from, to, code: refused })
    }

    // Arrival is declared on the spot only, from a fresh position.
    if (actor.kind === 'driver' && (to === MissionStatus.AT_PICKUP || to === MissionStatus.AT_DROPOFF)) {
        const point = to === MissionStatus.AT_PICKUP ? mission.pickup : mission.dropoff
        const limit = to === MissionStatus.AT_PICKUP ? config.pickupMeters : config.dropoffMeters
        const distance = await distanceFrom(actor.id!, point, { transaction, now })
        if (!distance || !distance.fresh) {
            throw new DispatchError('location_stale', 422, { fresh_seconds: config.freshSeconds })
        }
        if (distance.meters > limit) {
            throw new DispatchError('too_far', 422, { meters: Math.round(distance.meters), limit })
        }
    }

    const previousDriverId: number | null = mission.driver_id ?? null
    const changes: Record<string, unknown> = { status: to }
    const stamp = STAMPS[to]
    if (stamp) {
        changes[stamp] = now
    }

    if (to === MissionStatus.EN_ROUTE_TO_PICKUP) {
        const driverId = accepting ? actor.id! : previousDriverId!
        driver ??= await lockDriver(driverId, transaction)
        if (driver.approval !== DriverApproval.APPROVED) {
            throw new DispatchError('driver_not_approved', 409, { driver_id: driverId })
        }
        if (accepting && driver.status !== DriverStatus.AVAILABLE) {
            throw new DispatchError('driver_not_available', 409, { status: driver.status })
        }
        changes.driver_id = driverId
    }

    // Back to searching: without the driver who withdrew, a new search clock.
    if (to === MissionStatus.SEARCHING) {
        changes.driver_id = null
        changes.search_started_at = now
        for (const column of ['accepted_at', 'arrived_at_pickup_at']) {
            changes[column] = null
        }
    }
    if (to === MissionStatus.CANCELLED) {
        changes.cancelled_by = actor.kind
        changes.cancel_reason = reason
    }

    try {
        await mission.update(changes, { transaction })
    } catch (err) {
        if (violatedConstraint(err) === ONE_ACTIVE_INDEX) {
            throw new DispatchError('driver_busy', 409, { driver_id: changes.driver_id })
        }
        throw err
    }

    await writeHistory(mission, from, to, actor, reason, transaction, to === MissionStatus.SEARCHING ? previousDriverId : undefined)

    // The offers: the accepted one, and every other pending one closed.
    const closed = await closeOffers(mission, transaction, accepting ? offer : null, now, to)

    // On a mission, the driver is offered nothing else.
    if (driver) {
        await driver.update({ status: DriverStatus.ON_MISSION, status_changed_at: now }, { transaction })
        await closePendingOffers(driver, transaction)
    }

    // The ledger, in the same transaction as the completion.
    if (to === MissionStatus.COMPLETED && previousDriverId) {
        for (const line of completionLines(mission)) {
            await ledger.add(previousDriverId, line, { transaction })
        }
    }

    // A driver who no longer holds the mission is free, or offline when something stops them.
    let released: any = null
    if (previousDriverId && isActive(from) && !isActive(to)) {
        released = await lockDriver(previousDriverId, transaction)
        await releaseDriver(released, transaction)
    }

    // The notices, built in the transaction: `onTransition` receives them (a project's outbox
    // writes them in the same commit), `notify` the same ones after the commit.
    const driverForNotice = driver ?? released ?? (previousDriverId ? { id: previousDriverId } : null)
    const driverUserId = await driverUserIdOf(driverForNotice, transaction)
    const notices: DispatchNotice[] = noticesFor(from, to, actor, Boolean(previousDriverId || driver)).map((notice) => ({
        kind: notice.kind,
        to: notice.to,
        user_id: notice.to === 'client' ? mission.user_id : driverUserId,
        mission: plain(mission),
        driver: driverForNotice ? plain(driverForNotice) : null,
        transition: { from, to, actor: actor.kind },
    }))

    await state.config.onTransition?.({ mission, from, to, actor, reason, transaction, notices })

    afterCommit(transaction, async () => {
        emitToUser(mission.user_id, 'dispatch:mission', missionPayload(mission, 'client'))
        if (driverUserId) {
            emitToUser(driverUserId, 'dispatch:mission', missionPayload(mission))
        }
        for (const offerClosed of closed) {
            emitToUser(offerClosed.user_id, 'dispatch:offer_closed', { offer_id: offerClosed.offer_id, mission_id: mission.id, status: OfferStatus.CLOSED })
        }
        for (const notice of notices) {
            notify(notice)
        }
    })

    return mission
}

/** The account behind a driver row, read if only its id is known. */
async function driverUserIdOf(driver: any, transaction?: Transaction): Promise<number | null> {
    if (!driver) {
        return null
    }
    if (driver.user_id) {
        return driver.user_id
    }
    const { Driver } = dispatchModels()
    const row = await Driver.findByPk(driver.id, { transaction })
    return row?.user_id ?? null
}

/**
 * Settles the mission's offers after a move: the accepted one is accepted,
 * the other pending ones closed when the mission leaves `searching`. Returns
 * who to tell.
 */
async function closeOffers(mission: any, transaction: Transaction, accepted: any, now: Date, to: MissionStatus): Promise<{ offer_id: number; user_id: number }[]> {
    const { MissionOffer, Driver } = dispatchModels()
    if (accepted) {
        await accepted.update({ status: OfferStatus.ACCEPTED, responded_at: now }, { transaction })
    }
    if (to === MissionStatus.SEARCHING) {
        return []
    }
    const pending = await MissionOffer.findAll({ where: { mission_id: mission.id, status: OfferStatus.PENDING }, transaction, lock: transaction.LOCK.UPDATE })
    const told: { offer_id: number; user_id: number }[] = []
    for (const offer of pending) {
        await offer.update({ status: OfferStatus.CLOSED, responded_at: now }, { transaction })
        const driver = await Driver.findByPk(offer.driver_id, { transaction })
        if (driver) {
            told.push({ offer_id: offer.id, user_id: driver.user_id })
        }
    }
    return told
}

/** Who receives a mission: its customer, its driver, or a driver it is offered to. */
export type MissionAudience = 'client' | 'driver' | 'offer'

/**
 * The mission as the apps receive it: points as `{ lat, lng }`, without the columns the project
 * keeps from that audience (`hiddenFields`). An offered driver gets what the driver gets, less
 * the `offer` fields.
 */
export function missionPayload(mission: any, audience: MissionAudience = 'driver'): Record<string, unknown> {
    const row = plain(mission)
    const payload: Record<string, unknown> = { ...row, pickup: latLng(row.pickup), dropoff: latLng(row.dropoff) }
    const hidden = state.config.hiddenFields
    const fields = audience === 'client' ? hidden?.client : audience === 'offer' ? [...(hidden?.driver ?? []), ...(hidden?.offer ?? [])] : hidden?.driver
    for (const field of fields ?? []) {
        delete payload[field]
    }
    return payload
}

/** The position of the driver of a mission in progress, for the customer: null otherwise. */
export async function currentPosition(mission: any): Promise<{ lat: number; lng: number; heading: number | null; recorded_at: Date } | null> {
    if (!isActive(mission?.status) || !mission.driver_id) {
        return null
    }
    const { DriverLocation } = dispatchModels()
    const location = await DriverLocation.findByPk(mission.driver_id)
    if (!location) {
        return null
    }
    return { ...latLng(location.position)!, heading: location.heading ?? null, recorded_at: location.recorded_at }
}
