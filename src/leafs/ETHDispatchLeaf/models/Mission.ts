import { Column, Model, AllowNull, PrimaryKey, AutoIncrement, CreatedAt, UpdatedAt, DataType, Default } from 'etherial/components/database/provider'

import { MissionStatus } from '../services/machine.js'

import type { GeoPoint } from '../services/geo.js'

/** Who cancelled. */
export type CancelledBy = 'client' | 'driver' | 'support' | 'system'

/**
 * Base Mission (no @Table): go to a pickup point, do something there, go to a
 * dropoff point, do something there. A ride and a meal delivery have this shape.
 *
 * Its status only changes through `transition()`. The amounts are integers in
 * the smallest unit of the currency, written by the project when it creates
 * the mission: the leaf never prices.
 *
 * The project defines the table with the indexes that make the guarantees,
 * recognised by name:
 *
 * ```typescript
 * indexes: [
 *     { name: 'missions_one_active_per_driver', unique: true, fields: ['driver_id'],
 *       where: { status: ['en_route_to_pickup', 'at_pickup', 'en_route_to_dropoff', 'at_dropoff'] } },
 *     { fields: ['status'] },
 *     { fields: ['user_id'] },
 * ]
 * ```
 *
 * and adds the foreign keys of `user_id` (the customer) and `driver_id`, what
 * it carries (`quote_id`, `order_id`…) and their associations.
 */
export class BaseMission extends Model<any> {
    @AutoIncrement
    @PrimaryKey
    @AllowNull(false)
    @Column(DataType.INTEGER)
    id: number

    /** The customer. */
    @AllowNull(false)
    @Column(DataType.INTEGER)
    user_id: number

    @AllowNull(true)
    @Column(DataType.INTEGER)
    driver_id: number | null

    @AllowNull(false)
    @Default(MissionStatus.SEARCHING)
    @Column(DataType.STRING)
    status: MissionStatus

    /** Empty for a mission now. */
    @AllowNull(true)
    @Column(DataType.DATE)
    scheduled_at: Date | null

    @AllowNull(false)
    @Column(DataType.GEOGRAPHY('POINT', 4326))
    pickup: GeoPoint

    @AllowNull(true)
    @Column(DataType.STRING)
    pickup_address: string | null

    /** "Blue gate", "code 1234". */
    @AllowNull(true)
    @Column(DataType.STRING)
    pickup_note: string | null

    @AllowNull(false)
    @Column(DataType.GEOGRAPHY('POINT', 4326))
    dropoff: GeoPoint

    @AllowNull(true)
    @Column(DataType.STRING)
    dropoff_address: string | null

    @AllowNull(true)
    @Column(DataType.STRING)
    dropoff_note: string | null

    /** One of the config's `vehicleTypes`. Empty: any. */
    @AllowNull(true)
    @Column(DataType.STRING)
    vehicle_type: string | null

    @AllowNull(false)
    @Column(DataType.STRING(3))
    currency: string

    /** What the driver collects from the customer at the dropoff. */
    @AllowNull(false)
    @Default(0)
    @Column(DataType.INTEGER)
    cash_to_collect: number

    /** What the driver pays at the pickup (the meal, to the restaurant). */
    @AllowNull(false)
    @Default(0)
    @Column(DataType.INTEGER)
    cash_to_pay: number

    /** The driver's share. */
    @AllowNull(false)
    @Default(0)
    @Column(DataType.INTEGER)
    driver_earning: number

    @AllowNull(true)
    @Column(DataType.STRING)
    cancelled_by: CancelledBy | null

    /** no_show, driver_late, safety, other, or a value of the project's. */
    @AllowNull(true)
    @Column(DataType.STRING)
    cancel_reason: string | null

    /** When the current search started: its timeout counts from here. */
    @AllowNull(true)
    @Column(DataType.DATE)
    search_started_at: Date | null

    @AllowNull(true)
    @Column(DataType.DATE)
    accepted_at: Date | null

    @AllowNull(true)
    @Column(DataType.DATE)
    arrived_at_pickup_at: Date | null

    @AllowNull(true)
    @Column(DataType.DATE)
    picked_up_at: Date | null

    @AllowNull(true)
    @Column(DataType.DATE)
    arrived_at_dropoff_at: Date | null

    @AllowNull(true)
    @Column(DataType.DATE)
    completed_at: Date | null

    @AllowNull(true)
    @Column(DataType.DATE)
    cancelled_at: Date | null

    @CreatedAt
    created_at: Date

    @UpdatedAt
    updated_at: Date
}
