import type { Transaction } from 'sequelize';
/** The index that keeps a mission from writing a type of line twice. */
export declare const LEDGER_ONCE_INDEX = "driver_ledger_entries_once";
export interface LedgerLine {
    type: string;
    /** Signed, an integer in the smallest unit of the currency. */
    amount: number;
    mission_id?: number | null;
    note?: string | null;
    /** The staff member writing it. */
    created_by?: number | null;
}
/**
 * Writes a line of a driver's ledger. A mission's line written twice (a
 * double click, a retry) is refused with a 409, never written twice.
 */
declare function add(driverId: number, line: LedgerLine, options?: {
    transaction?: Transaction | null;
}): Promise<any>;
/** The driver's balance: positive, the platform owes them; negative, they owe. */
declare function balance(driverId: number, options?: {
    transaction?: Transaction | null;
}): Promise<number>;
/** True when the driver owes more than the limit (see `debtLimit()`) allows. Without a limit, never. */
export declare function overDebtLimit(currentBalance: number, limit: number | null): boolean;
/**
 * The lines a completed mission writes, in its transaction: the cash the
 * driver collected (−), what they advanced (+), their share (+). Zero amounts
 * write nothing.
 */
export declare function completionLines(mission: {
    id: number;
    cash_to_collect?: number;
    cash_to_pay?: number;
    driver_earning?: number;
}): LedgerLine[];
export declare const ledger: {
    add: typeof add;
    balance: typeof balance;
};
export {};
