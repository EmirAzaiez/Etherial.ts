import { LocationInput } from './drivers.js';
/** Vehicles a driver may keep in use at once: enough for a family car and a moto, not a fleet. */
export declare const MAX_VEHICLES = 10;
/** The account's driver row, or a 403: the account never signed up to drive. */
export declare function requireDriver(userId: number): Promise<any>;
/**
 * Signs the account up to drive: a `pending` driver, offline, for the staff
 * to approve. Twice is harmless: the existing row comes back.
 */
export declare function becomeDriver(userId: number): Promise<{
    driver: any;
    created: boolean;
}>;
export declare function vehiclePayload(vehicle: any, driver?: any): Record<string, unknown>;
export declare function documentPayload(document: any): Record<string, unknown>;
/**
 * Everything the driver app shows at launch or after a reconnection, when a
 * socket event may have been missed: the driver, why they may not go online,
 * their vehicles and documents, the mission in progress, the scheduled ones
 * assigned to them, the offer waiting for an answer, the balance, and the
 * settings the app needs (an offer's life, the wait before a no-show…).
 */
export declare function driverSnapshot(driver: any, options?: {
    now?: Date;
}): Promise<Record<string, unknown>>;
export interface VehicleInput {
    vehicle_type?: string | null;
    make?: string | null;
    model?: string | null;
    color?: string | null;
    plate?: string | null;
    year?: number | null;
}
/**
 * The driver offers a vehicle, `pending` for the staff. The first one becomes
 * the active one; another is picked with `chooseVehicle`.
 */
export declare function addVehicle(driver: any, input: VehicleInput): Promise<any>;
/** The driver picks the vehicle they drive. Offline only: an available driver's type is what the search reads. */
export declare function chooseVehicle(driver: any, vehicleId: number): Promise<any>;
export interface DocumentInput {
    type: string;
    media_id: number;
    vehicle_id?: number | null;
    expires_at?: string | Date | null;
}
/**
 * The driver sends a document already uploaded through ETHMediaLeaf (their
 * own, confirmed). It waits for the staff; an approved one it replaces keeps
 * counting until then.
 */
export declare function addDocument(driver: any, input: DocumentInput, options?: {
    now?: Date;
}): Promise<any>;
/** The driver's statement: the balance and the lines, the latest first. */
export declare function ledgerPage(driver: any, query?: {
    limit?: unknown;
    offset?: unknown;
}): Promise<Record<string, unknown>>;
/**
 * What the driver earned (their EARNING lines), by day in their zone: today, each of the last `days`
 * days (7, at most 31, the oldest first, days without a mission included) and the month so far.
 * One query of a month's lines, summed here: no SQL of a given database for the zones.
 */
export declare function earningsSummary(driver: any, query?: {
    days?: unknown;
    tz?: unknown;
}): Promise<Record<string, unknown>>;
/** The driver's missions, the latest first; `status` narrows them. A mission they withdrew from is no longer theirs. */
export declare function driverMissions(driver: any, query?: {
    limit?: unknown;
    offset?: unknown;
    status?: unknown;
}): Promise<Record<string, unknown>>;
/** One of the driver's missions, or a 404: another's mission is not found, not forbidden. */
export declare function driverMission(driver: any, missionId: number): Promise<any>;
export type MissionStep = 'start' | 'arrived' | 'picked-up' | 'complete' | 'withdraw' | 'cancel';
/**
 * A step of the driver's mission. `arrived` is at the pickup or at the
 * dropoff depending on where the mission is. A position sent with the step
 * is recorded first: the arrival is checked against it. Withdrawing from a
 * scheduled mission gives it back to the staff (and to the search, at its
 * time); from a mission in progress, it starts the search again.
 */
export declare function missionStep(driver: any, missionId: number, step: MissionStep, input?: {
    reason?: string | null;
    location?: LocationInput | null;
}): Promise<any>;
/**
 * The Live Map: the drivers online (available or on a mission) with their
 * exact position, and the missions not over (searching, scheduled within the
 * day, in progress). For the staff only: the route checks the page's right.
 */
export declare function liveMap(options?: {
    now?: Date;
}): Promise<Record<string, unknown>>;
