import type { Transaction } from 'sequelize'

import { DocumentApproval } from '../models/DriverDocument.js'
import { LedgerEntryType } from '../models/DriverLedgerEntry.js'
import { VehicleApproval } from '../models/DriverVehicle.js'
import { DispatchError, isDispatchError } from './errors.js'
import { afterCommit, emitToUser, notify, plain, withTransaction } from './events.js'
import { availabilityProblems, driverPayload, lockDriver, setDriverStatus } from './drivers.js'
import { ledger } from './ledger.js'
import { actors, DriverApproval, DriverStatus, MissionStatus } from './machine.js'
import { assignDriver, cancelMission, transition } from './missions.js'
import { adminText, dispatchModels, settings, state } from './options.js'

// ──────────────────────────────────────────────────────────────────────────
// What the staff does, whatever the screen: the back-office's actions call
// these, a project's own tools can too. `by` is the staff member's user id,
// kept in the missions' history and the ledger.
// ──────────────────────────────────────────────────────────────────────────

const noteOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

/**
 * An available driver whom something now stops (a rejected car, a
 * suspension) goes offline. With an actor, the driver's app is told by
 * `setDriverStatus`; without, the caller tells it.
 */
async function offlineIfStopped(driver: any, actor: ReturnType<typeof actors.support> | undefined, transaction: Transaction): Promise<boolean> {
    if (driver.status !== DriverStatus.AVAILABLE) {
        return false
    }
    const problems = await availabilityProblems(driver, { transaction, withProject: false })
    if (!problems.length) {
        return false
    }
    await setDriverStatus(driver.id, DriverStatus.OFFLINE, { actor, transaction })
    return true
}

/** The driver may drive once their vehicle and documents are approved too. */
export async function approveDriver(driverId: number, options: { by?: number | null; note?: string | null } = {}): Promise<any> {
    return withTransaction(null, async (transaction) => {
        const driver = await lockDriver(driverId, transaction)
        if (driver.approval === DriverApproval.APPROVED) {
            throw new DispatchError('already_approved', 409, { driver_id: driverId })
        }
        await driver.update({ approval: DriverApproval.APPROVED, approved_at: new Date(), approval_note: noteOf(options.note) }, { transaction })
        afterCommit(transaction, () => {
            emitToUser(driver.user_id, 'dispatch:driver', driverPayload(driver))
            notify({ kind: 'approved', to: 'driver', user_id: driver.user_id, driver: plain(driver) })
        })
        return driver
    })
}

/**
 * Stops a driver, with the reason they will read. Available, they go offline
 * at once; on a mission, they finish it and go offline at its end.
 */
export async function suspendDriver(driverId: number, options: { by?: number | null; note?: string | null } = {}): Promise<any> {
    const note = noteOf(options.note)
    if (!note) {
        throw new DispatchError('note_required', 422)
    }
    return withTransaction(null, async (transaction) => {
        const driver = await lockDriver(driverId, transaction)
        if (driver.approval === DriverApproval.SUSPENDED) {
            throw new DispatchError('already_suspended', 409, { driver_id: driverId })
        }
        await driver.update({ approval: DriverApproval.SUSPENDED, approval_note: note }, { transaction })
        await offlineIfStopped(driver, undefined, transaction)
        afterCommit(transaction, () => {
            emitToUser(driver.user_id, 'dispatch:driver', driverPayload(driver))
            notify({ kind: 'suspended', to: 'driver', user_id: driver.user_id, driver: plain(driver), data: { note } })
        })
        return driver.reload({ transaction })
    })
}

/** Takes an available driver offline: a phone left on in a pocket, a driver who went home. */
export async function setDriverOffline(driverId: number, options: { by?: number | null } = {}): Promise<any> {
    return setDriverStatus(driverId, DriverStatus.OFFLINE, { actor: actors.support(options.by ?? null) })
}

export type Review = 'approve' | 'reject'

/** A vehicle checked by the staff. Rejected, the reason is required, and the driver driving it goes offline. */
export async function reviewVehicle(vehicleId: number, review: Review, options: { by?: number | null; reason?: string | null } = {}): Promise<any> {
    const reason = noteOf(options.reason)
    if (review === 'reject' && !reason) {
        throw new DispatchError('reason_required', 422)
    }
    const { DriverVehicle } = dispatchModels()
    return withTransaction(null, async (transaction) => {
        // The leaf's lock order: the driver, then what is theirs.
        const found = await DriverVehicle.findByPk(vehicleId, { transaction, attributes: ['id', 'driver_id'] })
        if (!found) {
            throw new DispatchError('vehicle_not_found', 404, { vehicle_id: vehicleId })
        }
        const driver = await lockDriver(found.driver_id, transaction)
        const vehicle = await DriverVehicle.findByPk(vehicleId, { transaction, lock: transaction.LOCK.UPDATE })
        const approval = review === 'approve' ? VehicleApproval.APPROVED : VehicleApproval.REJECTED
        await vehicle.update({ approval, rejection_reason: review === 'approve' ? null : reason }, { transaction })
        if (review === 'reject') {
            await offlineIfStopped(driver, actors.support(options.by ?? null), transaction)
        }
        afterCommit(transaction, () =>
            notify({
                kind: review === 'approve' ? 'vehicle_approved' : 'vehicle_rejected',
                to: 'driver',
                user_id: driver.user_id,
                driver: plain(driver),
                data: { vehicle_id: vehicle.id, plate: vehicle.plate, reason },
            })
        )
        return vehicle
    })
}

/** A document checked by the staff. Rejected, the reason is required, and a driver it now stops goes offline. */
export async function reviewDocument(documentId: number, review: Review, options: { by?: number | null; reason?: string | null } = {}): Promise<any> {
    const reason = noteOf(options.reason)
    if (review === 'reject' && !reason) {
        throw new DispatchError('reason_required', 422)
    }
    const { DriverDocument } = dispatchModels()
    return withTransaction(null, async (transaction) => {
        const found = await DriverDocument.findByPk(documentId, { transaction, attributes: ['id', 'driver_id'] })
        if (!found) {
            throw new DispatchError('document_not_found', 404, { document_id: documentId })
        }
        const driver = await lockDriver(found.driver_id, transaction)
        const document = await DriverDocument.findByPk(documentId, { transaction, lock: transaction.LOCK.UPDATE })
        const approval = review === 'approve' ? DocumentApproval.APPROVED : DocumentApproval.REJECTED
        await document.update({ approval, rejection_reason: review === 'approve' ? null : reason }, { transaction })
        if (review === 'reject') {
            await offlineIfStopped(driver, actors.support(options.by ?? null), transaction)
        }
        const label = (state.config.documents ?? []).find((d) => d.key === document.type)?.label ?? document.type
        afterCommit(transaction, () =>
            notify({
                kind: review === 'approve' ? 'document_approved' : 'document_rejected',
                to: 'driver',
                user_id: driver.user_id,
                driver: plain(driver),
                data: { document_id: document.id, type: document.type, label, vehicle_id: document.vehicle_id ?? null, reason },
            })
        )
        return document
    })
}

export type CashMove = 'settlement' | 'payout' | 'adjustment'

/**
 * Money that changed hands outside the app, written in the driver's ledger.
 * `settlement`: the driver paid the platform (the amount, positive, lowers
 * what they owe). `payout`: the platform paid the driver (positive, it is
 * taken off their balance). `adjustment`: signed, with a note: a correction.
 */
export async function recordCash(
    driverId: number,
    move: CashMove,
    amount: number,
    options: { by?: number | null; note?: string | null } = {}
): Promise<{ entry: any; balance: number }> {
    if (!Number.isInteger(amount) || amount === 0 || (move !== 'adjustment' && amount < 0)) {
        throw new DispatchError('invalid_amount', 422, { amount })
    }
    const type = { settlement: LedgerEntryType.SETTLEMENT, payout: LedgerEntryType.PAYOUT, adjustment: LedgerEntryType.ADJUSTMENT }[move]
    if (!type) {
        throw new DispatchError('invalid_amount', 422, { move })
    }
    return withTransaction(null, async (transaction) => {
        // Locked: two staff members writing at once still read the right balance.
        const driver = await lockDriver(driverId, transaction)
        const entry = await ledger.add(
            driver.id,
            { type, amount: move === 'payout' ? -amount : amount, note: noteOf(options.note), created_by: options.by ?? null },
            { transaction }
        )
        const balance = await ledger.balance(driver.id, { transaction })
        afterCommit(transaction, () => emitToUser(driver.user_id, 'dispatch:balance', { balance, currency: settings().currency }))
        return { entry, balance }
    })
}

/** The mission, or a 404. */
async function missionOf(missionId: number): Promise<any> {
    const { Mission } = dispatchModels()
    const mission = await Mission.findByPk(missionId)
    if (!mission) {
        throw new DispatchError('mission_not_found', 404, { mission_id: missionId })
    }
    return mission
}

/** Gives a scheduled mission to a driver, or takes it back (`null`): it goes to the search at its time. */
export async function staffAssign(missionId: number, driverId: number | null, options: { by?: number | null } = {}): Promise<any> {
    return assignDriver(await missionOf(missionId), driverId, { actor: actors.support(options.by ?? null) })
}

/** The search again: a scheduled mission now, a driver who doesn't move, a mission no driver took. */
export async function staffRestartSearch(missionId: number, options: { by?: number | null; reason?: string | null } = {}): Promise<any> {
    return transition(await missionOf(missionId), MissionStatus.SEARCHING, { actor: actors.support(options.by ?? null), reason: noteOf(options.reason) })
}

/** Completes a mission the driver couldn't close (no network, a dead phone): the ledger is written. */
export async function staffComplete(missionId: number, options: { by?: number | null; reason?: string | null } = {}): Promise<any> {
    return transition(await missionOf(missionId), MissionStatus.COMPLETED, { actor: actors.support(options.by ?? null), reason: noteOf(options.reason) })
}

/** Cancels a mission at any point before its end, with the reason the customer and the driver are given. */
export async function staffCancel(missionId: number, options: { by?: number | null; reason?: string | null } = {}): Promise<any> {
    const reason = noteOf(options.reason)
    if (!reason) {
        throw new DispatchError('reason_required', 422)
    }
    return cancelMission(await missionOf(missionId), { by: actors.support(options.by ?? null), reason })
}

/** The back-office's words for the leaf's refusals: the staff reads English, not keys. */
const STAFF_MESSAGES: Record<string, string> = {
    already_approved: 'This driver is already approved.',
    already_suspended: 'This driver is already suspended.',
    note_required: 'Write a note: the driver reads it, and it stays in the history.',
    reason_required: 'Give a reason: the driver or the customer is told why.',
    invalid_amount: 'The amount must be a whole number above zero, in the smallest unit of the currency (an adjustment may be negative).',
    driver_not_found: 'This driver no longer exists.',
    vehicle_not_found: 'This vehicle no longer exists.',
    document_not_found: 'This document no longer exists.',
    mission_not_found: 'This mission no longer exists.',
    driver_not_approved: 'Only an approved driver can take a mission.',
    driver_busy: 'This driver is already on another mission.',
    on_mission: 'The driver is on a mission: it ends first.',
    ledger_duplicate: 'This line is already in the ledger.',
    invalid_transition: 'The mission is no longer in a state that allows this. Reload the page.',
}

/** A refusal of the leaf, said for the back-office; anything else, its own message. */
export function staffMessage(err: unknown): string {
    if (isDispatchError(err)) {
        const base = adminText(STAFF_MESSAGES[err.key] ?? err.key.replace(/_/g, ' '))
        const code = err.details?.code
        return code && err.key === 'invalid_transition' ? `${base} (${String(code).replace(/_/g, ' ')})` : base
    }
    return (err as any)?.message || String(err)
}
