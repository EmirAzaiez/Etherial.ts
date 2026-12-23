var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import { LedgerEntryType } from '../models/DriverLedgerEntry.js';
import { DispatchError, violatedConstraint } from './errors.js';
import { withTransaction } from './events.js';
import { dispatchModels, settings } from './options.js';
/** The index that keeps a mission from writing a type of line twice. */
export const LEDGER_ONCE_INDEX = 'driver_ledger_entries_once';
/** The sign each of the leaf's types must have; a project's own types take any. */
const SIGNS = {
    [LedgerEntryType.CASH_COLLECTED]: -1,
    [LedgerEntryType.CASH_PAID_OUT]: 1,
    [LedgerEntryType.EARNING]: 1,
    [LedgerEntryType.SETTLEMENT]: 1,
    [LedgerEntryType.PAYOUT]: -1,
};
/**
 * Writes a line of a driver's ledger. A mission's line written twice (a
 * double click, a retry) is refused with a 409, never written twice.
 */
function add(driverId_1, line_1) {
    return __awaiter(this, arguments, void 0, function* (driverId, line, options = {}) {
        var _a;
        if (!Number.isInteger(line.amount) || line.amount === 0) {
            throw new DispatchError('invalid_amount', 422, { amount: line.amount });
        }
        const sign = SIGNS[line.type];
        if (sign && Math.sign(line.amount) !== sign) {
            throw new DispatchError('invalid_amount', 422, { amount: line.amount, type: line.type, expected: sign > 0 ? 'positive' : 'negative' });
        }
        if (line.type === LedgerEntryType.ADJUSTMENT && !((_a = line.note) === null || _a === void 0 ? void 0 : _a.trim())) {
            throw new DispatchError('note_required', 422);
        }
        const { DriverLedgerEntry } = dispatchModels();
        return withTransaction(options.transaction, (transaction) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                return yield DriverLedgerEntry.create({
                    driver_id: driverId,
                    mission_id: (_a = line.mission_id) !== null && _a !== void 0 ? _a : null,
                    type: line.type,
                    amount: line.amount,
                    currency: settings().currency,
                    note: ((_b = line.note) === null || _b === void 0 ? void 0 : _b.trim()) || null,
                    created_by: (_c = line.created_by) !== null && _c !== void 0 ? _c : null,
                }, { transaction });
            }
            catch (err) {
                if (violatedConstraint(err) === LEDGER_ONCE_INDEX) {
                    throw new DispatchError('ledger_duplicate', 409, { mission_id: line.mission_id, type: line.type });
                }
                throw err;
            }
        }));
    });
}
/** The driver's balance: positive, the platform owes them; negative, they owe. */
function balance(driverId_1) {
    return __awaiter(this, arguments, void 0, function* (driverId, options = {}) {
        var _a;
        const { DriverLedgerEntry } = dispatchModels();
        const sum = yield DriverLedgerEntry.sum('amount', { where: { driver_id: driverId }, transaction: (_a = options.transaction) !== null && _a !== void 0 ? _a : undefined });
        return Number(sum) || 0;
    });
}
/** True when the driver owes more than the limit (see `debtLimit()`) allows. Without a limit, never. */
export function overDebtLimit(currentBalance, limit) {
    return limit !== null && currentBalance < -limit;
}
/**
 * The lines a completed mission writes, in its transaction: the cash the
 * driver collected (−), what they advanced (+), their share (+). Zero amounts
 * write nothing.
 */
export function completionLines(mission) {
    const lines = [];
    if (mission.cash_to_pay) {
        lines.push({ type: LedgerEntryType.CASH_PAID_OUT, amount: mission.cash_to_pay, mission_id: mission.id });
    }
    if (mission.cash_to_collect) {
        lines.push({ type: LedgerEntryType.CASH_COLLECTED, amount: -mission.cash_to_collect, mission_id: mission.id });
    }
    if (mission.driver_earning) {
        lines.push({ type: LedgerEntryType.EARNING, amount: mission.driver_earning, mission_id: mission.id });
    }
    return lines;
}
export const ledger = { add, balance };
