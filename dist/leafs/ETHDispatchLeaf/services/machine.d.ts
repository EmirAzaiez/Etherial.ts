export declare enum MissionStatus {
    SCHEDULED = "scheduled",
    SEARCHING = "searching",
    EN_ROUTE_TO_PICKUP = "en_route_to_pickup",
    AT_PICKUP = "at_pickup",
    EN_ROUTE_TO_DROPOFF = "en_route_to_dropoff",
    AT_DROPOFF = "at_dropoff",
    COMPLETED = "completed",
    CANCELLED = "cancelled",
    NO_DRIVER = "no_driver"
}
export declare const MISSION_STATUSES: MissionStatus[];
/** A driver holds the mission: one at a time per driver (index `missions_one_active_per_driver`). */
export declare const ACTIVE_STATUSES: MissionStatus[];
/** Nothing follows them. `no_driver` is not one: the search can start again. */
export declare const FINAL_STATUSES: MissionStatus[];
export declare const isActive: (status: string) => boolean;
export declare const isFinal: (status: string) => boolean;
export declare enum DriverStatus {
    OFFLINE = "offline",
    AVAILABLE = "available",
    ON_MISSION = "on_mission"
}
export declare enum DriverApproval {
    PENDING = "pending",
    APPROVED = "approved",
    SUSPENDED = "suspended"
}
export declare enum OfferStatus {
    PENDING = "pending",
    ACCEPTED = "accepted",
    DECLINED = "declined",
    EXPIRED = "expired",
    CLOSED = "closed"
}
/** Who changes a mission: its customer, its driver, the staff, or the leaf's own task. */
export type ActorKind = 'client' | 'driver' | 'support' | 'system';
export interface Actor {
    kind: ActorKind;
    /** The customer's or the staff member's user id; the driver's id (drivers.id) for a driver. */
    id?: number | null;
}
export declare const actors: {
    client: (userId: number) => Actor;
    driver: (driverId: number) => Actor;
    support: (userId?: number | null) => Actor;
    system: () => Actor;
};
export interface Rule {
    from: MissionStatus[];
    to: MissionStatus;
    actors: ActorKind[];
}
/**
 * Every allowed move. A move missing here is refused, whoever asks. The
 * conditions that depend on the clock are in `refusal`; at_dropoff is taken
 * out by `rulesFor` when the project skips it.
 */
export declare const RULES: Rule[];
export interface MachineSettings {
    /** false: no at_dropoff, the driver completes from en_route_to_dropoff. */
    dropoff: boolean;
    /** A scheduled mission's driver may start it this long before its time. */
    startBeforeMinutes: number;
    /** The task starts the search of an unassigned scheduled mission this long before. */
    searchBeforeMinutes: number;
    /** The wait on the spot before the driver may declare a no-show. */
    waitMinutes: number;
}
export declare const DEFAULT_MACHINE_SETTINGS: MachineSettings;
/** The rules in force: without at_dropoff, nothing goes to it and the driver completes from the road. */
export declare function rulesFor(settings: Pick<MachineSettings, 'dropoff'>): Rule[];
export declare function findRule(from: string, to: string, actor: ActorKind, settings: Pick<MachineSettings, 'dropoff'>): Rule | null;
/** Where `actor` may take a mission in `from`: the buttons an app shows. */
export declare function nextStatuses(from: string, actor: ActorKind, settings: Pick<MachineSettings, 'dropoff'>): MissionStatus[];
/** What the machine reads of a mission. */
export interface MissionFacts {
    status: string;
    driver_id?: number | null;
    user_id?: number | null;
    scheduled_at?: Date | string | null;
    arrived_at_pickup_at?: Date | string | null;
    arrived_at_dropoff_at?: Date | string | null;
}
/** Why a move is refused, for the API's `details` and the tests. */
export type RefusalCode = 'same_status' | 'no_rule' | 'not_your_mission' | 'driver_assigned' | 'too_early' | 'reason_required' | 'wait_not_over' | 'dropoff_required';
/**
 * Why `actor` may not take `mission` to `to` at `now`, or null when the
 * machine allows it. Pure: the service adds what needs the database.
 */
export declare function refusal(mission: MissionFacts, to: string, actor: Actor, settings: MachineSettings, now: Date, reason?: string | null): RefusalCode | null;
/** What the customer and the driver are told about a move, through `notify`. */
export type DispatchNoticeKind = 'offer' | 'accepted' | 'driver_withdrew' | 'at_pickup' | 'picked_up' | 'at_dropoff' | 'completed' | 'cancelled' | 'no_driver' | 'scheduled_assigned' | 'approved' | 'suspended' | 'vehicle_approved' | 'vehicle_rejected' | 'document_approved' | 'document_rejected' | 'document_expiring' | 'debt_limit_reached';
export type Recipient = 'client' | 'driver';
/** Who hears about a move, and as what. The one who made it is not told. */
export declare function noticesFor(from: string, to: string, actor: Actor, hadDriver: boolean): {
    kind: DispatchNoticeKind;
    to: Recipient;
}[];
