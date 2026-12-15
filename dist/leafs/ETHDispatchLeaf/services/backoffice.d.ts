/** The driver may drive once their vehicle and documents are approved too. */
export declare function approveDriver(driverId: number, options?: {
    by?: number | null;
    note?: string | null;
}): Promise<any>;
/**
 * Stops a driver, with the reason they will read. Available, they go offline
 * at once; on a mission, they finish it and go offline at its end.
 */
export declare function suspendDriver(driverId: number, options?: {
    by?: number | null;
    note?: string | null;
}): Promise<any>;
/** Takes an available driver offline: a phone left on in a pocket, a driver who went home. */
export declare function setDriverOffline(driverId: number, options?: {
    by?: number | null;
}): Promise<any>;
export type Review = 'approve' | 'reject';
/** A vehicle checked by the staff. Rejected, the reason is required, and the driver driving it goes offline. */
export declare function reviewVehicle(vehicleId: number, review: Review, options?: {
    by?: number | null;
    reason?: string | null;
}): Promise<any>;
/** A document checked by the staff. Rejected, the reason is required, and a driver it now stops goes offline. */
export declare function reviewDocument(documentId: number, review: Review, options?: {
    by?: number | null;
    reason?: string | null;
}): Promise<any>;
export type CashMove = 'settlement' | 'payout' | 'adjustment';
/**
 * Money that changed hands outside the app, written in the driver's ledger.
 * `settlement`: the driver paid the platform (the amount, positive, lowers
 * what they owe). `payout`: the platform paid the driver (positive, it is
 * taken off their balance). `adjustment`: signed, with a note: a correction.
 */
export declare function recordCash(driverId: number, move: CashMove, amount: number, options?: {
    by?: number | null;
    note?: string | null;
}): Promise<{
    entry: any;
    balance: number;
}>;
/** Gives a scheduled mission to a driver, or takes it back (`null`): it goes to the search at its time. */
export declare function staffAssign(missionId: number, driverId: number | null, options?: {
    by?: number | null;
}): Promise<any>;
/** The search again: a scheduled mission now, a driver who doesn't move, a mission no driver took. */
export declare function staffRestartSearch(missionId: number, options?: {
    by?: number | null;
    reason?: string | null;
}): Promise<any>;
/** Completes a mission the driver couldn't close (no network, a dead phone): the ledger is written. */
export declare function staffComplete(missionId: number, options?: {
    by?: number | null;
    reason?: string | null;
}): Promise<any>;
/** Cancels a mission at any point before its end, with the reason the customer and the driver are given. */
export declare function staffCancel(missionId: number, options?: {
    by?: number | null;
    reason?: string | null;
}): Promise<any>;
/** A refusal of the leaf, said for the back-office; anything else, its own message. */
export declare function staffMessage(err: unknown): string;
