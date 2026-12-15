/**
 * A refusal the app shows: `api.errors.dispatch.<key>` as the message, an HTTP
 * status, and what the app needs to explain it (`details`).
 *
 * 409 the mission or the driver isn't in a state for it (invalid_transition,
 * mission_taken, driver_busy); 410 an expired offer; 422 the request can't be
 * met as it is (too_far, cannot_go_online, invalid_mission); 404 not found.
 */
export class DispatchError extends Error {
    constructor(
        public key: string,
        public status: number,
        public details?: Record<string, unknown>
    ) {
        super(`api.errors.dispatch.${key}`)
        this.name = 'DispatchError'
    }

    /** The body of `res.error`. */
    toResponse(): { status: number; errors: string[]; details?: Record<string, unknown> } {
        return { status: this.status, errors: [this.message], ...(this.details ? { details: this.details } : {}) }
    }
}

export const isDispatchError = (err: unknown): err is DispatchError => err instanceof DispatchError

/** The Postgres constraint behind a unique violation, or null. */
export function violatedConstraint(err: any): string | null {
    if (err?.name !== 'SequelizeUniqueConstraintError') {
        return null
    }
    return err?.parent?.constraint ?? err?.original?.constraint ?? null
}
