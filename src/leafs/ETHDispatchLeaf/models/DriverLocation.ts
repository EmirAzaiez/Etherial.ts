import { Column, Model, AllowNull, PrimaryKey, DataType } from 'etherial/components/database/provider'

/**
 * Base DriverLocation (no @Table): a driver's last known position, one row per
 * driver, overwritten. The trace of a mission goes to the route points.
 *
 * The project adds the foreign key of `driver_id` (also the primary key) and
 * a GiST index on the position, which the search needs:
 *
 * ```typescript
 * indexes: [{ fields: ['position'], using: 'gist' }, { fields: ['recorded_at'] }]
 * ```
 */
export class BaseDriverLocation extends Model<any> {
    @PrimaryKey
    @AllowNull(false)
    @Column(DataType.INTEGER)
    driver_id: number

    /** GeoJSON `{ type: 'Point', coordinates: [lng, lat] }`. */
    @AllowNull(false)
    @Column(DataType.GEOGRAPHY('POINT', 4326))
    position: { type: 'Point'; coordinates: [number, number] }

    /** Degrees from north, as the phone gives it. */
    @AllowNull(true)
    @Column(DataType.FLOAT)
    heading: number | null

    /** Meters per second. */
    @AllowNull(true)
    @Column(DataType.FLOAT)
    speed: number | null

    /** The phone's accuracy, in meters. */
    @AllowNull(true)
    @Column(DataType.FLOAT)
    accuracy: number | null

    /** When the phone took it, not when it arrived: a batch sent late keeps its times. */
    @AllowNull(false)
    @Column(DataType.DATE)
    recorded_at: Date
}
