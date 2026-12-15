import { Model } from 'etherial/components/database/provider';
import { MissionStatus } from '../services/machine.js';
import type { GeoPoint } from '../services/geo.js';
/** Who cancelled. */
export type CancelledBy = 'client' | 'driver' | 'support' | 'system';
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
export declare class BaseMission extends Model<any> {
    id: number;
    /** The customer. */
    user_id: number;
    driver_id: number | null;
    status: MissionStatus;
    /** Empty for a mission now. */
    scheduled_at: Date | null;
    pickup: GeoPoint;
    pickup_address: string | null;
    /** "Blue gate", "code 1234". */
    pickup_note: string | null;
    dropoff: GeoPoint;
    dropoff_address: string | null;
    dropoff_note: string | null;
    /** One of the config's `vehicleTypes`. Empty: any. */
    vehicle_type: string | null;
    currency: string;
    /** What the driver collects from the customer at the dropoff. */
    cash_to_collect: number;
    /** What the driver pays at the pickup (the meal, to the restaurant). */
    cash_to_pay: number;
    /** The driver's share. */
    driver_earning: number;
    cancelled_by: CancelledBy | null;
    /** no_show, driver_late, safety, other, or a value of the project's. */
    cancel_reason: string | null;
    /** When the current search started: its timeout counts from here. */
    search_started_at: Date | null;
    accepted_at: Date | null;
    arrived_at_pickup_at: Date | null;
    picked_up_at: Date | null;
    arrived_at_dropoff_at: Date | null;
    completed_at: Date | null;
    cancelled_at: Date | null;
    created_at: Date;
    updated_at: Date;
}
