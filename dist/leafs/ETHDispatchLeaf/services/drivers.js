var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import { QueryTypes } from 'sequelize';
import { DocumentApproval } from '../models/DriverDocument.js';
import { VehicleApproval } from '../models/DriverVehicle.js';
import { DispatchError } from './errors.js';
import { afterCommit, emitToUser, notify, plain, withTransaction } from './events.js';
import { geographySql, latLng, toPoint } from './geo.js';
import { ledger, overDebtLimit } from './ledger.js';
import { ACTIVE_STATUSES, DriverApproval, DriverStatus, OfferStatus } from './machine.js';
import { debtLimit, dispatchModels, sequelize, settings, state, tableOf } from './options.js';
const MESSAGES = {
    not_approved: 'Your account is not approved yet.',
    suspended: 'Your account is suspended.',
    no_vehicle: 'Choose the vehicle you drive.',
    vehicle_not_approved: 'Your vehicle is not approved yet.',
    vehicle_type_missing: 'Your vehicle has no type yet: staff set it.',
    document_missing: 'A document is missing.',
    document_pending: 'A document is waiting for approval.',
    document_expired: 'A document has expired.',
    debt_limit: 'Settle your balance before going online again.',
};
const problem = (code, data) => (Object.assign({ code, message: MESSAGES[code] }, (data ? { data } : {})));
/**
 * Every reason the driver may not go available, all at once so the app shows
 * them together: the account approved, an approved active vehicle, the
 * config's documents approved and valid, a debt under the limit, and the
 * project's `canGoOnline`. The project's check is left out when a mission
 * ends (`withProject: false`): it judges the request, not the driver.
 */
export function availabilityProblems(driver_1) {
    return __awaiter(this, arguments, void 0, function* (driver, options = {}) {
        var _a, _b, _c, _d, _e, _f;
        const { DriverVehicle, DriverDocument } = dispatchModels();
        const transaction = (_a = options.transaction) !== null && _a !== void 0 ? _a : undefined;
        const now = (_b = options.now) !== null && _b !== void 0 ? _b : new Date();
        const problems = [];
        if (driver.approval === DriverApproval.SUSPENDED) {
            problems.push(problem('suspended', driver.approval_note ? { note: driver.approval_note } : undefined));
        }
        else if (driver.approval !== DriverApproval.APPROVED) {
            problems.push(problem('not_approved'));
        }
        const vehicle = driver.active_vehicle_id ? yield DriverVehicle.findByPk(driver.active_vehicle_id, { transaction }) : null;
        if (!vehicle || vehicle.driver_id !== driver.id || !vehicle.active) {
            problems.push(problem('no_vehicle'));
        }
        else if (vehicle.approval !== VehicleApproval.APPROVED) {
            problems.push(problem('vehicle_not_approved'));
        }
        else if (((_c = state.config.vehicleTypes) !== null && _c !== void 0 ? _c : []).length && !vehicle.vehicle_type) {
            problems.push(problem('vehicle_type_missing'));
        }
        const required = (_d = state.config.documents) !== null && _d !== void 0 ? _d : [];
        if (required.length) {
            const documents = yield DriverDocument.findAll({
                where: { driver_id: driver.id, type: required.map((d) => d.key) },
                order: [['created_at', 'DESC']],
                transaction,
            });
            for (const wanted of required) {
                const data = { key: wanted.key, label: wanted.label };
                // A vehicle's document counts for the active vehicle only.
                const mine = documents.filter((d) => d.type === wanted.key && (!wanted.perVehicle || (vehicle && d.vehicle_id === vehicle.id)));
                const approved = mine.filter((d) => d.approval === DocumentApproval.APPROVED);
                const valid = approved.filter((d) => !wanted.expires || (d.expires_at && new Date(d.expires_at).getTime() > now.getTime()));
                if (valid.length) {
                    continue;
                }
                if (approved.length) {
                    problems.push(problem('document_expired', data));
                }
                else if (mine.some((d) => d.approval === DocumentApproval.PENDING)) {
                    problems.push(problem('document_pending', data));
                }
                else {
                    problems.push(problem('document_missing', data));
                }
            }
        }
        const limit = yield debtLimit();
        if (limit !== null) {
            const current = yield ledger.balance(driver.id, { transaction: options.transaction });
            if (overDebtLimit(current, limit)) {
                problems.push(problem('debt_limit', { balance: current, limit }));
            }
        }
        const canGoOnline = state.config.canGoOnline;
        if (canGoOnline && options.withProject !== false) {
            const objection = yield canGoOnline(driver, { appVersion: (_f = (_e = options.appVersion) !== null && _e !== void 0 ? _e : driver.app_version) !== null && _f !== void 0 ? _f : null });
            if (objection) {
                problems.push({ code: 'project', message: objection });
            }
        }
        return problems;
    });
}
/** The driver row of an account, or null. */
export function driverOfUser(userId_1) {
    return __awaiter(this, arguments, void 0, function* (userId, options = {}) {
        var _a;
        const { Driver } = dispatchModels();
        return Driver.findOne({ where: { user_id: userId }, transaction: (_a = options.transaction) !== null && _a !== void 0 ? _a : undefined });
    });
}
/** Locks the driver row: always after the mission's, never before (the lock order of the leaf). */
export function lockDriver(driverId, transaction) {
    return __awaiter(this, void 0, void 0, function* () {
        const { Driver } = dispatchModels();
        const driver = yield Driver.findByPk(driverId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!driver) {
            throw new DispatchError('driver_not_found', 404, { driver_id: driverId });
        }
        return driver;
    });
}
/** Closes the driver's pending offers (offline, on a mission) and tells them after the commit. */
export function closePendingOffers(driver, transaction) {
    return __awaiter(this, void 0, void 0, function* () {
        const { MissionOffer } = dispatchModels();
        const offers = yield MissionOffer.findAll({ where: { driver_id: driver.id, status: OfferStatus.PENDING }, transaction, lock: transaction.LOCK.UPDATE });
        for (const offer of offers) {
            yield offer.update({ status: OfferStatus.CLOSED, responded_at: new Date() }, { transaction });
            afterCommit(transaction, () => emitToUser(driver.user_id, 'dispatch:offer_closed', { offer_id: offer.id, mission_id: offer.mission_id, status: OfferStatus.CLOSED }));
        }
    });
}
/**
 * The driver goes `available` or `offline`. Available is refused with every
 * reason at once (422 cannot_go_online); neither is possible during a mission
 * (409 on_mission): the mission's end decides.
 */
export function setDriverStatus(driverId_1, status_1) {
    return __awaiter(this, arguments, void 0, function* (driverId, status, options = {}) {
        if (status !== DriverStatus.AVAILABLE && status !== DriverStatus.OFFLINE) {
            throw new DispatchError('invalid_status', 422, { status });
        }
        return withTransaction(options.transaction, (transaction) => __awaiter(this, void 0, void 0, function* () {
            const driver = yield lockDriver(driverId, transaction);
            if (driver.status === DriverStatus.ON_MISSION) {
                throw new DispatchError('on_mission', 409);
            }
            if (status === DriverStatus.AVAILABLE) {
                const problems = yield availabilityProblems(driver, { transaction, appVersion: options.appVersion });
                if (problems.length) {
                    throw new DispatchError('cannot_go_online', 422, { reasons: problems });
                }
            }
            else {
                yield closePendingOffers(driver, transaction);
            }
            const changed = driver.status !== status;
            yield driver.update(Object.assign(Object.assign({ status }, (options.appVersion !== undefined ? { app_version: options.appVersion } : {})), (changed ? { status_changed_at: new Date() } : {})), { transaction });
            // Told when someone else did it: the task, the staff.
            if (changed && options.actor && options.actor.kind !== 'driver') {
                afterCommit(transaction, () => emitToUser(driver.user_id, 'dispatch:driver', driverPayload(driver)));
            }
            return driver;
        }));
    });
}
/**
 * A mission ended for this driver (completed, cancelled, withdrawn): back to
 * available, or offline when something now stops them (a document expired,
 * suspended, over the debt limit). Inside the mission's transaction.
 */
export function releaseDriver(driver, transaction) {
    return __awaiter(this, void 0, void 0, function* () {
        const problems = yield availabilityProblems(driver, { transaction, withProject: false });
        const status = problems.length ? DriverStatus.OFFLINE : DriverStatus.AVAILABLE;
        yield driver.update({ status, status_changed_at: new Date() }, { transaction });
        afterCommit(transaction, () => emitToUser(driver.user_id, 'dispatch:driver', driverPayload(driver)));
        const debt = problems.find((p) => p.code === 'debt_limit');
        if (debt) {
            afterCommit(transaction, () => notify({ kind: 'debt_limit_reached', to: 'driver', user_id: driver.user_id, driver: plain(driver), data: debt.data }));
        }
        return { status, problems };
    });
}
const finiteOrNull = (value) => (value === null || value === undefined || value === '' ? null : Number.isFinite(Number(value)) ? Number(value) : null);
/** The last time the client of each mission was sent its driver's position: at most every 2 s. */
const lastSent = new Map();
const SEND_EVERY_MS = 2000;
/**
 * One position, or a batch the app kept while in the background. The latest
 * becomes the driver's position (an older one never overwrites a newer one);
 * during a mission every point goes to its trace, and the customer receives
 * the latest. An offline driver's positions are dropped: they are not followed.
 */
export function recordLocation(driverId_1, input_1) {
    return __awaiter(this, arguments, void 0, function* (driverId, input, options = {}) {
        var _a, _b;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const points = (Array.isArray(input) ? input : [input])
            .map((raw) => {
            const point = toPoint(raw);
            const at = (raw === null || raw === void 0 ? void 0 : raw.recorded_at) ? new Date(raw.recorded_at) : now;
            if (!point || Number.isNaN(at.getTime())) {
                return null;
            }
            // A phone's clock ahead of ours doesn't make a point newer than now.
            const recordedAt = at.getTime() > now.getTime() ? now : at;
            return { point, recorded_at: recordedAt, heading: finiteOrNull(raw.heading), speed: finiteOrNull(raw.speed), accuracy: finiteOrNull(raw.accuracy) };
        })
            .filter((p) => p !== null)
            .sort((a, b) => a.recorded_at.getTime() - b.recorded_at.getTime());
        if (!points.length) {
            throw new DispatchError('invalid_point', 422, { field: 'location' });
        }
        const { Driver, DriverLocation, Mission, MissionRoutePoint } = dispatchModels();
        const latest = points[points.length - 1];
        const sent = yield withTransaction(null, (transaction) => __awaiter(this, void 0, void 0, function* () {
            const driver = yield Driver.findByPk(driverId, { transaction });
            if (!driver) {
                throw new DispatchError('driver_not_found', 404, { driver_id: driverId });
            }
            if (driver.status === DriverStatus.OFFLINE) {
                return null;
            }
            const values = { position: latest.point, heading: latest.heading, speed: latest.speed, accuracy: latest.accuracy, recorded_at: latest.recorded_at };
            const current = yield DriverLocation.findByPk(driverId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!current) {
                yield DriverLocation.create(Object.assign({ driver_id: driverId }, values), { transaction });
            }
            else if (new Date(current.recorded_at).getTime() < latest.recorded_at.getTime()) {
                yield current.update(values, { transaction });
            }
            if (driver.status !== DriverStatus.ON_MISSION) {
                return { driver, mission: null };
            }
            const mission = yield Mission.findOne({ where: { driver_id: driverId, status: ACTIVE_STATUSES }, transaction });
            if (!mission) {
                return { driver, mission: null };
            }
            const since = mission.accepted_at ? new Date(mission.accepted_at).getTime() : 0;
            const trace = points.filter((p) => p.recorded_at.getTime() >= since);
            if (trace.length) {
                yield MissionRoutePoint.bulkCreate(trace.map((p) => ({ mission_id: mission.id, position: p.point, recorded_at: p.recorded_at })), { transaction });
            }
            return { driver, mission };
        }));
        if (sent === null || sent === void 0 ? void 0 : sent.mission) {
            const last = (_b = lastSent.get(sent.mission.id)) !== null && _b !== void 0 ? _b : 0;
            if (now.getTime() - last >= SEND_EVERY_MS) {
                lastSent.set(sent.mission.id, now.getTime());
                emitToUser(sent.mission.user_id, 'dispatch:driver_location', Object.assign(Object.assign({ mission_id: sent.mission.id }, latLng(latest.point)), { heading: latest.heading, recorded_at: latest.recorded_at }));
            }
        }
        return { recorded: sent ? points.length : 0 };
    });
}
/** How far the driver's last position is from `point`, and whether it is fresh. Null without a position. */
export function distanceFrom(driverId_1, point_1) {
    return __awaiter(this, arguments, void 0, function* (driverId, point, options = {}) {
        var _a, _b;
        const { DriverLocation } = dispatchModels();
        const rows = yield sequelize().query(`SELECT ST_Distance(position, ${geographySql(point)}) AS meters, recorded_at FROM ${tableOf(DriverLocation)} WHERE driver_id = :driverId`, { replacements: { driverId }, type: QueryTypes.SELECT, transaction: (_a = options.transaction) !== null && _a !== void 0 ? _a : undefined });
        if (!rows.length) {
            return null;
        }
        const recordedAt = new Date(rows[0].recorded_at);
        const now = (_b = options.now) !== null && _b !== void 0 ? _b : new Date();
        return { meters: Number(rows[0].meters), recorded_at: recordedAt, fresh: now.getTime() - recordedAt.getTime() <= settings().freshSeconds * 1000 };
    });
}
/** The driver as their own app and the socket see them. */
export function driverPayload(driver) {
    var _a, _b;
    const row = plain(driver);
    return {
        id: row.id,
        user_id: row.user_id,
        status: row.status,
        approval: row.approval,
        approval_note: (_a = row.approval_note) !== null && _a !== void 0 ? _a : null,
        active_vehicle_id: (_b = row.active_vehicle_id) !== null && _b !== void 0 ? _b : null,
    };
}
