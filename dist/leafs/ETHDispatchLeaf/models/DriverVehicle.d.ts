import { Model } from 'etherial/components/database/provider';
export declare enum VehicleApproval {
    PENDING = "pending",
    APPROVED = "approved",
    REJECTED = "rejected"
}
/**
 * Base DriverVehicle (no @Table): a vehicle a driver offered. Staff approve it
 * and set its type; the driver picks the active one (`drivers.active_vehicle_id`).
 *
 * The project adds the foreign key of `driver_id` and its association.
 */
export declare class BaseDriverVehicle extends Model<any> {
    id: number;
    driver_id: number;
    /** One of the config's `vehicleTypes`: what a mission asks for. */
    vehicle_type: string | null;
    make: string | null;
    model: string | null;
    color: string | null;
    plate: string | null;
    year: number | null;
    approval: VehicleApproval;
    /** Why staff refused it, sent to the driver. */
    rejection_reason: string | null;
    /** Off: sold, broken. Kept for the missions it drove. */
    active: boolean;
    created_at: Date;
    updated_at: Date;
}
