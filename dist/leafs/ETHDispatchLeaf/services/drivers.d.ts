import type { Transaction } from 'sequelize';
import { GeoPoint } from './geo.js';
import { Actor, DriverStatus } from './machine.js';
export type ProblemCode = 'not_approved' | 'suspended' | 'no_vehicle' | 'vehicle_not_approved' | 'vehicle_type_missing' | 'document_missing' | 'document_pending' | 'document_expired' | 'debt_limit' | 'project';
/** Why a driver may not go available. The app translates `code`; `message` is the fallback. */
export interface AvailabilityProblem {
    code: ProblemCode;
    message: string;
    /** The document's key and label, the balance and the limit… */
    data?: Record<string, unknown>;
}
/**
 * Every reason the driver may not go available, all at once so the app shows
 * them together: the account approved, an approved active vehicle, the
 * config's documents approved and valid, a debt under the limit, and the
 * project's `canGoOnline`. The project's check is left out when a mission
 * ends (`withProject: false`): it judges the request, not the driver.
 */
export declare function availabilityProblems(driver: any, options?: {
    transaction?: Transaction | null;
    appVersion?: string | null;
    withProject?: boolean;
    now?: Date;
}): Promise<AvailabilityProblem[]>;
/** The driver row of an account, or null. */
export declare function driverOfUser(userId: number, options?: {
    transaction?: Transaction | null;
}): Promise<any>;
/** Locks the driver row: always after the mission's, never before (the lock order of the leaf). */
export declare function lockDriver(driverId: number, transaction: Transaction): Promise<any>;
/** Closes the driver's pending offers (offline, on a mission) and tells them after the commit. */
export declare function closePendingOffers(driver: any, transaction: Transaction): Promise<void>;
/**
 * The driver goes `available` or `offline`. Available is refused with every
 * reason at once (422 cannot_go_online); neither is possible during a mission
 * (409 on_mission): the mission's end decides.
 */
export declare function setDriverStatus(driverId: number, status: DriverStatus.AVAILABLE | DriverStatus.OFFLINE | 'available' | 'offline', options?: {
    appVersion?: string | null;
    actor?: Actor;
    transaction?: Transaction | null;
}): Promise<any>;
/**
 * A mission ended for this driver (completed, cancelled, withdrawn): back to
 * available, or offline when something now stops them (a document expired,
 * suspended, over the debt limit). Inside the mission's transaction.
 */
export declare function releaseDriver(driver: any, transaction: Transaction): Promise<{
    status: DriverStatus;
    problems: AvailabilityProblem[];
}>;
/** A position the app sends. `recorded_at` defaults to now. */
export interface LocationInput {
    lat?: number;
    lng?: number;
    latitude?: number;
    longitude?: number;
    heading?: number | null;
    speed?: number | null;
    accuracy?: number | null;
    recorded_at?: string | Date | null;
}
/**
 * One position, or a batch the app kept while in the background. The latest
 * becomes the driver's position (an older one never overwrites a newer one);
 * during a mission every point goes to its trace, and the customer receives
 * the latest. An offline driver's positions are dropped: they are not followed.
 */
export declare function recordLocation(driverId: number, input: LocationInput | LocationInput[], options?: {
    now?: Date;
}): Promise<{
    recorded: number;
}>;
/** How far the driver's last position is from `point`, and whether it is fresh. Null without a position. */
export declare function distanceFrom(driverId: number, point: GeoPoint, options?: {
    transaction?: Transaction | null;
    now?: Date;
}): Promise<{
    meters: number;
    recorded_at: Date;
    fresh: boolean;
} | null>;
/** The driver as their own app and the socket see them. */
export declare function driverPayload(driver: any): Record<string, unknown>;
