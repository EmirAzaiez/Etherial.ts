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
import { DocumentApproval } from '../models/DriverDocument.js';
import { LedgerEntryType } from '../models/DriverLedgerEntry.js';
import { VehicleApproval } from '../models/DriverVehicle.js';
import { DispatchError, violatedConstraint } from './errors.js';
import { afterCommit, plain, withTransaction } from './events.js';
import { latLng } from './geo.js';
import { ledger } from './ledger.js';
import { availabilityProblems, driverOfUser, driverPayload, lockDriver, recordLocation } from './drivers.js';
import { offerPayload } from './dispatch.js';
import { assignDriver, missionPayload, transition } from './missions.js';
import { ACTIVE_STATUSES, actors, DriverApproval, DriverStatus, MissionStatus, OfferStatus } from './machine.js';
import { adminText, debtLimit, dispatchModels, sequelize, settings, state, tableOf } from './options.js';
import { tellStaff } from './staff.js';
// ──────────────────────────────────────────────────────────────────────────
// What the driver app's routes do, apart from the HTTP: its account, its
// vehicles and documents, its missions' steps. The back-office's Live Map too.
// ──────────────────────────────────────────────────────────────────────────
/** Vehicles a driver may keep in use at once: enough for a family car and a moto, not a fleet. */
export const MAX_VEHICLES = 10;
/** The account's driver row, or a 403: the account never signed up to drive. */
export function requireDriver(userId) {
    return __awaiter(this, void 0, void 0, function* () {
        const driver = yield driverOfUser(userId);
        if (!driver) {
            throw new DispatchError('not_a_driver', 403);
        }
        return driver;
    });
}
/**
 * Signs the account up to drive: a `pending` driver, offline, for the staff
 * to approve. Twice is harmless: the existing row comes back.
 */
export function becomeDriver(userId) {
    return __awaiter(this, void 0, void 0, function* () {
        const existing = yield driverOfUser(userId);
        if (existing) {
            return { driver: existing, created: false };
        }
        const { Driver } = dispatchModels();
        try {
            const driver = yield Driver.create({ user_id: userId, status: DriverStatus.OFFLINE, approval: DriverApproval.PENDING });
            tellStaff({
                collection: 'drivers',
                recordId: driver.id,
                type: 'dispatch_driver_signed_up',
                title: adminText('A new driver signed up'),
                body: adminText('Check their vehicle and documents, then approve them.'),
            });
            return { driver, created: true };
        }
        catch (err) {
            // Two sign-ups at once: the unique index on user_id kept one.
            if (violatedConstraint(err)) {
                const again = yield driverOfUser(userId);
                if (again) {
                    return { driver: again, created: false };
                }
            }
            throw err;
        }
    });
}
export function vehiclePayload(vehicle, driver) {
    var _a, _b, _c, _d, _e, _f, _g;
    const row = plain(vehicle);
    return Object.assign({ id: row.id, vehicle_type: (_a = row.vehicle_type) !== null && _a !== void 0 ? _a : null, make: (_b = row.make) !== null && _b !== void 0 ? _b : null, model: (_c = row.model) !== null && _c !== void 0 ? _c : null, color: (_d = row.color) !== null && _d !== void 0 ? _d : null, plate: (_e = row.plate) !== null && _e !== void 0 ? _e : null, year: (_f = row.year) !== null && _f !== void 0 ? _f : null, approval: row.approval, rejection_reason: (_g = row.rejection_reason) !== null && _g !== void 0 ? _g : null, active: row.active }, (driver ? { current: driver.active_vehicle_id === row.id } : {}));
}
export function documentPayload(document) {
    var _a, _b, _c, _d;
    const row = plain(document);
    return {
        id: row.id,
        type: row.type,
        vehicle_id: (_a = row.vehicle_id) !== null && _a !== void 0 ? _a : null,
        media_id: (_b = row.media_id) !== null && _b !== void 0 ? _b : null,
        expires_at: (_c = row.expires_at) !== null && _c !== void 0 ? _c : null,
        approval: row.approval,
        rejection_reason: (_d = row.rejection_reason) !== null && _d !== void 0 ? _d : null,
        created_at: row.created_at,
    };
}
/**
 * Everything the driver app shows at launch or after a reconnection, when a
 * socket event may have been missed: the driver, why they may not go online,
 * their vehicles and documents, the mission in progress, the scheduled ones
 * assigned to them, the offer waiting for an answer, the balance, and the
 * settings the app needs (an offer's life, the wait before a no-show…).
 */
export function driverSnapshot(driver_1) {
    return __awaiter(this, arguments, void 0, function* (driver, options = {}) {
        var _a, _b, _c;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const config = settings();
        const { DriverVehicle, DriverDocument, Mission, MissionOffer } = dispatchModels();
        const [vehicles, documents, mission, scheduled, offer, balance, problems, limit] = yield Promise.all([
            DriverVehicle.findAll({ where: { driver_id: driver.id, active: true }, order: [['created_at', 'DESC']] }),
            DriverDocument.findAll({ where: { driver_id: driver.id }, order: [['created_at', 'DESC']], limit: 100 }),
            Mission.findOne({ where: { driver_id: driver.id, status: ACTIVE_STATUSES } }),
            Mission.findAll({ where: { driver_id: driver.id, status: MissionStatus.SCHEDULED }, order: [['scheduled_at', 'ASC']], limit: 20 }),
            MissionOffer.findOne({ where: { driver_id: driver.id, status: OfferStatus.PENDING, expires_at: { [Op.gt]: now } } }),
            ledger.balance(driver.id),
            availabilityProblems(driver, { now }),
            debtLimit(),
        ]);
        const offered = offer ? yield Mission.findByPk(offer.mission_id) : null;
        // Each document the config asks for, with the latest sent: for the active vehicle when it is the vehicle's.
        const required = ((_b = state.config.documents) !== null && _b !== void 0 ? _b : []).map((wanted) => {
            const latest = documents.find((d) => d.type === wanted.key && (!wanted.perVehicle || (driver.active_vehicle_id && d.vehicle_id === driver.active_vehicle_id)));
            return {
                key: wanted.key,
                label: wanted.label,
                expires: !!wanted.expires,
                per_vehicle: !!wanted.perVehicle,
                latest: latest ? documentPayload(latest) : null,
            };
        });
        return {
            driver: driverPayload(driver),
            can_go_online: problems.length === 0,
            problems,
            vehicles: vehicles.map((v) => vehiclePayload(v, driver)),
            documents: { required, sent: documents.map(documentPayload) },
            mission: mission ? missionPayload(mission) : null,
            scheduled: scheduled.map((row) => missionPayload(row)),
            offer: offer && offered ? offerPayload(offer, offered) : null,
            balance,
            currency: config.currency,
            settings: {
                offer_seconds: config.offerSeconds,
                wait_minutes: config.waitMinutes,
                pickup_meters: config.pickupMeters,
                dropoff_meters: config.dropoffMeters,
                dropoff: config.dropoff,
                fresh_seconds: config.freshSeconds,
                start_before_minutes: config.startBeforeMinutes,
                debt_limit: limit,
                vehicle_types: (_c = state.config.vehicleTypes) !== null && _c !== void 0 ? _c : [],
            },
        };
    });
}
const clean = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
/**
 * The driver offers a vehicle, `pending` for the staff. The first one becomes
 * the active one; another is picked with `chooseVehicle`.
 */
export function addVehicle(driver, input) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b;
        const types = ((_a = state.config.vehicleTypes) !== null && _a !== void 0 ? _a : []).map((t) => t.key);
        const vehicleType = clean(input.vehicle_type);
        if (vehicleType && !types.includes(vehicleType)) {
            throw new DispatchError('invalid_vehicle', 422, { field: 'vehicle_type', allowed: types });
        }
        const year = (_b = input.year) !== null && _b !== void 0 ? _b : null;
        if (year !== null && (!Number.isInteger(year) || year < 1950 || year > new Date().getFullYear() + 1)) {
            throw new DispatchError('invalid_vehicle', 422, { field: 'year' });
        }
        const { DriverVehicle } = dispatchModels();
        return withTransaction(null, (transaction) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const locked = yield lockDriver(driver.id, transaction);
            const count = yield DriverVehicle.count({ where: { driver_id: driver.id, active: true }, transaction });
            if (count >= MAX_VEHICLES) {
                throw new DispatchError('too_many_vehicles', 422, { max: MAX_VEHICLES });
            }
            const vehicle = yield DriverVehicle.create({
                driver_id: driver.id,
                vehicle_type: vehicleType,
                make: clean(input.make),
                model: clean(input.model),
                color: clean(input.color),
                plate: (_b = (_a = clean(input.plate)) === null || _a === void 0 ? void 0 : _a.toUpperCase()) !== null && _b !== void 0 ? _b : null,
                year,
                approval: VehicleApproval.PENDING,
                active: true,
            }, { transaction });
            if (!locked.active_vehicle_id) {
                yield locked.update({ active_vehicle_id: vehicle.id }, { transaction });
            }
            afterCommit(transaction, () => tellStaff({
                collection: 'vehicles',
                recordId: vehicle.id,
                type: 'dispatch_vehicle_pending',
                title: adminText('A vehicle waits for approval'),
                body: [vehicle.make, vehicle.model, vehicle.plate].filter(Boolean).join(' · ') || undefined,
            }));
            return vehicle;
        }));
    });
}
/** The driver picks the vehicle they drive. Offline only: an available driver's type is what the search reads. */
export function chooseVehicle(driver, vehicleId) {
    return __awaiter(this, void 0, void 0, function* () {
        const { DriverVehicle } = dispatchModels();
        return withTransaction(null, (transaction) => __awaiter(this, void 0, void 0, function* () {
            const locked = yield lockDriver(driver.id, transaction);
            if (locked.status !== DriverStatus.OFFLINE) {
                throw new DispatchError('driver_not_offline', 409, { status: locked.status });
            }
            const vehicle = yield DriverVehicle.findByPk(vehicleId, { transaction });
            if (!vehicle || vehicle.driver_id !== driver.id || !vehicle.active) {
                throw new DispatchError('vehicle_not_found', 404, { vehicle_id: vehicleId });
            }
            yield locked.update({ active_vehicle_id: vehicle.id }, { transaction });
            return locked;
        }));
    });
}
/**
 * The driver sends a document already uploaded through ETHMediaLeaf (their
 * own, confirmed). It waits for the staff; an approved one it replaces keeps
 * counting until then.
 */
export function addDocument(driver_1, input_1) {
    return __awaiter(this, arguments, void 0, function* (driver, input, options = {}) {
        var _a, _b, _c, _d, _e;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const wanted = ((_b = state.config.documents) !== null && _b !== void 0 ? _b : []).find((d) => d.key === input.type);
        if (!wanted) {
            throw new DispatchError('invalid_document', 422, { field: 'type', allowed: ((_c = state.config.documents) !== null && _c !== void 0 ? _c : []).map((d) => d.key) });
        }
        let expiresAt = null;
        if (wanted.expires) {
            expiresAt = input.expires_at ? new Date(input.expires_at) : null;
            if (!expiresAt || Number.isNaN(expiresAt.getTime())) {
                throw new DispatchError('invalid_document', 422, { field: 'expires_at', code: 'required' });
            }
            if (expiresAt.getTime() <= now.getTime()) {
                throw new DispatchError('invalid_document', 422, { field: 'expires_at', code: 'expired' });
            }
        }
        const { DriverVehicle, DriverDocument } = dispatchModels();
        let vehicleId = null;
        if (wanted.perVehicle) {
            vehicleId = (_e = (_d = input.vehicle_id) !== null && _d !== void 0 ? _d : driver.active_vehicle_id) !== null && _e !== void 0 ? _e : null;
            const vehicle = vehicleId ? yield DriverVehicle.findByPk(vehicleId) : null;
            if (!vehicle || vehicle.driver_id !== driver.id) {
                throw new DispatchError(vehicleId ? 'vehicle_not_found' : 'invalid_document', vehicleId ? 404 : 422, { field: 'vehicle_id' });
            }
        }
        yield checkMedia(input.media_id, driver.user_id);
        const document = yield DriverDocument.create({
            driver_id: driver.id,
            vehicle_id: vehicleId,
            type: wanted.key,
            media_id: input.media_id,
            expires_at: expiresAt,
            approval: DocumentApproval.PENDING,
        });
        tellStaff({
            collection: 'documents',
            recordId: document.id,
            type: 'dispatch_document_pending',
            title: adminText('A document waits for approval: {label}', { label: wanted.label }),
        });
        return document;
    });
}
/** The media must be the driver's own upload, confirmed and not deleted. */
function checkMedia(mediaId, userId) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b;
        const Media = (_b = (_a = sequelize()) === null || _a === void 0 ? void 0 : _a.models) === null || _b === void 0 ? void 0 : _b.Media;
        if (!Media) {
            throw new DispatchError('media_unavailable', 422);
        }
        const media = yield Media.findByPk(mediaId);
        if (!media || media.uploaded_by !== userId || media.status !== 'uploaded' || media.deleted_at) {
            throw new DispatchError('invalid_media', 422, { media_id: mediaId });
        }
    });
}
const page = (limit, offset) => ({
    limit: Math.min(Math.max(Math.floor(Number(limit)) || 20, 1), 50),
    offset: Math.max(Math.floor(Number(offset)) || 0, 0),
});
/** The driver's statement: the balance and the lines, the latest first. */
export function ledgerPage(driver_1) {
    return __awaiter(this, arguments, void 0, function* (driver, query = {}) {
        const { DriverLedgerEntry } = dispatchModels();
        const { limit, offset } = page(query.limit, query.offset);
        const [balance, lines] = yield Promise.all([
            ledger.balance(driver.id),
            DriverLedgerEntry.findAll({ where: { driver_id: driver.id }, order: [['created_at', 'DESC'], ['id', 'DESC']], limit, offset }),
        ]);
        return {
            balance,
            currency: settings().currency,
            limit,
            offset,
            lines: lines.map((line) => {
                var _a, _b;
                return ({
                    id: line.id,
                    type: line.type,
                    amount: line.amount,
                    currency: line.currency,
                    mission_id: (_a = line.mission_id) !== null && _a !== void 0 ? _a : null,
                    note: (_b = line.note) !== null && _b !== void 0 ? _b : null,
                    created_at: line.created_at,
                });
            }),
        };
    });
}
const DAY_MS = 86400000;
/** An IANA zone the runtime knows, else UTC: the driver's days are the ones of their phone. */
const zoneOf = (value) => {
    if (typeof value !== 'string' || !value)
        return 'UTC';
    try {
        new Intl.DateTimeFormat('en-CA', { timeZone: value });
        return value;
    }
    catch (_a) {
        return 'UTC';
    }
};
/**
 * What the driver earned (their EARNING lines), by day in their zone: today, each of the last `days`
 * days (7, at most 31, the oldest first, days without a mission included) and the month so far.
 * One query of a month's lines, summed here: no SQL of a given database for the zones.
 */
export function earningsSummary(driver_1) {
    return __awaiter(this, arguments, void 0, function* (driver, query = {}) {
        var _a, _b;
        const { DriverLedgerEntry } = dispatchModels();
        const zone = zoneOf(query.tz);
        const count = Math.min(Math.max(Math.floor(Number(query.days)) || 7, 1), 31);
        const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
        const now = new Date();
        const today = dayOf.format(now);
        // 32 days back hold the month and the days asked, in any zone.
        const lines = yield DriverLedgerEntry.findAll({
            attributes: ['amount', 'created_at'],
            where: { driver_id: driver.id, type: LedgerEntryType.EARNING, created_at: { [Op.gte]: new Date(now.getTime() - 32 * DAY_MS) } },
            raw: true,
        });
        const byDay = new Map();
        for (const line of lines) {
            const day = dayOf.format(new Date(line.created_at));
            const total = (_a = byDay.get(day)) !== null && _a !== void 0 ? _a : { earning: 0, missions: 0 };
            total.earning += Number(line.amount);
            total.missions += 1;
            byDay.set(day, total);
        }
        // Counted back from today's date, not in hours: a day with a change of hour stays one day.
        const [y, m, d] = today.split('-').map(Number);
        const days = Array.from({ length: count }, (_, index) => {
            var _a;
            const date = new Date(Date.UTC(y, m - 1, d - (count - 1 - index))).toISOString().slice(0, 10);
            return Object.assign({ date }, ((_a = byDay.get(date)) !== null && _a !== void 0 ? _a : { earning: 0, missions: 0 }));
        });
        const month = { month: today.slice(0, 7), earning: 0, missions: 0 };
        for (const [day, total] of byDay) {
            if (day.startsWith(month.month)) {
                month.earning += total.earning;
                month.missions += total.missions;
            }
        }
        return {
            currency: settings().currency,
            timezone: zone,
            today: Object.assign({ date: today }, ((_b = byDay.get(today)) !== null && _b !== void 0 ? _b : { earning: 0, missions: 0 })),
            days,
            month,
        };
    });
}
/** The driver's missions, the latest first; `status` narrows them. A mission they withdrew from is no longer theirs. */
export function driverMissions(driver_1) {
    return __awaiter(this, arguments, void 0, function* (driver, query = {}) {
        const { Mission } = dispatchModels();
        const { limit, offset } = page(query.limit, query.offset);
        const statuses = typeof query.status === 'string' && query.status ? query.status.split(',').map((s) => s.trim()) : null;
        const missions = yield Mission.findAll({
            where: Object.assign({ driver_id: driver.id }, (statuses ? { status: statuses } : {})),
            order: [['created_at', 'DESC'], ['id', 'DESC']],
            limit,
            offset,
        });
        return { limit, offset, missions: missions.map((row) => missionPayload(row)) };
    });
}
/** One of the driver's missions, or a 404: another's mission is not found, not forbidden. */
export function driverMission(driver, missionId) {
    return __awaiter(this, void 0, void 0, function* () {
        const { Mission } = dispatchModels();
        const mission = Number.isInteger(missionId) && missionId > 0 ? yield Mission.findByPk(missionId) : null;
        if (!mission || mission.driver_id !== driver.id) {
            throw new DispatchError('mission_not_found', 404, { mission_id: missionId });
        }
        return mission;
    });
}
/**
 * A step of the driver's mission. `arrived` is at the pickup or at the
 * dropoff depending on where the mission is. A position sent with the step
 * is recorded first: the arrival is checked against it. Withdrawing from a
 * scheduled mission gives it back to the staff (and to the search, at its
 * time); from a mission in progress, it starts the search again.
 */
export function missionStep(driver_1, missionId_1, step_1) {
    return __awaiter(this, arguments, void 0, function* (driver, missionId, step, input = {}) {
        var _a;
        const mission = yield driverMission(driver, missionId);
        if (input.location) {
            yield recordLocation(driver.id, input.location);
        }
        const actor = actors.driver(driver.id);
        const reason = (_a = input.reason) !== null && _a !== void 0 ? _a : null;
        if (step === 'withdraw' && mission.status === MissionStatus.SCHEDULED) {
            const released = yield assignDriver(mission, null, { actor });
            tellStaff({
                collection: 'missions',
                recordId: mission.id,
                type: 'dispatch_driver_withdrew',
                title: adminText('A driver gave back a scheduled mission'),
                body: reason !== null && reason !== void 0 ? reason : undefined,
            });
            return released;
        }
        const to = {
            start: MissionStatus.EN_ROUTE_TO_PICKUP,
            arrived: mission.status === MissionStatus.EN_ROUTE_TO_DROPOFF ? MissionStatus.AT_DROPOFF : MissionStatus.AT_PICKUP,
            'picked-up': MissionStatus.EN_ROUTE_TO_DROPOFF,
            complete: MissionStatus.COMPLETED,
            withdraw: MissionStatus.SEARCHING,
            cancel: MissionStatus.CANCELLED,
        }[step];
        if (!to) {
            throw new DispatchError('invalid_transition', 409, { step });
        }
        return transition(mission, to, { actor, reason });
    });
}
/**
 * The Live Map: the drivers online (available or on a mission) with their
 * exact position, and the missions not over (searching, scheduled within the
 * day, in progress). For the staff only: the route checks the page's right.
 */
export function liveMap() {
    return __awaiter(this, arguments, void 0, function* (options = {}) {
        var _a;
        const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
        const config = settings();
        const { Driver, DriverVehicle, DriverLocation, Mission } = dispatchModels();
        const drivers = yield sequelize().query(`SELECT d.id, d.user_id, d.status, v.vehicle_type, v.plate,
                ST_AsGeoJSON(l.position)::json AS position, l.heading, l.recorded_at
         FROM ${tableOf(Driver)} d
         LEFT JOIN ${tableOf(DriverLocation)} l ON l.driver_id = d.id
         LEFT JOIN ${tableOf(DriverVehicle)} v ON v.id = d.active_vehicle_id AND v.driver_id = d.id
         WHERE d.status <> :offline
         ORDER BY d.id
         LIMIT 5000`, { replacements: { offline: DriverStatus.OFFLINE }, type: QueryTypes.SELECT });
        const missions = yield Mission.findAll({
            where: {
                [Op.or]: [
                    { status: [MissionStatus.SEARCHING, ...ACTIVE_STATUSES] },
                    { status: MissionStatus.SCHEDULED, scheduled_at: { [Op.lte]: new Date(now.getTime() + 24 * 3600 * 1000) } },
                ],
            },
            order: [['created_at', 'ASC']],
            limit: 2000,
        });
        return {
            at: now,
            fresh_seconds: config.freshSeconds,
            drivers: drivers.map((row) => {
                var _a, _b, _c;
                const recordedAt = row.recorded_at ? new Date(row.recorded_at) : null;
                return {
                    id: row.id,
                    user_id: row.user_id,
                    status: row.status,
                    vehicle_type: (_a = row.vehicle_type) !== null && _a !== void 0 ? _a : null,
                    plate: (_b = row.plate) !== null && _b !== void 0 ? _b : null,
                    position: row.position ? latLng(row.position) : null,
                    heading: (_c = row.heading) !== null && _c !== void 0 ? _c : null,
                    recorded_at: recordedAt,
                    fresh: !!recordedAt && now.getTime() - recordedAt.getTime() <= config.freshSeconds * 1000,
                };
            }),
            missions: missions.map((m) => {
                var _a, _b, _c, _d, _e, _f;
                return ({
                    id: m.id,
                    status: m.status,
                    user_id: m.user_id,
                    driver_id: (_a = m.driver_id) !== null && _a !== void 0 ? _a : null,
                    vehicle_type: (_b = m.vehicle_type) !== null && _b !== void 0 ? _b : null,
                    pickup: latLng(m.pickup),
                    dropoff: latLng(m.dropoff),
                    pickup_address: (_c = m.pickup_address) !== null && _c !== void 0 ? _c : null,
                    dropoff_address: (_d = m.dropoff_address) !== null && _d !== void 0 ? _d : null,
                    scheduled_at: (_e = m.scheduled_at) !== null && _e !== void 0 ? _e : null,
                    search_started_at: (_f = m.search_started_at) !== null && _f !== void 0 ? _f : null,
                    created_at: m.created_at,
                });
            }),
        };
    });
}
