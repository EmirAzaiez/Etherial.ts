import { Model } from 'etherial/components/database/provider';
import { DriverApproval, DriverStatus } from '../services/machine.js';
/**
 * Base Driver (no @Table): an account that drives. One row per account that
 * asked to drive; the account itself stays the project's user.
 *
 * Two things apart: `status`, which the driver changes (offline, available)
 * and the missions change (on_mission), and `approval`, which only staff
 * change. An offer in progress is not a status: it is read in the offers.
 *
 * The project adds the foreign key of `user_id` with its association, and a
 * unique index on it (one driver row per account):
 *
 * ```typescript
 * indexes: [{ name: 'drivers_user_unique', unique: true, fields: ['user_id'] }, { fields: ['status'] }]
 * ```
 */
export declare class BaseDriver extends Model<any> {
    id: number;
    /** The account: the socket room `user_<id>` and the push go to it. */
    user_id: number;
    status: DriverStatus;
    approval: DriverApproval;
    /** Why staff suspended the account, shown to the driver. */
    approval_note: string | null;
    approved_at: Date | null;
    /** The vehicle in use: its type is the one the search matches. */
    active_vehicle_id: number | null;
    /** The driver app's version, sent when going available: `canGoOnline` reads it. */
    app_version: string | null;
    status_changed_at: Date | null;
    created_at: Date;
    updated_at: Date;
}
