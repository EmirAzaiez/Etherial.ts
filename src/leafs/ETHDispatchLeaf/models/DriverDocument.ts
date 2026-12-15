import { Column, Model, AllowNull, PrimaryKey, AutoIncrement, CreatedAt, UpdatedAt, DataType, Default } from 'etherial/components/database/provider'

export enum DocumentApproval {
    PENDING = 'pending',
    APPROVED = 'approved',
    REJECTED = 'rejected',
}

/**
 * Base DriverDocument (no @Table): a document a driver sent, of a type the
 * config's `documents` lists, for the driver or for one of their vehicles.
 * The file itself is a private media of ETHMediaLeaf.
 *
 * A new document of a type doesn't replace the old one: both stay, and the
 * most recent approved one counts.
 *
 * The project adds the foreign keys of `driver_id`, `vehicle_id` and
 * `media_id`, with their associations.
 */
export class BaseDriverDocument extends Model<any> {
    @AutoIncrement
    @PrimaryKey
    @AllowNull(false)
    @Column(DataType.INTEGER)
    id: number

    @AllowNull(false)
    @Column(DataType.INTEGER)
    driver_id: number

    /** Set for a vehicle's document (`perVehicle`): the registration of that car. */
    @AllowNull(true)
    @Column(DataType.INTEGER)
    vehicle_id: number | null

    /** A key of the config's `documents`. */
    @AllowNull(false)
    @Column(DataType.STRING)
    type: string

    @AllowNull(true)
    @Column(DataType.INTEGER)
    media_id: number | null

    @AllowNull(true)
    @Column(DataType.DATE)
    expires_at: Date | null

    @AllowNull(false)
    @Default(DocumentApproval.PENDING)
    @Column(DataType.STRING)
    approval: DocumentApproval

    @AllowNull(true)
    @Column(DataType.STRING)
    rejection_reason: string | null

    /** When the driver was told it expires soon: told once. */
    @AllowNull(true)
    @Column(DataType.DATE)
    expiry_notified_at: Date | null

    @CreatedAt
    created_at: Date

    @UpdatedAt
    updated_at: Date
}
