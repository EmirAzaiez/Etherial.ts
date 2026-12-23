import { Model } from 'etherial/components/database/provider';
import type { GeoPoint } from '../services/geo.js';
/**
 * Base MissionRoutePoint (no @Table): the trace of a mission, a point per
 * position its driver sent while holding it. Never updated.
 *
 * The project adds the foreign key of `mission_id`, an index on
 * `['mission_id', 'recorded_at']`, and `timestamps: false` on its @Table.
 */
export declare class BaseMissionRoutePoint extends Model<any> {
    id: number;
    mission_id: number;
    position: GeoPoint;
    recorded_at: Date;
}
