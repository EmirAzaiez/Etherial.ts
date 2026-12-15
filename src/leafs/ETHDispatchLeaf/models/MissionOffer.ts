import { Column, Model, AllowNull, PrimaryKey, AutoIncrement, CreatedAt, UpdatedAt, DataType, Default } from 'etherial/components/database/provider'

import { OfferStatus } from '../services/machine.js'

/**
 * Base MissionOffer (no @Table): a mission offered to a driver, until they
 * answer or it expires. A driver is offered a mission once per search: after
 * a « Réessayer » the drivers of the last search may be asked again.
 *
 * The project defines the table with the indexes the leaf recognises by name:
 *
 * ```typescript
 * indexes: [
 *     { name: 'mission_offers_one_pending_per_driver', unique: true, fields: ['driver_id'], where: { status: 'pending' } },
 *     { name: 'mission_offers_once_per_search', unique: true, fields: ['mission_id', 'driver_id', 'search_started_at'] },
 *     { fields: ['status', 'expires_at'] },
 * ]
 * ```
 *
 * and adds the foreign keys of `mission_id` and `driver_id`.
 */
export class BaseMissionOffer extends Model<any> {
    @AutoIncrement
    @PrimaryKey
    @AllowNull(false)
    @Column(DataType.INTEGER)
    id: number

    @AllowNull(false)
    @Column(DataType.INTEGER)
    mission_id: number

    @AllowNull(false)
    @Column(DataType.INTEGER)
    driver_id: number

    @AllowNull(false)
    @Default(OfferStatus.PENDING)
    @Column(DataType.STRING)
    status: OfferStatus

    @AllowNull(false)
    @Column(DataType.DATE)
    expires_at: Date

    /** The search it belongs to: its mission's `search_started_at` when made. */
    @AllowNull(true)
    @Column(DataType.DATE)
    search_started_at: Date | null

    /** From the driver to the pickup when offered, as the crow flies. */
    @AllowNull(true)
    @Column(DataType.INTEGER)
    distance_meters: number | null

    @AllowNull(true)
    @Column(DataType.DATE)
    responded_at: Date | null

    @CreatedAt
    created_at: Date

    @UpdatedAt
    updated_at: Date
}
