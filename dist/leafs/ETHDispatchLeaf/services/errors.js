/**
 * A refusal the app shows: `api.errors.dispatch.<key>` as the message, an HTTP
 * status, and what the app needs to explain it (`details`).
 *
 * 409 the mission or the driver isn't in a state for it (invalid_transition,
 * mission_taken, driver_busy); 410 an expired offer; 422 the request can't be
 * met as it is (too_far, cannot_go_online, invalid_mission); 404 not found.
 */
export class DispatchError extends Error {
    constructor(key, status, details) {
        super(`api.errors.dispatch.${key}`);
        this.key = key;
        this.status = status;
        this.details = details;
        this.name = 'DispatchError';
    }
    /** The body of `res.error`. */
    toResponse() {
        return Object.assign({ status: this.status, errors: [this.message] }, (this.details ? { details: this.details } : {}));
    }
}
export const isDispatchError = (err) => err instanceof DispatchError;
/** The Postgres constraint behind a unique violation, or null. */
export function violatedConstraint(err) {
    var _a, _b, _c, _d;
    if ((err === null || err === void 0 ? void 0 : err.name) !== 'SequelizeUniqueConstraintError') {
        return null;
    }
    return (_d = (_b = (_a = err === null || err === void 0 ? void 0 : err.parent) === null || _a === void 0 ? void 0 : _a.constraint) !== null && _b !== void 0 ? _b : (_c = err === null || err === void 0 ? void 0 : err.original) === null || _c === void 0 ? void 0 : _c.constraint) !== null && _d !== void 0 ? _d : null;
}
