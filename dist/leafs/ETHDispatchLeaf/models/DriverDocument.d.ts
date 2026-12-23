import { Model } from 'etherial/components/database/provider';
export declare enum DocumentApproval {
    PENDING = "pending",
    APPROVED = "approved",
    REJECTED = "rejected"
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
export declare class BaseDriverDocument extends Model<any> {
    id: number;
    driver_id: number;
    /** Set for a vehicle's document (`perVehicle`): the registration of that car. */
    vehicle_id: number | null;
    /** A key of the config's `documents`. */
    type: string;
    media_id: number | null;
    expires_at: Date | null;
    approval: DocumentApproval;
    rejection_reason: string | null;
    /** When the driver was told it expires soon: told once. */
    expiry_notified_at: Date | null;
    created_at: Date;
    updated_at: Date;
}
