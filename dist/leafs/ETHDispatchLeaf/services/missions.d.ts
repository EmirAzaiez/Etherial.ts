import type { Transaction } from 'sequelize';
import { Actor, MissionStatus } from './machine.js';
/** The index that keeps a driver to one mission in progress. */
export declare const ONE_ACTIVE_INDEX = "missions_one_active_per_driver";
/** What a project gives `createMission`: the leaf's columns, plus its own (`quote_id`…). */
export interface MissionInput {
    user_id: number;
    pickup: unknown;
    dropoff: unknown;
    pickup_address?: string | null;
    pickup_note?: string | null;
    dropoff_address?: string | null;
    dropoff_note?: string | null;
    vehicle_type?: string | null;
    scheduled_at?: Date | string | null;
    cash_to_collect?: number;
    cash_to_pay?: number;
    driver_earning?: number;
    [column: string]: unknown;
}
/**
 * Creates a mission: `searching` now, or `scheduled` with `scheduled_at`. The
 * project has priced it: the amounts are its own, integers in the smallest
 * unit of the currency.
 */
export declare function createMission(payload: MissionInput, options?: {
    transaction?: Transaction | null;
    actor?: Actor;
    now?: Date;
}): Promise<any>;
export interface TransitionOptions {
    actor: Actor;
    /** Why: a cancellation's reason (`no_show`, `safety`…), a withdrawal's. */
    reason?: string | null;
    transaction?: Transaction | null;
    now?: Date;
}
/**
 * Moves a mission, the only way its status changes: locks it, checks the
 * rule (409 invalid_transition, 422 too_far), writes the mission and its
 * history, the ledger on completion, the driver's status, closes the offers,
 * calls `onTransition` in the transaction; after the commit, the sockets and
 * `notify`.
 */
export declare function transition(mission: any, to: MissionStatus | string, options: TransitionOptions): Promise<any>;
/**
 * Accepts an offer: the driver takes a searching mission. Locks the mission,
 * then the driver, then the offer. The first of two drivers accepting at once
 * wins; the second gets a 409 mission_taken. An expired offer, a 410.
 */
export declare function acceptOffer(offerId: number, driverId: number, options?: {
    transaction?: Transaction | null;
    now?: Date;
}): Promise<any>;
/** Declines an offer: the driver won't be offered this mission again. */
export declare function declineOffer(offerId: number, driverId: number, options?: {
    transaction?: Transaction | null;
    now?: Date;
}): Promise<any>;
/** Cancels a mission and closes its offers. */
export declare function cancelMission(mission: any, options: {
    by: Actor;
    reason?: string | null;
    transaction?: Transaction | null;
    now?: Date;
}): Promise<any>;
/**
 * Gives a scheduled mission to a driver (staff). The driver starts it from
 * `startBeforeMinutes` before its time. Not a move: the status stays scheduled.
 */
export declare function assignDriver(mission: any, driverId: number | null, options?: {
    actor?: Actor;
    transaction?: Transaction | null;
}): Promise<any>;
/** Who receives a mission: its customer, its driver, or a driver it is offered to. */
export type MissionAudience = 'client' | 'driver' | 'offer';
/**
 * The mission as the apps receive it: points as `{ lat, lng }`, without the columns the project
 * keeps from that audience (`hiddenFields`). An offered driver gets what the driver gets, less
 * the `offer` fields.
 */
export declare function missionPayload(mission: any, audience?: MissionAudience): Record<string, unknown>;
/** The position of the driver of a mission in progress, for the customer: null otherwise. */
export declare function currentPosition(mission: any): Promise<{
    lat: number;
    lng: number;
    heading: number | null;
    recorded_at: Date;
} | null>;
