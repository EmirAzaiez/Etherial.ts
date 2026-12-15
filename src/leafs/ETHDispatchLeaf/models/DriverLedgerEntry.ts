import { Column, Model, AllowNull, PrimaryKey, AutoIncrement, CreatedAt, DataType } from 'etherial/components/database/provider'

/** The lines the leaf and the back-office write. A project may add its own types. */
export enum LedgerEntryType {
    /** −: the customer's money the driver keeps (`cash_to_collect`). */
    CASH_COLLECTED = 'cash_collected',
    /** +: what the driver advanced (`cash_to_pay`, the meal paid to the restaurant). */
    CASH_PAID_OUT = 'cash_paid_out',
    /** +: the driver's share (`driver_earning`). */
    EARNING = 'earning',
    /** +: the driver paid their debt (at the office, by mobile money). */
    SETTLEMENT = 'settlement',
    /** −: the platform paid the driver what it owed. */
    PAYOUT = 'payout',
    /** ±: a correction by staff, with a note the driver sees. */
    ADJUSTMENT = 'adjustment',
}

/**
 * Base DriverLedgerEntry (no @Table): a movement of money between the platform
 * and a driver. The balance is the sum of the lines, never a number written by
 * hand: positive, the platform owes the driver; negative, the driver owes.
 * Never updated nor deleted: a mistake is corrected by an adjustment.
 *
 * The project defines the table with the index that keeps a mission from
 * writing a line twice, recognised by name:
 *
 * ```typescript
 * indexes: [
 *     { name: 'driver_ledger_entries_once', unique: true, fields: ['mission_id', 'type'], where: { mission_id: { [Op.ne]: null } } },
 *     { fields: ['driver_id', 'created_at'] },
 * ]
 * ```
 *
 * adds the foreign keys of `driver_id` and `mission_id`, and `updatedAt: false`.
 */
export class BaseDriverLedgerEntry extends Model<any> {
    @AutoIncrement
    @PrimaryKey
    @AllowNull(false)
    @Column(DataType.INTEGER)
    id: number

    @AllowNull(false)
    @Column(DataType.INTEGER)
    driver_id: number

    @AllowNull(true)
    @Column(DataType.INTEGER)
    mission_id: number | null

    @AllowNull(false)
    @Column(DataType.STRING)
    type: string

    /** Signed, in the smallest unit of the currency. */
    @AllowNull(false)
    @Column(DataType.INTEGER)
    amount: number

    @AllowNull(false)
    @Column(DataType.STRING(3))
    currency: string

    /** Shown to the driver in their statement. */
    @AllowNull(true)
    @Column(DataType.STRING)
    note: string | null

    /** The staff member who wrote it; empty for the leaf's lines. */
    @AllowNull(true)
    @Column(DataType.INTEGER)
    created_by: number | null

    @CreatedAt
    created_at: Date
}
