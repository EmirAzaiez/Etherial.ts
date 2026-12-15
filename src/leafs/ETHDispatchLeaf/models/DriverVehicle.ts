import { Column, Model, AllowNull, PrimaryKey, AutoIncrement, CreatedAt, UpdatedAt, DataType, Default } from 'etherial/components/database/provider'

export enum VehicleApproval {
    PENDING = 'pending',
    APPROVED = 'approved',
    REJECTED = 'rejected',
}

/**
 * Base DriverVehicle (no @Table): a vehicle a driver offered. Staff approve it
 * and set its type; the driver picks the active one (`drivers.active_vehicle_id`).
 *
 * The project adds the foreign key of `driver_id` and its association.
 */
export class BaseDriverVehicle extends Model<any> {
    @AutoIncrement
    @PrimaryKey
    @AllowNull(false)
    @Column(DataType.INTEGER)
    id: number

    @AllowNull(false)
    @Column(DataType.INTEGER)
    driver_id: number

    /** One of the config's `vehicleTypes`: what a mission asks for. */
    @AllowNull(true)
    @Column(DataType.STRING)
    vehicle_type: string | null

    @AllowNull(true)
    @Column(DataType.STRING)
    make: string | null

    @AllowNull(true)
    @Column(DataType.STRING)
    model: string | null

    @AllowNull(true)
    @Column(DataType.STRING)
    color: string | null

    @AllowNull(true)
    @Column(DataType.STRING)
    plate: string | null

    @AllowNull(true)
    @Column(DataType.INTEGER)
    year: number | null

    @AllowNull(false)
    @Default(VehicleApproval.PENDING)
    @Column(DataType.STRING)
    approval: VehicleApproval

    /** Why staff refused it, sent to the driver. */
    @AllowNull(true)
    @Column(DataType.STRING)
    rejection_reason: string | null

    /** Off: sold, broken. Kept for the missions it drove. */
    @AllowNull(false)
    @Default(true)
    @Column(DataType.BOOLEAN)
    active: boolean

    @CreatedAt
    created_at: Date

    @UpdatedAt
    updated_at: Date
}
