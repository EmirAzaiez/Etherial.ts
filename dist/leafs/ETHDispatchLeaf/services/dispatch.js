var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import { Op, QueryTypes } from 'sequelize';
import { runExclusive } from '../../../components/database/lock.js';
import { DocumentApproval } from '../models/DriverDocument.js';
import { DispatchError, violatedConstraint } from './errors.js';
import { afterCommit, emitToUser, notify, plain, withTransaction } from './events.js';
import { geographySql, latLng, toPoint } from './geo.js';
import { setDriverStatus } from './drivers.js';
import { actors, DriverApproval, DriverStatus, MissionStatus, OfferStatus } from './machine.js';
import { missionPayload, transition } from './missions.js';
import { dispatchModels, sequelize, settings, state, tableOf } from './options.js';
// ──────────────────────────────────────────────────────────────────────────
// The search for a driver, and the task that runs it every second on one
// server. Everything it knows is in the database: after a restart it goes on
// where it was.
//
// Lock order, as in missions.ts: the mission, then the driver, then the offers.
// ──────────────────────────────────────────────────────────────────────────
const ONE_PENDING_INDEX = 'mission_offers_one_pending_per_driver';
const ONCE_INDEX = 'mission_offers_once_per_search';
const SECOND = 1000;
const MINUTE = 60 * SECOND;
/**
 * The drivers who may be offered `mission`, the best first: available and
 * approved, with no offer in progress, a fresh position within
 * `radiusMeters` of the pickup, the mission's vehicle type, not yet offered
 * it in this search. The `candidates` nearest as the crow flies, then the
 * project's `canReceive` and `rank`.
 */
export function findCandidates(mission_1) {
    return __awaiter(this, arguments, void 0, function* (mission, options = {}) {
        var _a, _b, _c, _d, _e, _f;
        const pickup = toPoint(mission === null || mission === void 0 ? void 0 : mission.pickup);
        if (!pickup) {
            return [];
        }
        const config = settings();
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const { Driver, DriverVehicle, DriverLocation, MissionOffer } = dispatchModels();
        const vehicleType = ((_b = state.config.vehicleTypes) !== null && _b !== void 0 ? _b : []).length ? ((_c = mission.vehicle_type) !== null && _c !== void 0 ? _c : null) : null;
        const rows = yield sequelize().query(`SELECT d.id, ST_Distance(l.position, ${geographySql(pickup)}) AS meters
         FROM ${tableOf(Driver)} d
         JOIN ${tableOf(DriverLocation)} l ON l.driver_id = d.id
         ${vehicleType ? `JOIN ${tableOf(DriverVehicle)} v ON v.id = d.active_vehicle_id AND v.driver_id = d.id AND v.vehicle_type = :vehicleType` : ''}
         WHERE d.status = :available
           AND d.approval = :approved
           AND l.recorded_at >= :freshSince
           AND ST_DWithin(l.position, ${geographySql(pickup)}, :radius)
           AND NOT EXISTS (SELECT 1 FROM ${tableOf(MissionOffer)} o WHERE o.mission_id = :missionId AND o.driver_id = d.id AND o.search_started_at = :search)
           AND NOT EXISTS (SELECT 1 FROM ${tableOf(MissionOffer)} o WHERE o.driver_id = d.id AND o.status = :pending)
         ORDER BY meters ASC, d.id ASC
         LIMIT :limit`, {
            replacements: {
                available: DriverStatus.AVAILABLE,
                approved: DriverApproval.APPROVED,
                pending: OfferStatus.PENDING,
                freshSince: new Date(now.getTime() - config.freshSeconds * SECOND),
                radius: config.radiusMeters,
                missionId: mission.id,
                // Only this search's offers: after « Réessayer » the drivers who let the last one pass are asked again,
                // or with few drivers around a retry could never reach anyone.
                search: searchOf(mission),
                vehicleType,
                limit: config.candidates,
            },
            type: QueryTypes.SELECT,
            transaction: (_d = options.transaction) !== null && _d !== void 0 ? _d : undefined,
        });
        if (!rows.length) {
            return [];
        }
        const drivers = yield Driver.findAll({ where: { id: rows.map((r) => r.id) }, transaction: (_e = options.transaction) !== null && _e !== void 0 ? _e : undefined });
        const byId = new Map(drivers.map((d) => [d.id, d]));
        let candidates = rows.filter((r) => byId.has(r.id)).map((r) => ({ driver: byId.get(r.id), distance_meters: Math.round(Number(r.meters)) }));
        const canReceive = state.config.canReceive;
        if (canReceive) {
            const kept = [];
            for (const candidate of candidates) {
                if (yield canReceive(candidate.driver, mission)) {
                    kept.push(candidate);
                }
            }
            candidates = kept;
        }
        if (state.config.rank && candidates.length > 1) {
            candidates = (_f = (yield state.config.rank(candidates, mission))) !== null && _f !== void 0 ? _f : candidates;
        }
        return candidates;
    });
}
/** An offer as the driver's app receives it: the mission, and until when to answer. */
export function offerPayload(offer, mission) {
    var _a;
    const row = plain(offer);
    return {
        id: row.id,
        mission_id: row.mission_id,
        status: row.status,
        expires_at: row.expires_at,
        distance_meters: (_a = row.distance_meters) !== null && _a !== void 0 ? _a : null,
        mission: missionPayload(mission, 'offer'),
    };
}
/**
 * Offers a searching mission to the next drivers, up to `parallel` offers in
 * progress. Locks the mission, then each driver before writing their offer:
 * a driver who just went offline or took another mission is skipped. Returns
 * the offers written.
 */
export function sendOffers(mission_1) {
    return __awaiter(this, arguments, void 0, function* (mission, options = {}) {
        var _a;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const config = settings();
        const { Mission, Driver, MissionOffer } = dispatchModels();
        return withTransaction(null, (transaction) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const locked = yield Mission.findByPk((_a = mission.id) !== null && _a !== void 0 ? _a : mission, { transaction, lock: transaction.LOCK.UPDATE });
            if (!locked || locked.status !== MissionStatus.SEARCHING) {
                return [];
            }
            const pending = yield MissionOffer.count({ where: { mission_id: locked.id, status: OfferStatus.PENDING, expires_at: { [Op.gt]: now } }, transaction });
            let wanted = config.parallel - pending;
            if (wanted <= 0) {
                return [];
            }
            const sent = [];
            for (const candidate of yield findCandidates(locked, { transaction, now })) {
                if (wanted <= 0) {
                    break;
                }
                const driver = yield Driver.findByPk(candidate.driver.id, { transaction, lock: transaction.LOCK.UPDATE });
                if (!driver || driver.status !== DriverStatus.AVAILABLE || driver.approval !== DriverApproval.APPROVED) {
                    continue;
                }
                // A savepoint: a unique index refusing this driver must not undo the others.
                let offer = null;
                try {
                    offer = yield sequelize().transaction({ transaction }, (savepoint) => MissionOffer.create({
                        mission_id: locked.id,
                        driver_id: driver.id,
                        status: OfferStatus.PENDING,
                        expires_at: new Date(now.getTime() + config.offerSeconds * SECOND),
                        search_started_at: searchOf(locked),
                        distance_meters: candidate.distance_meters,
                    }, { transaction: savepoint }));
                }
                catch (err) {
                    const index = violatedConstraint(err);
                    if (index === ONE_PENDING_INDEX || index === ONCE_INDEX) {
                        continue;
                    }
                    throw err;
                }
                sent.push(offer);
                wanted -= 1;
                afterCommit(transaction, () => {
                    emitToUser(driver.user_id, 'dispatch:offer', offerPayload(offer, locked));
                    notify({ kind: 'offer', to: 'driver', user_id: driver.user_id, mission: plain(locked), driver: plain(driver), offer: plain(offer) });
                });
            }
            return sent;
        }));
    });
}
/**
 * Pending offers past their time become `expired`, and their driver is told.
 * One offer per statement: an acceptance holds its offers' locks, never
 * waits on ours.
 */
export function expireOffers() {
    return __awaiter(this, arguments, void 0, function* (options = {}) {
        var _a;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const { MissionOffer, Driver } = dispatchModels();
        const due = yield MissionOffer.findAll({
            attributes: ['id'],
            where: { status: OfferStatus.PENDING, expires_at: { [Op.lte]: now } },
            order: [['expires_at', 'ASC']],
            limit: 500,
        });
        let expired = 0;
        for (const { id } of due) {
            const [count, rows] = yield MissionOffer.update({ status: OfferStatus.EXPIRED, responded_at: now }, { where: { id, status: OfferStatus.PENDING, expires_at: { [Op.lte]: now } }, returning: true });
            if (!count) {
                continue;
            }
            expired += 1;
            const offer = rows[0];
            const driver = yield Driver.findByPk(offer.driver_id, { attributes: ['id', 'user_id'] });
            emitToUser(driver === null || driver === void 0 ? void 0 : driver.user_id, 'dispatch:offer_closed', { offer_id: offer.id, mission_id: offer.mission_id, status: OfferStatus.EXPIRED });
        }
        return expired;
    });
}
/**
 * Every searching mission: past `timeoutSeconds` with no offer in progress,
 * `no_driver`; otherwise the next offers. A driver who goes available during
 * the search is offered it: the search lasts its whole time.
 */
export function advanceSearches() {
    return __awaiter(this, arguments, void 0, function* (options = {}) {
        var _a, _b;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const config = settings();
        const { Mission, MissionOffer } = dispatchModels();
        const missions = yield Mission.findAll({ where: { status: MissionStatus.SEARCHING }, order: [['search_started_at', 'ASC']], limit: 500 });
        const result = { offered: 0, noDriver: 0 };
        for (const mission of missions) {
            try {
                const startedAt = new Date((_b = mission.search_started_at) !== null && _b !== void 0 ? _b : mission.created_at).getTime();
                const over = now.getTime() >= startedAt + config.timeoutSeconds * SECOND;
                if (over) {
                    // A driver reading an offer is not cut short: the search ends with it.
                    const live = yield MissionOffer.count({ where: { mission_id: mission.id, status: OfferStatus.PENDING, expires_at: { [Op.gt]: now } } });
                    if (!live) {
                        yield transition(mission, MissionStatus.NO_DRIVER, { actor: actors.system(), now });
                        result.noDriver += 1;
                    }
                    continue;
                }
                result.offered += (yield sendOffers(mission, { now })).length;
            }
            catch (err) {
                if (!stale(err)) {
                    logOnce(`search of mission ${mission.id}`, err);
                }
            }
        }
        return result;
    });
}
/**
 * Scheduled missions with no driver, `searchBeforeMinutes` before their
 * time: the search starts. The staff hears of them through the back-office.
 */
export function startScheduled() {
    return __awaiter(this, arguments, void 0, function* (options = {}) {
        var _a;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const config = settings();
        const { Mission } = dispatchModels();
        const due = yield Mission.findAll({
            where: {
                status: MissionStatus.SCHEDULED,
                driver_id: null,
                scheduled_at: { [Op.lte]: new Date(now.getTime() + config.searchBeforeMinutes * MINUTE) },
            },
            order: [['scheduled_at', 'ASC']],
            limit: 200,
        });
        let started = 0;
        for (const mission of due) {
            try {
                yield transition(mission, MissionStatus.SEARCHING, { actor: actors.system(), now });
                started += 1;
                for (const listener of scheduledListeners) {
                    Promise.resolve()
                        .then(() => listener(mission))
                        .catch((err) => logOnce('scheduled listener', err));
                }
            }
            catch (err) {
                if (!stale(err)) {
                    logOnce(`start of scheduled mission ${mission.id}`, err);
                }
            }
        }
        return started;
    });
}
/** Called when the task starts the search of a scheduled mission no driver took: the back-office tells the staff. */
const scheduledListeners = [];
export function onScheduledSearch(listener) {
    scheduledListeners.push(listener);
}
/**
 * Available drivers silent for `offlineAfterMinutes` (no position, since they
 * went available or since the last one) go offline. They are told by socket.
 */
export function offlineSilentDrivers() {
    return __awaiter(this, arguments, void 0, function* (options = {}) {
        var _a;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const config = settings();
        const { Driver, DriverLocation } = dispatchModels();
        const rows = yield sequelize().query(`SELECT d.id FROM ${tableOf(Driver)} d
         LEFT JOIN ${tableOf(DriverLocation)} l ON l.driver_id = d.id
         WHERE d.status = :available
           AND COALESCE(GREATEST(l.recorded_at, d.status_changed_at), d.created_at) < :cutoff
         LIMIT 500`, {
            replacements: { available: DriverStatus.AVAILABLE, cutoff: new Date(now.getTime() - config.offlineAfterMinutes * MINUTE) },
            type: QueryTypes.SELECT,
        });
        let changed = 0;
        for (const { id } of rows) {
            try {
                yield setDriverStatus(id, DriverStatus.OFFLINE, { actor: actors.system() });
                changed += 1;
            }
            catch (err) {
                if (!stale(err)) {
                    logOnce(`offline of driver ${id}`, err);
                }
            }
        }
        return changed;
    });
}
/** A document that expires is announced this long before. */
export const EXPIRING_DAYS = 15;
/**
 * Approved documents expiring within `EXPIRING_DAYS`: the driver is told
 * once (`document_expiring`), unless a newer approved one already replaces it.
 */
export function warnExpiringDocuments() {
    return __awaiter(this, arguments, void 0, function* (options = {}) {
        var _a, _b, _c, _d, _e, _f;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const wanted = ((_b = state.config.documents) !== null && _b !== void 0 ? _b : []).filter((d) => d.expires);
        if (!wanted.length) {
            return 0;
        }
        const { Driver, DriverDocument } = dispatchModels();
        const documents = yield DriverDocument.findAll({
            where: {
                type: wanted.map((d) => d.key),
                approval: DocumentApproval.APPROVED,
                expiry_notified_at: null,
                expires_at: { [Op.gt]: now, [Op.lte]: new Date(now.getTime() + EXPIRING_DAYS * 24 * 60 * MINUTE) },
            },
            order: [['expires_at', 'ASC']],
            limit: 200,
        });
        let warned = 0;
        for (const document of documents) {
            // Marked first: two servers, or a crash after the notice, never tell twice.
            const [marked] = yield DriverDocument.update({ expiry_notified_at: now }, { where: { id: document.id, expiry_notified_at: null } });
            if (!marked) {
                continue;
            }
            const newer = yield DriverDocument.findOne({
                where: {
                    driver_id: document.driver_id,
                    type: document.type,
                    vehicle_id: (_c = document.vehicle_id) !== null && _c !== void 0 ? _c : null,
                    approval: DocumentApproval.APPROVED,
                    expires_at: { [Op.gt]: document.expires_at },
                },
            });
            const driver = newer ? null : yield Driver.findByPk(document.driver_id);
            if (!driver) {
                continue;
            }
            const label = (_e = (_d = wanted.find((d) => d.key === document.type)) === null || _d === void 0 ? void 0 : _d.label) !== null && _e !== void 0 ? _e : document.type;
            notify({
                kind: 'document_expiring',
                to: 'driver',
                user_id: driver.user_id,
                driver: plain(driver),
                data: { document_id: document.id, type: document.type, label, vehicle_id: (_f = document.vehicle_id) !== null && _f !== void 0 ? _f : null, expires_at: document.expires_at },
            });
            warned += 1;
        }
        return warned;
    });
}
/**
 * One turn of the task: expire the offers, start the scheduled missions due,
 * move the searches on; every 30 s put the silent drivers offline, every hour
 * warn of the documents expiring. The tests call it with their own clock.
 */
export function tick() {
    return __awaiter(this, arguments, void 0, function* (options = {}) {
        var _a, _b, _c;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const result = { expired: 0, offered: 0, noDriver: 0, started: 0, offline: 0, documents: 0 };
        result.expired = yield expireOffers({ now });
        result.started = yield startScheduled({ now });
        const searches = yield advanceSearches({ now });
        result.offered = searches.offered;
        result.noDriver = searches.noDriver;
        if ((_b = options.silent) !== null && _b !== void 0 ? _b : true) {
            result.offline = yield offlineSilentDrivers({ now });
        }
        if ((_c = options.documents) !== null && _c !== void 0 ? _c : true) {
            result.documents = yield warnExpiringDocuments({ now });
        }
        return result;
    });
}
/** The task: every second on the server holding the lease, never two turns at once in a process. */
const TICK_MS = 1000;
const SILENT_EVERY_MS = 30 * SECOND;
const DOCUMENTS_EVERY_MS = 60 * MINUTE;
let timer = null;
let running = false;
let lastSilent = 0;
let lastDocuments = 0;
export function startTask() {
    var _a;
    if (timer) {
        return;
    }
    timer = setInterval(() => {
        if (running) {
            return;
        }
        running = true;
        runExclusive('eth_dispatch.tick', { ttlMs: TICK_MS - 100, release: false }, () => __awaiter(this, void 0, void 0, function* () {
            const silent = Date.now() - lastSilent >= SILENT_EVERY_MS;
            if (silent) {
                lastSilent = Date.now();
            }
            const documents = Date.now() - lastDocuments >= DOCUMENTS_EVERY_MS;
            if (documents) {
                lastDocuments = Date.now();
            }
            return tick({ silent, documents });
        }))
            .catch((err) => logOnce('tick', err))
            .finally(() => {
            running = false;
        });
    }, TICK_MS);
    (_a = timer.unref) === null || _a === void 0 ? void 0 : _a.call(timer);
}
export function stopTask() {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
}
/**
 * The available drivers around a point, for the customer's map: positions
 * rounded to about 100 m and no driver id, so a driver can't be followed.
 */
export function nearbyDrivers(point_1) {
    return __awaiter(this, arguments, void 0, function* (point, options = {}) {
        var _a, _b, _c, _d;
        const center = toPoint(point);
        if (!center) {
            throw new DispatchError('invalid_point', 422, { field: 'point' });
        }
        const config = settings();
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const { Driver, DriverVehicle, DriverLocation } = dispatchModels();
        const rows = yield sequelize().query(`SELECT ST_AsGeoJSON(l.position)::json AS position, l.heading, v.vehicle_type
         FROM ${tableOf(Driver)} d
         JOIN ${tableOf(DriverLocation)} l ON l.driver_id = d.id
         LEFT JOIN ${tableOf(DriverVehicle)} v ON v.id = d.active_vehicle_id AND v.driver_id = d.id
         WHERE d.status = :available
           AND d.approval = :approved
           AND l.recorded_at >= :freshSince
           AND ST_DWithin(l.position, ${geographySql(center)}, :radius)
           ${options.vehicleType ? 'AND v.vehicle_type = :vehicleType' : ''}
         ORDER BY ST_Distance(l.position, ${geographySql(center)}) ASC
         LIMIT :limit`, {
            replacements: {
                available: DriverStatus.AVAILABLE,
                approved: DriverApproval.APPROVED,
                freshSince: new Date(now.getTime() - config.freshSeconds * SECOND),
                radius: Math.min((_b = options.radiusMeters) !== null && _b !== void 0 ? _b : config.radiusMeters, 20000),
                vehicleType: (_c = options.vehicleType) !== null && _c !== void 0 ? _c : null,
                limit: Math.min(Math.max((_d = options.limit) !== null && _d !== void 0 ? _d : 20, 1), 50),
            },
            type: QueryTypes.SELECT,
        });
        return rows.map((row) => {
            var _a;
            return (Object.assign(Object.assign({}, latLng(row.position, 3)), { heading: row.heading === null || row.heading === undefined ? null : Math.round(Number(row.heading) / 15) * 15, vehicle_type: (_a = row.vehicle_type) !== null && _a !== void 0 ? _a : null }));
        });
    });
}
/** A move someone else made first (accepted, cancelled meanwhile): nothing to log. */
/** Which search of the mission runs: its start (a mission searching always has one; its creation for an old row). */
function searchOf(mission) {
    var _a;
    return new Date((_a = mission.search_started_at) !== null && _a !== void 0 ? _a : mission.created_at);
}
function stale(err) {
    return err instanceof DispatchError && err.status === 409;
}
/** The same failure every second is logged once a minute. */
const logged = new Map();
function logOnce(what, err) {
    var _a;
    const message = `${what}: ${(err === null || err === void 0 ? void 0 : err.message) || err}`;
    const last = (_a = logged.get(message)) !== null && _a !== void 0 ? _a : 0;
    if (Date.now() - last < MINUTE) {
        return;
    }
    logged.set(message, Date.now());
    console.error(`[ETHDispatchLeaf] Dispatch task, ${message}`);
}
