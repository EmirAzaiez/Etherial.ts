// ──────────────────────────────────────────────────────────────────────────
// The mission's state machine, with no database: which status may follow
// which, for whom, and the rules that only need the mission and the clock.
// The distance, the offers and the locks are checked by `missions.ts`.
// ──────────────────────────────────────────────────────────────────────────
export var MissionStatus;
(function (MissionStatus) {
    MissionStatus["SCHEDULED"] = "scheduled";
    MissionStatus["SEARCHING"] = "searching";
    MissionStatus["EN_ROUTE_TO_PICKUP"] = "en_route_to_pickup";
    MissionStatus["AT_PICKUP"] = "at_pickup";
    MissionStatus["EN_ROUTE_TO_DROPOFF"] = "en_route_to_dropoff";
    MissionStatus["AT_DROPOFF"] = "at_dropoff";
    MissionStatus["COMPLETED"] = "completed";
    MissionStatus["CANCELLED"] = "cancelled";
    MissionStatus["NO_DRIVER"] = "no_driver";
})(MissionStatus || (MissionStatus = {}));
export const MISSION_STATUSES = Object.values(MissionStatus);
/** A driver holds the mission: one at a time per driver (index `missions_one_active_per_driver`). */
export const ACTIVE_STATUSES = [
    MissionStatus.EN_ROUTE_TO_PICKUP,
    MissionStatus.AT_PICKUP,
    MissionStatus.EN_ROUTE_TO_DROPOFF,
    MissionStatus.AT_DROPOFF,
];
/** Nothing follows them. `no_driver` is not one: the search can start again. */
export const FINAL_STATUSES = [MissionStatus.COMPLETED, MissionStatus.CANCELLED];
export const isActive = (status) => ACTIVE_STATUSES.includes(status);
export const isFinal = (status) => FINAL_STATUSES.includes(status);
export var DriverStatus;
(function (DriverStatus) {
    DriverStatus["OFFLINE"] = "offline";
    DriverStatus["AVAILABLE"] = "available";
    DriverStatus["ON_MISSION"] = "on_mission";
})(DriverStatus || (DriverStatus = {}));
export var DriverApproval;
(function (DriverApproval) {
    DriverApproval["PENDING"] = "pending";
    DriverApproval["APPROVED"] = "approved";
    DriverApproval["SUSPENDED"] = "suspended";
})(DriverApproval || (DriverApproval = {}));
export var OfferStatus;
(function (OfferStatus) {
    OfferStatus["PENDING"] = "pending";
    OfferStatus["ACCEPTED"] = "accepted";
    OfferStatus["DECLINED"] = "declined";
    OfferStatus["EXPIRED"] = "expired";
    OfferStatus["CLOSED"] = "closed";
})(OfferStatus || (OfferStatus = {}));
export const actors = {
    client: (userId) => ({ kind: 'client', id: userId }),
    driver: (driverId) => ({ kind: 'driver', id: driverId }),
    support: (userId) => ({ kind: 'support', id: userId !== null && userId !== void 0 ? userId : null }),
    system: () => ({ kind: 'system', id: null }),
};
const S = MissionStatus;
const BEFORE_PICKUP = [S.SCHEDULED, S.SEARCHING, S.EN_ROUTE_TO_PICKUP, S.AT_PICKUP, S.NO_DRIVER];
const NOT_FINAL = MISSION_STATUSES.filter((s) => !isFinal(s));
/**
 * Every allowed move. A move missing here is refused, whoever asks. The
 * conditions that depend on the clock are in `refusal`; at_dropoff is taken
 * out by `rulesFor` when the project skips it.
 */
export const RULES = [
    { from: [S.SCHEDULED], to: S.SEARCHING, actors: ['system', 'support'] },
    { from: [S.SCHEDULED], to: S.EN_ROUTE_TO_PICKUP, actors: ['driver'] },
    { from: [S.SEARCHING], to: S.EN_ROUTE_TO_PICKUP, actors: ['driver'] },
    { from: [S.SEARCHING], to: S.NO_DRIVER, actors: ['system'] },
    { from: [S.EN_ROUTE_TO_PICKUP], to: S.AT_PICKUP, actors: ['driver'] },
    { from: [S.AT_PICKUP], to: S.EN_ROUTE_TO_DROPOFF, actors: ['driver'] },
    { from: [S.EN_ROUTE_TO_DROPOFF], to: S.AT_DROPOFF, actors: ['driver'] },
    { from: [S.AT_DROPOFF], to: S.COMPLETED, actors: ['driver', 'support'] },
    // Without at_dropoff the driver completes from the road; with it, only the staff skips it.
    { from: [S.EN_ROUTE_TO_DROPOFF], to: S.COMPLETED, actors: ['driver', 'support'] },
    // The driver withdraws: the search starts again without them.
    { from: [S.EN_ROUTE_TO_PICKUP, S.AT_PICKUP], to: S.SEARCHING, actors: ['driver', 'support'] },
    { from: [S.NO_DRIVER], to: S.SEARCHING, actors: ['client', 'support'] },
    { from: BEFORE_PICKUP, to: S.CANCELLED, actors: ['client'] },
    // The customer didn't come: only after waiting on the spot.
    { from: [S.AT_PICKUP, S.AT_DROPOFF], to: S.CANCELLED, actors: ['driver'] },
    { from: NOT_FINAL, to: S.CANCELLED, actors: ['support'] },
];
export const DEFAULT_MACHINE_SETTINGS = {
    dropoff: true,
    startBeforeMinutes: 45,
    searchBeforeMinutes: 20,
    waitMinutes: 5,
};
/** The rules in force: without at_dropoff, nothing goes to it and the driver completes from the road. */
export function rulesFor(settings) {
    return RULES.filter((rule) => {
        if (settings.dropoff) {
            return true;
        }
        return rule.to !== S.AT_DROPOFF;
    });
}
export function findRule(from, to, actor, settings) {
    var _a;
    return (_a = rulesFor(settings).find((rule) => rule.to === to && rule.from.includes(from) && rule.actors.includes(actor))) !== null && _a !== void 0 ? _a : null;
}
/** Where `actor` may take a mission in `from`: the buttons an app shows. */
export function nextStatuses(from, actor, settings) {
    return rulesFor(settings)
        .filter((rule) => rule.from.includes(from) && rule.actors.includes(actor))
        .map((rule) => rule.to);
}
const time = (value) => (value ? new Date(value).getTime() : null);
const MINUTE = 60 * 1000;
/**
 * Why `actor` may not take `mission` to `to` at `now`, or null when the
 * machine allows it. Pure: the service adds what needs the database.
 */
export function refusal(mission, to, actor, settings, now, reason) {
    const from = mission.status;
    if (from === to) {
        return 'same_status';
    }
    // The staff skipping at_dropoff is allowed; the driver only when the project has no at_dropoff.
    if (from === S.EN_ROUTE_TO_DROPOFF && to === S.COMPLETED && actor.kind === 'driver' && settings.dropoff) {
        return 'dropoff_required';
    }
    if (!findRule(from, to, actor.kind, settings)) {
        return 'no_rule';
    }
    if (actor.kind === 'client' && mission.user_id && actor.id !== mission.user_id) {
        return 'not_your_mission';
    }
    // A driver acts on their own mission. Accepting a searching one is the
    // exception: the offer, checked by the service, gives the right to it.
    const accepting = from === S.SEARCHING && to === S.EN_ROUTE_TO_PICKUP;
    if (actor.kind === 'driver' && !accepting && mission.driver_id !== actor.id) {
        return 'not_your_mission';
    }
    const scheduledAt = time(mission.scheduled_at);
    if (from === S.SCHEDULED && to === S.SEARCHING && actor.kind === 'system') {
        if (mission.driver_id) {
            return 'driver_assigned';
        }
        if (scheduledAt !== null && now.getTime() < scheduledAt - settings.searchBeforeMinutes * MINUTE) {
            return 'too_early';
        }
    }
    if (from === S.SCHEDULED && to === S.EN_ROUTE_TO_PICKUP) {
        if (scheduledAt !== null && now.getTime() < scheduledAt - settings.startBeforeMinutes * MINUTE) {
            return 'too_early';
        }
    }
    if (to === S.CANCELLED && actor.kind === 'driver') {
        if (reason !== 'no_show') {
            return 'reason_required';
        }
        const arrived = time(from === S.AT_PICKUP ? mission.arrived_at_pickup_at : mission.arrived_at_dropoff_at);
        if (arrived === null || now.getTime() < arrived + settings.waitMinutes * MINUTE) {
            return 'wait_not_over';
        }
    }
    return null;
}
/** Who hears about a move, and as what. The one who made it is not told. */
export function noticesFor(from, to, actor, hadDriver) {
    switch (to) {
        case S.EN_ROUTE_TO_PICKUP:
            return [{ kind: 'accepted', to: 'client' }];
        case S.AT_PICKUP:
            return [{ kind: 'at_pickup', to: 'client' }];
        case S.EN_ROUTE_TO_DROPOFF:
            return [{ kind: 'picked_up', to: 'client' }];
        case S.AT_DROPOFF:
            return [{ kind: 'at_dropoff', to: 'client' }];
        case S.COMPLETED:
            return [
                { kind: 'completed', to: 'client' },
                { kind: 'completed', to: 'driver' },
            ];
        case S.NO_DRIVER:
            return [{ kind: 'no_driver', to: 'client' }];
        case S.SEARCHING:
            return isActive(from) ? [{ kind: 'driver_withdrew', to: 'client' }] : [];
        case S.CANCELLED: {
            const told = [];
            if (actor.kind !== 'client') {
                told.push({ kind: 'cancelled', to: 'client' });
            }
            if (actor.kind !== 'driver' && hadDriver) {
                told.push({ kind: 'cancelled', to: 'driver' });
            }
            return told;
        }
        default:
            return [];
    }
}
