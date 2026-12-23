var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import { DispatchError, violatedConstraint } from './errors.js';
import { afterCommit, emitToUser, notify, plain, withTransaction } from './events.js';
import { latLng, requirePoint } from './geo.js';
import { completionLines, ledger } from './ledger.js';
import { closePendingOffers, distanceFrom, lockDriver, releaseDriver } from './drivers.js';
import { actors, DriverApproval, DriverStatus, isActive, MissionStatus, noticesFor, OfferStatus, refusal, } from './machine.js';
import { dispatchModels, settings, state } from './options.js';
// ──────────────────────────────────────────────────────────────────────────
// The missions: created by the project, moved only by `transition()`.
//
// Lock order, everywhere: the mission, then the driver, then the offers. Two
// requests on the same mission wait for each other; none waits in a circle.
// ──────────────────────────────────────────────────────────────────────────
/** The index that keeps a driver to one mission in progress. */
export const ONE_ACTIVE_INDEX = 'missions_one_active_per_driver';
const AMOUNTS = ['cash_to_collect', 'cash_to_pay', 'driver_earning'];
/** The columns the leaf writes itself: a payload can't set them. */
const LEAF_COLUMNS = [
    'id',
    'status',
    'driver_id',
    'currency',
    'cancelled_by',
    'cancel_reason',
    'search_started_at',
    'accepted_at',
    'arrived_at_pickup_at',
    'picked_up_at',
    'arrived_at_dropoff_at',
    'completed_at',
    'cancelled_at',
];
/**
 * Creates a mission: `searching` now, or `scheduled` with `scheduled_at`. The
 * project has priced it: the amounts are its own, integers in the smallest
 * unit of the currency.
 */
export function createMission(payload_1) {
    return __awaiter(this, arguments, void 0, function* (payload, options = {}) {
        var _a, _b, _c;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        if (!Number.isInteger(payload === null || payload === void 0 ? void 0 : payload.user_id) || payload.user_id <= 0) {
            throw new DispatchError('invalid_mission', 422, { field: 'user_id' });
        }
        const pickup = requirePoint(payload.pickup, 'pickup');
        const dropoff = requirePoint(payload.dropoff, 'dropoff');
        const types = (_b = state.config.vehicleTypes) !== null && _b !== void 0 ? _b : [];
        if (payload.vehicle_type && !types.some((t) => t.key === payload.vehicle_type)) {
            throw new DispatchError('invalid_mission', 422, { field: 'vehicle_type' });
        }
        for (const field of AMOUNTS) {
            const value = payload[field];
            if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
                throw new DispatchError('invalid_mission', 422, { field });
            }
        }
        let scheduledAt = null;
        if (payload.scheduled_at) {
            scheduledAt = new Date(payload.scheduled_at);
            if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= now.getTime()) {
                throw new DispatchError('invalid_mission', 422, { field: 'scheduled_at' });
            }
        }
        const own = {};
        for (const [key, value] of Object.entries(payload)) {
            if (!LEAF_COLUMNS.includes(key)) {
                own[key] = value;
            }
        }
        const { Mission } = dispatchModels();
        const status = scheduledAt ? MissionStatus.SCHEDULED : MissionStatus.SEARCHING;
        const actor = (_c = options.actor) !== null && _c !== void 0 ? _c : actors.client(payload.user_id);
        return withTransaction(options.transaction, (transaction) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const mission = yield Mission.create(Object.assign(Object.assign({}, own), { pickup,
                dropoff, vehicle_type: payload.vehicle_type || null, scheduled_at: scheduledAt, status, driver_id: null, currency: settings().currency, search_started_at: status === MissionStatus.SEARCHING ? now : null }), { transaction });
            yield writeHistory(mission, null, status, actor, null, transaction);
            yield ((_b = (_a = state.config).onTransition) === null || _b === void 0 ? void 0 : _b.call(_a, { mission, from: null, to: status, actor, reason: null, transaction, notices: [] }));
            afterCommit(transaction, () => emitToUser(mission.user_id, 'dispatch:mission', missionPayload(mission, 'client')));
            return mission;
        }));
    });
}
function writeHistory(mission, from, to, actor, reason, transaction, driverId) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b;
        const { MissionStatusHistory } = dispatchModels();
        yield MissionStatusHistory.create({
            mission_id: mission.id,
            from_status: from,
            to_status: to,
            actor: actor.kind,
            actor_id: (_a = actor.id) !== null && _a !== void 0 ? _a : null,
            driver_id: driverId === undefined ? ((_b = mission.driver_id) !== null && _b !== void 0 ? _b : null) : driverId,
            reason,
        }, { transaction });
    });
}
const idOf = (mission) => (typeof mission === 'number' ? mission : Number(mission === null || mission === void 0 ? void 0 : mission.id));
function lockMission(missionId, transaction) {
    return __awaiter(this, void 0, void 0, function* () {
        const { Mission } = dispatchModels();
        const mission = yield Mission.findByPk(missionId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!mission) {
            throw new DispatchError('mission_not_found', 404, { mission_id: missionId });
        }
        return mission;
    });
}
/**
 * Moves a mission, the only way its status changes: locks it, checks the
 * rule (409 invalid_transition, 422 too_far), writes the mission and its
 * history, the ledger on completion, the driver's status, closes the offers,
 * calls `onTransition` in the transaction; after the commit, the sockets and
 * `notify`.
 */
export function transition(mission, to, options) {
    return __awaiter(this, void 0, void 0, function* () {
        return withTransaction(options.transaction, (transaction) => __awaiter(this, void 0, void 0, function* () {
            const locked = yield lockMission(idOf(mission), transaction);
            return applyTransition(locked, to, options, transaction, null);
        }));
    });
}
/**
 * Accepts an offer: the driver takes a searching mission. Locks the mission,
 * then the driver, then the offer. The first of two drivers accepting at once
 * wins; the second gets a 409 mission_taken. An expired offer, a 410.
 */
export function acceptOffer(offerId_1, driverId_1) {
    return __awaiter(this, arguments, void 0, function* (offerId, driverId, options = {}) {
        const { MissionOffer } = dispatchModels();
        return withTransaction(options.transaction, (transaction) => __awaiter(this, void 0, void 0, function* () {
            const found = yield MissionOffer.findByPk(offerId, { transaction });
            if (!found || found.driver_id !== driverId) {
                throw new DispatchError('offer_not_found', 404, { offer_id: offerId });
            }
            const mission = yield lockMission(found.mission_id, transaction);
            yield lockDriver(driverId, transaction);
            const offer = yield MissionOffer.findByPk(offerId, { transaction, lock: transaction.LOCK.UPDATE });
            return applyTransition(mission, MissionStatus.EN_ROUTE_TO_PICKUP, { actor: actors.driver(driverId), now: options.now }, transaction, offer);
        }));
    });
}
/** Declines an offer: the driver won't be offered this mission again. */
export function declineOffer(offerId_1, driverId_1) {
    return __awaiter(this, arguments, void 0, function* (offerId, driverId, options = {}) {
        var _a;
        const { MissionOffer } = dispatchModels();
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        return withTransaction(options.transaction, (transaction) => __awaiter(this, void 0, void 0, function* () {
            const offer = yield MissionOffer.findByPk(offerId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!offer || offer.driver_id !== driverId) {
                throw new DispatchError('offer_not_found', 404, { offer_id: offerId });
            }
            if (offer.status !== OfferStatus.PENDING) {
                return offer;
            }
            yield offer.update({ status: OfferStatus.DECLINED, responded_at: now }, { transaction });
            return offer;
        }));
    });
}
/** Cancels a mission and closes its offers. */
export function cancelMission(mission, options) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        return transition(mission, MissionStatus.CANCELLED, { actor: options.by, reason: (_a = options.reason) !== null && _a !== void 0 ? _a : null, transaction: options.transaction, now: options.now });
    });
}
/**
 * Gives a scheduled mission to a driver (staff). The driver starts it from
 * `startBeforeMinutes` before its time. Not a move: the status stays scheduled.
 */
export function assignDriver(mission_1, driverId_1) {
    return __awaiter(this, arguments, void 0, function* (mission, driverId, options = {}) {
        return withTransaction(options.transaction, (transaction) => __awaiter(this, void 0, void 0, function* () {
            const locked = yield lockMission(idOf(mission), transaction);
            if (locked.status !== MissionStatus.SCHEDULED) {
                throw new DispatchError('invalid_transition', 409, { from: locked.status, code: 'not_scheduled' });
            }
            let driver = null;
            if (driverId !== null) {
                driver = yield lockDriver(driverId, transaction);
                if (driver.approval !== DriverApproval.APPROVED) {
                    throw new DispatchError('driver_not_approved', 409, { driver_id: driverId });
                }
            }
            yield locked.update({ driver_id: driverId }, { transaction });
            if (driver) {
                afterCommit(transaction, () => {
                    emitToUser(driver.user_id, 'dispatch:mission', missionPayload(locked));
                    notify({ kind: 'scheduled_assigned', to: 'driver', user_id: driver.user_id, mission: plain(locked), driver: plain(driver) });
                });
            }
            return locked;
        }));
    });
}
/** The time column each status stamps. */
const STAMPS = {
    [MissionStatus.EN_ROUTE_TO_PICKUP]: 'accepted_at',
    [MissionStatus.AT_PICKUP]: 'arrived_at_pickup_at',
    [MissionStatus.EN_ROUTE_TO_DROPOFF]: 'picked_up_at',
    [MissionStatus.AT_DROPOFF]: 'arrived_at_dropoff_at',
    [MissionStatus.COMPLETED]: 'completed_at',
    [MissionStatus.CANCELLED]: 'cancelled_at',
};
/**
 * Checks an accepting driver's offer: 410 expired, 409 taken. A pending offer
 * past its time is refused as expired; the task writes the expiry.
 */
function checkOffer(mission, offer, driverId, now) {
    if (!offer || offer.driver_id !== driverId || offer.mission_id !== mission.id) {
        throw new DispatchError('offer_not_found', 404);
    }
    const late = offer.status === OfferStatus.PENDING && new Date(offer.expires_at).getTime() <= now.getTime();
    if (late || offer.status === OfferStatus.EXPIRED) {
        throw new DispatchError('offer_expired', 410, { offer_id: offer.id });
    }
    if (mission.status !== MissionStatus.SEARCHING || offer.status === OfferStatus.CLOSED) {
        throw new DispatchError(mission.status === MissionStatus.CANCELLED ? 'mission_cancelled' : 'mission_taken', 409, { mission_id: mission.id });
    }
    if (offer.status !== OfferStatus.PENDING) {
        throw new DispatchError('invalid_transition', 409, { offer_status: offer.status });
    }
}
function applyTransition(mission, to, options, transaction, offer) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b, _c, _d, _e, _f;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const config = settings();
        const { actor } = options;
        const reason = (_b = options.reason) !== null && _b !== void 0 ? _b : null;
        const from = mission.status;
        const accepting = from === MissionStatus.SEARCHING && to === MissionStatus.EN_ROUTE_TO_PICKUP;
        // The driver taking the mission: locked after the mission, before the offers.
        let driver = null;
        if (accepting) {
            if (actor.kind !== 'driver' || !actor.id) {
                throw new DispatchError('invalid_transition', 409, { from, to, code: 'no_rule' });
            }
            driver = yield lockDriver(actor.id, transaction);
            if (!offer) {
                const { MissionOffer } = dispatchModels();
                offer = yield MissionOffer.findOne({ where: { mission_id: mission.id, driver_id: actor.id }, transaction, lock: transaction.LOCK.UPDATE });
            }
            checkOffer(mission, offer, actor.id, now);
        }
        else if (offer && mission.status !== MissionStatus.SEARCHING) {
            throw new DispatchError(mission.status === MissionStatus.CANCELLED ? 'mission_cancelled' : 'mission_taken', 409, { mission_id: mission.id });
        }
        const refused = refusal(mission, to, actor, config, now, reason);
        if (refused) {
            throw new DispatchError('invalid_transition', 409, { from, to, code: refused });
        }
        // Arrival is declared on the spot only, from a fresh position.
        if (actor.kind === 'driver' && (to === MissionStatus.AT_PICKUP || to === MissionStatus.AT_DROPOFF)) {
            const point = to === MissionStatus.AT_PICKUP ? mission.pickup : mission.dropoff;
            const limit = to === MissionStatus.AT_PICKUP ? config.pickupMeters : config.dropoffMeters;
            const distance = yield distanceFrom(actor.id, point, { transaction, now });
            if (!distance || !distance.fresh) {
                throw new DispatchError('location_stale', 422, { fresh_seconds: config.freshSeconds });
            }
            if (distance.meters > limit) {
                throw new DispatchError('too_far', 422, { meters: Math.round(distance.meters), limit });
            }
        }
        const previousDriverId = (_c = mission.driver_id) !== null && _c !== void 0 ? _c : null;
        const changes = { status: to };
        const stamp = STAMPS[to];
        if (stamp) {
            changes[stamp] = now;
        }
        if (to === MissionStatus.EN_ROUTE_TO_PICKUP) {
            const driverId = accepting ? actor.id : previousDriverId;
            driver !== null && driver !== void 0 ? driver : (driver = yield lockDriver(driverId, transaction));
            if (driver.approval !== DriverApproval.APPROVED) {
                throw new DispatchError('driver_not_approved', 409, { driver_id: driverId });
            }
            if (accepting && driver.status !== DriverStatus.AVAILABLE) {
                throw new DispatchError('driver_not_available', 409, { status: driver.status });
            }
            changes.driver_id = driverId;
        }
        // Back to searching: without the driver who withdrew, a new search clock.
        if (to === MissionStatus.SEARCHING) {
            changes.driver_id = null;
            changes.search_started_at = now;
            for (const column of ['accepted_at', 'arrived_at_pickup_at']) {
                changes[column] = null;
            }
        }
        if (to === MissionStatus.CANCELLED) {
            changes.cancelled_by = actor.kind;
            changes.cancel_reason = reason;
        }
        try {
            yield mission.update(changes, { transaction });
        }
        catch (err) {
            if (violatedConstraint(err) === ONE_ACTIVE_INDEX) {
                throw new DispatchError('driver_busy', 409, { driver_id: changes.driver_id });
            }
            throw err;
        }
        yield writeHistory(mission, from, to, actor, reason, transaction, to === MissionStatus.SEARCHING ? previousDriverId : undefined);
        // The offers: the accepted one, and every other pending one closed.
        const closed = yield closeOffers(mission, transaction, accepting ? offer : null, now, to);
        // On a mission, the driver is offered nothing else.
        if (driver) {
            yield driver.update({ status: DriverStatus.ON_MISSION, status_changed_at: now }, { transaction });
            yield closePendingOffers(driver, transaction);
        }
        // The ledger, in the same transaction as the completion.
        if (to === MissionStatus.COMPLETED && previousDriverId) {
            for (const line of completionLines(mission)) {
                yield ledger.add(previousDriverId, line, { transaction });
            }
        }
        // A driver who no longer holds the mission is free, or offline when something stops them.
        let released = null;
        if (previousDriverId && isActive(from) && !isActive(to)) {
            released = yield lockDriver(previousDriverId, transaction);
            yield releaseDriver(released, transaction);
        }
        // The notices, built in the transaction: `onTransition` receives them (a project's outbox
        // writes them in the same commit), `notify` the same ones after the commit.
        const driverForNotice = (_d = driver !== null && driver !== void 0 ? driver : released) !== null && _d !== void 0 ? _d : (previousDriverId ? { id: previousDriverId } : null);
        const driverUserId = yield driverUserIdOf(driverForNotice, transaction);
        const notices = noticesFor(from, to, actor, Boolean(previousDriverId || driver)).map((notice) => ({
            kind: notice.kind,
            to: notice.to,
            user_id: notice.to === 'client' ? mission.user_id : driverUserId,
            mission: plain(mission),
            driver: driverForNotice ? plain(driverForNotice) : null,
            transition: { from, to, actor: actor.kind },
        }));
        yield ((_f = (_e = state.config).onTransition) === null || _f === void 0 ? void 0 : _f.call(_e, { mission, from, to, actor, reason, transaction, notices }));
        afterCommit(transaction, () => __awaiter(this, void 0, void 0, function* () {
            emitToUser(mission.user_id, 'dispatch:mission', missionPayload(mission, 'client'));
            if (driverUserId) {
                emitToUser(driverUserId, 'dispatch:mission', missionPayload(mission));
            }
            for (const offerClosed of closed) {
                emitToUser(offerClosed.user_id, 'dispatch:offer_closed', { offer_id: offerClosed.offer_id, mission_id: mission.id, status: OfferStatus.CLOSED });
            }
            for (const notice of notices) {
                notify(notice);
            }
        }));
        return mission;
    });
}
/** The account behind a driver row, read if only its id is known. */
function driverUserIdOf(driver, transaction) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        if (!driver) {
            return null;
        }
        if (driver.user_id) {
            return driver.user_id;
        }
        const { Driver } = dispatchModels();
        const row = yield Driver.findByPk(driver.id, { transaction });
        return (_a = row === null || row === void 0 ? void 0 : row.user_id) !== null && _a !== void 0 ? _a : null;
    });
}
/**
 * Settles the mission's offers after a move: the accepted one is accepted,
 * the other pending ones closed when the mission leaves `searching`. Returns
 * who to tell.
 */
function closeOffers(mission, transaction, accepted, now, to) {
    return __awaiter(this, void 0, void 0, function* () {
        const { MissionOffer, Driver } = dispatchModels();
        if (accepted) {
            yield accepted.update({ status: OfferStatus.ACCEPTED, responded_at: now }, { transaction });
        }
        if (to === MissionStatus.SEARCHING) {
            return [];
        }
        const pending = yield MissionOffer.findAll({ where: { mission_id: mission.id, status: OfferStatus.PENDING }, transaction, lock: transaction.LOCK.UPDATE });
        const told = [];
        for (const offer of pending) {
            yield offer.update({ status: OfferStatus.CLOSED, responded_at: now }, { transaction });
            const driver = yield Driver.findByPk(offer.driver_id, { transaction });
            if (driver) {
                told.push({ offer_id: offer.id, user_id: driver.user_id });
            }
        }
        return told;
    });
}
/**
 * The mission as the apps receive it: points as `{ lat, lng }`, without the columns the project
 * keeps from that audience (`hiddenFields`). An offered driver gets what the driver gets, less
 * the `offer` fields.
 */
export function missionPayload(mission, audience = 'driver') {
    var _a, _b;
    const row = plain(mission);
    const payload = Object.assign(Object.assign({}, row), { pickup: latLng(row.pickup), dropoff: latLng(row.dropoff) });
    const hidden = state.config.hiddenFields;
    const fields = audience === 'client' ? hidden === null || hidden === void 0 ? void 0 : hidden.client : audience === 'offer' ? [...((_a = hidden === null || hidden === void 0 ? void 0 : hidden.driver) !== null && _a !== void 0 ? _a : []), ...((_b = hidden === null || hidden === void 0 ? void 0 : hidden.offer) !== null && _b !== void 0 ? _b : [])] : hidden === null || hidden === void 0 ? void 0 : hidden.driver;
    for (const field of fields !== null && fields !== void 0 ? fields : []) {
        delete payload[field];
    }
    return payload;
}
/** The position of the driver of a mission in progress, for the customer: null otherwise. */
export function currentPosition(mission) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        if (!isActive(mission === null || mission === void 0 ? void 0 : mission.status) || !mission.driver_id) {
            return null;
        }
        const { DriverLocation } = dispatchModels();
        const location = yield DriverLocation.findByPk(mission.driver_id);
        if (!location) {
            return null;
        }
        return Object.assign(Object.assign({}, latLng(location.position)), { heading: (_a = location.heading) !== null && _a !== void 0 ? _a : null, recorded_at: location.recorded_at });
    });
}
