import { Model } from 'etherial/components/database/provider';
import { OfferStatus } from '../services/machine.js';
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
export declare class BaseMissionOffer extends Model<any> {
    id: number;
    mission_id: number;
    driver_id: number;
    status: OfferStatus;
    expires_at: Date;
    /** The search it belongs to: its mission's `search_started_at` when made. */
    search_started_at: Date | null;
    /** From the driver to the pickup when offered, as the crow flies. */
    distance_meters: number | null;
    responded_at: Date | null;
    created_at: Date;
    updated_at: Date;
}
