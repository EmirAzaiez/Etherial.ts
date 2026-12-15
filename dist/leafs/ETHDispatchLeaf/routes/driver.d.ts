import type { Request, Response } from 'express';
type AuthedRequest = Request & {
    user: any;
    form: any;
};
/** The answer of a route: a refusal of the leaf becomes its status and key; any other error, a 500. */
export declare function answer(res: Response, fn: () => Promise<{
    status?: number;
    data: unknown;
}>): Promise<void>;
/**
 * The driver app, the same for every project: the account's driver row, its
 * status and position, its vehicles and documents, the offers and the
 * missions' steps. Every route but sign-up needs a driver row (403
 * not_a_driver). Refusals answer `api.errors.dispatch.<key>` with `details`.
 *
 * Auth is decorated nearest the method: it runs before the form's check.
 */
export default class ETHDispatchDriverController {
    /** POST /dispatch/me — signs the account up to drive: 201 the new pending driver, 200 if it already was one. */
    become(req: AuthedRequest, res: Response): Promise<void>;
    /** GET /dispatch/me — what the app shows at launch and after a reconnection. */
    me(req: AuthedRequest, res: Response): Promise<void>;
    /** PUT /dispatch/me/status — `{ status: 'available' | 'offline', app_version? }`. 422 cannot_go_online with every reason. */
    status(req: AuthedRequest, res: Response): Promise<void>;
    /** POST /dispatch/me/location — one position, or `{ locations: [...] }`. An offline driver's are dropped (`recorded: 0`). */
    location(req: AuthedRequest, res: Response): Promise<void>;
    /** POST /dispatch/me/vehicles — offers a vehicle, pending for the staff; the first becomes the one driven. */
    addVehicle(req: AuthedRequest, res: Response): Promise<void>;
    /** PUT /dispatch/me/vehicle — `{ vehicle_id }`: the vehicle driven from now on. Offline only (409 driver_not_offline). */
    chooseVehicle(req: AuthedRequest, res: Response): Promise<void>;
    /** POST /dispatch/me/documents — `{ type, media_id, vehicle_id?, expires_at? }`: a document uploaded through ETHMediaLeaf. */
    addDocument(req: AuthedRequest, res: Response): Promise<void>;
    /** GET /dispatch/me/ledger?limit=20&offset=0 — the balance and the lines, the latest first. */
    ledger(req: AuthedRequest, res: Response): Promise<void>;
    /** GET /dispatch/me/earnings?days=7&tz=Africa/Dakar — what the driver earned today, each day, this month (their days). */
    earnings(req: AuthedRequest, res: Response): Promise<void>;
    /** POST /dispatch/offers/:id/accept — the mission, now the driver's. 410 offer_expired, 409 mission_taken. */
    accept(req: AuthedRequest, res: Response): Promise<void>;
    /** POST /dispatch/offers/:id/decline — the driver won't be offered this mission again. */
    decline(req: AuthedRequest, res: Response): Promise<void>;
    /** GET /dispatch/missions?status=completed,cancelled&limit=20&offset=0 — the driver's missions, the latest first. */
    missions(req: AuthedRequest, res: Response): Promise<void>;
    /** GET /dispatch/missions/:id — one of the driver's missions; another's is a 404. */
    mission(req: AuthedRequest, res: Response): Promise<void>;
    /** POST /dispatch/missions/:id/start — a scheduled mission assigned to the driver, from `startBeforeMinutes` before its time. */
    start(req: AuthedRequest, res: Response): Promise<void>;
    /** POST /dispatch/missions/:id/arrived — at the pickup, or at the dropoff: from a fresh position close enough (422 too_far). */
    arrived(req: AuthedRequest, res: Response): Promise<void>;
    /** POST /dispatch/missions/:id/picked-up — the passenger on board, the order collected. */
    pickedUp(req: AuthedRequest, res: Response): Promise<void>;
    /** POST /dispatch/missions/:id/complete — done, the cash collected: the ledger is written. */
    complete(req: AuthedRequest, res: Response): Promise<void>;
    /** POST /dispatch/missions/:id/withdraw — the driver gives the mission back: searching again, or to the staff if scheduled. */
    withdraw(req: AuthedRequest, res: Response): Promise<void>;
    /** POST /dispatch/missions/:id/cancel — `{ reason: 'no_show' }`, once the wait on the spot is over. */
    cancel(req: AuthedRequest, res: Response): Promise<void>;
    private step;
}
export {};
