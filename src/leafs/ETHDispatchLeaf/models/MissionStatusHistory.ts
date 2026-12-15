import { Column, Model, AllowNull, PrimaryKey, AutoIncrement, CreatedAt, DataType } from 'etherial/components/database/provider'

import type { ActorKind } from '../services/machine.js'

/**
 * Base MissionStatusHistory (no @Table): every move of a mission, written in
 * the move's transaction. Never updated.
 *
 * The project adds the foreign key of `mission_id` and its association, an
 * index on it, and `updatedAt: false` on its @Table.
 */
export class BaseMissionStatusHistory extends Model<any> {
    @AutoIncrement
    @PrimaryKey
    @AllowNull(false)
    @Column(DataType.INTEGER)
    id: number

    @AllowNull(false)
    @Column(DataType.INTEGER)
    mission_id: number

    /** Empty for the creation. */
    @AllowNull(true)
    @Column(DataType.STRING)
    from_status: string | null

    @AllowNull(false)
    @Column(DataType.STRING)
    to_status: string

    @AllowNull(false)
    @Column(DataType.STRING)
    actor: ActorKind

    /** The customer's or staff member's user id, the driver's id for a driver. */
    @AllowNull(true)
    @Column(DataType.INTEGER)
    actor_id: number | null

    /** The mission's driver at that moment: a withdrawal keeps who withdrew. */
    @AllowNull(true)
    @Column(DataType.INTEGER)
    driver_id: number | null

    @AllowNull(true)
    @Column(DataType.STRING)
    reason: string | null

    @CreatedAt
    created_at: Date
}
