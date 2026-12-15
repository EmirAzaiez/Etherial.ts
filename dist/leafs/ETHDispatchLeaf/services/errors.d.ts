/**
 * A refusal the app shows: `api.errors.dispatch.<key>` as the message, an HTTP
 * status, and what the app needs to explain it (`details`).
 *
 * 409 the mission or the driver isn't in a state for it (invalid_transition,
 * mission_taken, driver_busy); 410 an expired offer; 422 the request can't be
 * met as it is (too_far, cannot_go_online, invalid_mission); 404 not found.
 */
export declare class DispatchError extends Error {
    key: string;
    status: number;
    details?: Record<string, unknown>;
    constructor(key: string, status: number, details?: Record<string, unknown>);
    /** The body of `res.error`. */
    toResponse(): {
        status: number;
        errors: string[];
        details?: Record<string, unknown>;
    };
}
export declare const isDispatchError: (err: unknown) => err is DispatchError;
/** The Postgres constraint behind a unique violation, or null. */
export declare function violatedConstraint(err: any): string | null;
