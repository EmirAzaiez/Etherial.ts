import type { Transaction } from 'sequelize';
import { DispatchCandidate } from './options.js';
/**
 * The drivers who may be offered `mission`, the best first: available and
 * approved, with no offer in progress, a fresh position within
 * `radiusMeters` of the pickup, the mission's vehicle type, not yet offered
 * it in this search. The `candidates` nearest as the crow flies, then the
 * project's `canReceive` and `rank`.
 */
export declare function findCandidates(mission: any, options?: {
    transaction?: Transaction | null;
    now?: Date;
}): Promise<DispatchCandidate[]>;
/** An offer as the driver's app receives it: the mission, and until when to answer. */
export declare function offerPayload(offer: any, mission: any): Record<string, unknown>;
/**
 * Offers a searching mission to the next drivers, up to `parallel` offers in
 * progress. Locks the mission, then each driver before writing their offer:
 * a driver who just went offline or took another mission is skipped. Returns
 * the offers written.
 */
export declare function sendOffers(mission: any, options?: {
    now?: Date;
}): Promise<any[]>;
/**
 * Pending offers past their time become `expired`, and their driver is told.
 * One offer per statement: an acceptance holds its offers' locks, never
 * waits on ours.
 */
export declare function expireOffers(options?: {
    now?: Date;
}): Promise<number>;
/**
 * Every searching mission: past `timeoutSeconds` with no offer in progress,
 * `no_driver`; otherwise the next offers. A driver who goes available during
 * the search is offered it: the search lasts its whole time.
 */
export declare function advanceSearches(options?: {
    now?: Date;
}): Promise<{
    offered: number;
    noDriver: number;
}>;
/**
 * Scheduled missions with no driver, `searchBeforeMinutes` before their
 * time: the search starts. The staff hears of them through the back-office.
 */
export declare function startScheduled(options?: {
    now?: Date;
}): Promise<number>;
export declare function onScheduledSearch(listener: (mission: any) => unknown): void;
/**
 * Available drivers silent for `offlineAfterMinutes` (no position, since they
 * went available or since the last one) go offline. They are told by socket.
 */
export declare function offlineSilentDrivers(options?: {
    now?: Date;
}): Promise<number>;
/** A document that expires is announced this long before. */
export declare const EXPIRING_DAYS = 15;
/**
 * Approved documents expiring within `EXPIRING_DAYS`: the driver is told
 * once (`document_expiring`), unless a newer approved one already replaces it.
 */
export declare function warnExpiringDocuments(options?: {
    now?: Date;
}): Promise<number>;
export interface TickResult {
    expired: number;
    offered: number;
    noDriver: number;
    started: number;
    offline: number;
    documents: number;
}
/**
 * One turn of the task: expire the offers, start the scheduled missions due,
 * move the searches on; every 30 s put the silent drivers offline, every hour
 * warn of the documents expiring. The tests call it with their own clock.
 */
export declare function tick(options?: {
    now?: Date;
    silent?: boolean;
    documents?: boolean;
}): Promise<TickResult>;
export declare function startTask(): void;
export declare function stopTask(): void;
/**
 * The available drivers around a point, for the customer's map: positions
 * rounded to about 100 m and no driver id, so a driver can't be followed.
 */
export declare function nearbyDrivers(point: unknown, options?: {
    vehicleType?: string | null;
    radiusMeters?: number;
    limit?: number;
    now?: Date;
}): Promise<{
    lat: number;
    lng: number;
    heading: number | null;
    vehicle_type: string | null;
}[]>;
