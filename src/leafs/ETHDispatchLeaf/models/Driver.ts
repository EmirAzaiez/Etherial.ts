import { Column, Model, AllowNull, PrimaryKey, AutoIncrement, CreatedAt, UpdatedAt, DataType, Default } from 'etherial/components/database/provider'

import { DriverApproval, DriverStatus } from '../services/machine.js'

/**
 * Base Driver (no @Table): an account that drives. One row per account that
 * asked to drive; the account itself stays the project's user.
 *
 * Two things apart: `status`, which the driver changes (offline, available)
 * and the missions change (on_mission), and `approval`, which only staff
 * change. An offer in progress is not a status: it is read in the offers.
 *
 * The project adds the foreign key of `user_id` with its association, and a
 * unique index on it (one driver row per account):
 *
 * ```typescript
 * indexes: [{ name: 'drivers_user_unique', unique: true, fields: ['user_id'] }, { fields: ['status'] }]
 * ```
 */
export class BaseDriver extends Model<any> {
    @AutoIncrement
    @PrimaryKey
    @AllowNull(false)
    @Column(DataType.INTEGER)
    id: number

    /** The account: the socket room `user_<id>` and the push go to it. */
    @AllowNull(false)
    @Column(DataType.INTEGER)
    user_id: number

    @AllowNull(false)
    @Default(DriverStatus.OFFLINE)
    @Column(DataType.STRING)
    status: DriverStatus

    @AllowNull(false)
    @Default(DriverApproval.PENDING)
    @Column(DataType.STRING)
    approval: DriverApproval

    /** Why staff suspended the account, shown to the driver. */
    @AllowNull(true)
    @Column(DataType.STRING)
    approval_note: string | null

    @AllowNull(true)
    @Column(DataType.DATE)
    approved_at: Date | null

    /** The vehicle in use: its type is the one the search matches. */
    @AllowNull(true)
    @Column(DataType.INTEGER)
    active_vehicle_id: number | null

    /** The driver app's version, sent when going available: `canGoOnline` reads it. */
    @AllowNull(true)
    @Column(DataType.STRING)
    app_version: string | null

    @AllowNull(true)
    @Column(DataType.DATE)
    status_changed_at: Date | null

    @CreatedAt
    created_at: Date

    @UpdatedAt
    updated_at: Date
}
