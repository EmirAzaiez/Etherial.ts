import { Model } from 'etherial/components/database/provider';
import type { ActorKind } from '../services/machine.js';
/**
 * Base MissionStatusHistory (no @Table): every move of a mission, written in
 * the move's transaction. Never updated.
 *
 * The project adds the foreign key of `mission_id` and its association, an
 * index on it, and `updatedAt: false` on its @Table.
 */
export declare class BaseMissionStatusHistory extends Model<any> {
    id: number;
    mission_id: number;
    /** Empty for the creation. */
    from_status: string | null;
    to_status: string;
    actor: ActorKind;
    /** The customer's or staff member's user id, the driver's id for a driver. */
    actor_id: number | null;
    /** The mission's driver at that moment: a withdrawal keeps who withdrew. */
    driver_id: number | null;
    reason: string | null;
    created_at: Date;
}
