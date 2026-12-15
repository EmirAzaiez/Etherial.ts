import type { Transaction } from 'sequelize'

import { LedgerEntryType } from '../models/DriverLedgerEntry.js'
import { DispatchError, violatedConstraint } from './errors.js'
import { withTransaction } from './events.js'
import { dispatchModels, settings } from './options.js'

/** The index that keeps a mission from writing a type of line twice. */
export const LEDGER_ONCE_INDEX = 'driver_ledger_entries_once'

/** The sign each of the leaf's types must have; a project's own types take any. */
const SIGNS: Partial<Record<string, 1 | -1>> = {
    [LedgerEntryType.CASH_COLLECTED]: -1,
    [LedgerEntryType.CASH_PAID_OUT]: 1,
    [LedgerEntryType.EARNING]: 1,
    [LedgerEntryType.SETTLEMENT]: 1,
    [LedgerEntryType.PAYOUT]: -1,
}

export interface LedgerLine {
    type: string
    /** Signed, an integer in the smallest unit of the currency. */
    amount: number
    mission_id?: number | null
    note?: string | null
    /** The staff member writing it. */
    created_by?: number | null
}

/**
 * Writes a line of a driver's ledger. A mission's line written twice (a
 * double click, a retry) is refused with a 409, never written twice.
 */
async function add(driverId: number, line: LedgerLine, options: { transaction?: Transaction | null } = {}): Promise<any> {
    if (!Number.isInteger(line.amount) || line.amount === 0) {
        throw new DispatchError('invalid_amount', 422, { amount: line.amount })
    }
    const sign = SIGNS[line.type]
    if (sign && Math.sign(line.amount) !== sign) {
        throw new DispatchError('invalid_amount', 422, { amount: line.amount, type: line.type, expected: sign > 0 ? 'positive' : 'negative' })
    }
    if (line.type === LedgerEntryType.ADJUSTMENT && !line.note?.trim()) {
        throw new DispatchError('note_required', 422)
    }

    const { DriverLedgerEntry } = dispatchModels()
    return withTransaction(options.transaction, async (transaction) => {
        try {
            return await DriverLedgerEntry.create(
                {
                    driver_id: driverId,
                    mission_id: line.mission_id ?? null,
                    type: line.type,
                    amount: line.amount,
                    currency: settings().currency,
                    note: line.note?.trim() || null,
                    created_by: line.created_by ?? null,
                },
                { transaction }
            )
        } catch (err) {
            if (violatedConstraint(err) === LEDGER_ONCE_INDEX) {
                throw new DispatchError('ledger_duplicate', 409, { mission_id: line.mission_id, type: line.type })
            }
            throw err
        }
    })
}

/** The driver's balance: positive, the platform owes them; negative, they owe. */
async function balance(driverId: number, options: { transaction?: Transaction | null } = {}): Promise<number> {
    const { DriverLedgerEntry } = dispatchModels()
    const sum = await DriverLedgerEntry.sum('amount', { where: { driver_id: driverId }, transaction: options.transaction ?? undefined })
    return Number(sum) || 0
}

/** True when the driver owes more than the limit (see `debtLimit()`) allows. Without a limit, never. */
export function overDebtLimit(currentBalance: number, limit: number | null): boolean {
    return limit !== null && currentBalance < -limit
}

/**
 * The lines a completed mission writes, in its transaction: the cash the
 * driver collected (−), what they advanced (+), their share (+). Zero amounts
 * write nothing.
 */
export function completionLines(mission: { id: number; cash_to_collect?: number; cash_to_pay?: number; driver_earning?: number }): LedgerLine[] {
    const lines: LedgerLine[] = []
    if (mission.cash_to_pay) {
        lines.push({ type: LedgerEntryType.CASH_PAID_OUT, amount: mission.cash_to_pay, mission_id: mission.id })
    }
    if (mission.cash_to_collect) {
        lines.push({ type: LedgerEntryType.CASH_COLLECTED, amount: -mission.cash_to_collect, mission_id: mission.id })
    }
    if (mission.driver_earning) {
        lines.push({ type: LedgerEntryType.EARNING, amount: mission.driver_earning, mission_id: mission.id })
    }
    return lines
}

export const ledger = { add, balance }
