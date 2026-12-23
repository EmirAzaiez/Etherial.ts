import { Model } from 'etherial/components/database/provider';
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
export declare class BaseDriverLocation extends Model<any> {
    driver_id: number;
    /** GeoJSON `{ type: 'Point', coordinates: [lng, lat] }`. */
    position: {
        type: 'Point';
        coordinates: [number, number];
    };
    /** Degrees from north, as the phone gives it. */
    heading: number | null;
    /** Meters per second. */
    speed: number | null;
    /** The phone's accuracy, in meters. */
    accuracy: number | null;
    /** When the phone took it, not when it arrived: a batch sent late keeps its times. */
    recorded_at: Date;
}
