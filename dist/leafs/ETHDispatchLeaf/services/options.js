var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import etherial from 'etherial';
const DEFAULT_MODELS = {
    Driver: 'Driver',
    DriverVehicle: 'DriverVehicle',
    DriverDocument: 'DriverDocument',
    DriverLocation: 'DriverLocation',
    Mission: 'Mission',
    MissionStatusHistory: 'MissionStatusHistory',
    MissionOffer: 'MissionOffer',
    MissionRoutePoint: 'MissionRoutePoint',
    DriverLedgerEntry: 'DriverLedgerEntry',
};
const DEFAULT_COLLECTIONS = {
    drivers: 'drivers',
    vehicles: 'driver-vehicles',
    documents: 'driver-documents',
    missions: 'missions',
    offers: 'mission-offers',
    ledger: 'driver-ledger',
};
export const LIVE_MAP_PAGE = 'dispatch-live-map';
/** The running leaf's config, for its controllers, hooks and services. */
export const state = { config: { currency: 'XOF' } };
const positive = (value, fallback) => (typeof value === 'number' && value > 0 ? value : fallback);
export function settings(config = state.config) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o;
    return {
        currency: config.currency,
        radiusMeters: positive((_a = config.search) === null || _a === void 0 ? void 0 : _a.radiusMeters, 6000),
        candidates: Math.floor(positive((_b = config.search) === null || _b === void 0 ? void 0 : _b.candidates, 5)),
        offerSeconds: positive((_c = config.search) === null || _c === void 0 ? void 0 : _c.offerSeconds, 12),
        timeoutSeconds: positive((_d = config.search) === null || _d === void 0 ? void 0 : _d.timeoutSeconds, 60),
        parallel: Math.floor(positive((_e = config.search) === null || _e === void 0 ? void 0 : _e.parallel, 1)),
        searchBeforeMinutes: positive((_f = config.scheduled) === null || _f === void 0 ? void 0 : _f.searchBeforeMinutes, 20),
        startBeforeMinutes: positive((_g = config.scheduled) === null || _g === void 0 ? void 0 : _g.startBeforeMinutes, 45),
        pickupMeters: positive((_h = config.arrival) === null || _h === void 0 ? void 0 : _h.pickupMeters, 150),
        dropoffMeters: positive((_j = config.arrival) === null || _j === void 0 ? void 0 : _j.dropoffMeters, 150),
        dropoff: ((_k = config.arrival) === null || _k === void 0 ? void 0 : _k.dropoff) !== false,
        waitMinutes: positive((_l = config.arrival) === null || _l === void 0 ? void 0 : _l.waitMinutes, 5),
        freshSeconds: positive((_m = config.location) === null || _m === void 0 ? void 0 : _m.freshSeconds, 30),
        offlineAfterMinutes: positive((_o = config.location) === null || _o === void 0 ? void 0 : _o.offlineAfterMinutes, 5),
    };
}
const isLimit = (value) => typeof value === 'number' && Number.isInteger(value) && value >= 0;
/**
 * The debt limit now, in the smallest unit of the currency; null: no limit. Read at each check
 * when the project gives a function. A function that fails or answers anything but a
 * non-negative integer means no limit, and says so in the log: a broken setting must not take
 * every driver offline.
 */
export function debtLimit() {
    return __awaiter(this, arguments, void 0, function* (config = state.config) {
        var _a, _b;
        const value = (_a = config.ledger) === null || _a === void 0 ? void 0 : _a.debtLimit;
        if (typeof value !== 'function')
            return isLimit(value) ? value : null;
        try {
            const limit = yield value();
            if (limit === null || limit === undefined)
                return null;
            if (isLimit(limit))
                return limit;
            console.error(`[ETHDispatchLeaf] ledger.debtLimit() answered ${JSON.stringify(limit)}: no limit applied`);
        }
        catch (err) {
            console.error(`[ETHDispatchLeaf] ledger.debtLimit() failed, no limit applied: ${(_b = err === null || err === void 0 ? void 0 : err.message) !== null && _b !== void 0 ? _b : err}`);
        }
        return null;
    });
}
/** Refuses a config the leaf can't run with, at boot rather than on the first mission. */
export function validateConfig(config) {
    var _a, _b, _c, _d, _e;
    if (!config || typeof config.currency !== 'string' || !/^[A-Z]{3}$/.test(config.currency)) {
        throw new Error("[ETHDispatchLeaf] currency: an ISO 4217 code, 'XOF' or 'EUR'");
    }
    const keys = new Set();
    for (const type of (_a = config.vehicleTypes) !== null && _a !== void 0 ? _a : []) {
        if (!(type === null || type === void 0 ? void 0 : type.key) || keys.has(type.key)) {
            throw new Error(`[ETHDispatchLeaf] vehicleTypes: each needs its own key ("${(_b = type === null || type === void 0 ? void 0 : type.key) !== null && _b !== void 0 ? _b : ''}")`);
        }
        keys.add(type.key);
    }
    const documents = new Set();
    for (const document of (_c = config.documents) !== null && _c !== void 0 ? _c : []) {
        if (!(document === null || document === void 0 ? void 0 : document.key) || documents.has(document.key)) {
            throw new Error(`[ETHDispatchLeaf] documents: each needs its own key ("${(_d = document === null || document === void 0 ? void 0 : document.key) !== null && _d !== void 0 ? _d : ''}")`);
        }
        documents.add(document.key);
    }
    const limit = (_e = config.ledger) === null || _e === void 0 ? void 0 : _e.debtLimit;
    if (limit !== undefined && limit !== null && typeof limit !== 'function' && !isLimit(limit)) {
        throw new Error('[ETHDispatchLeaf] ledger.debtLimit: a positive integer, in the smallest unit of the currency, or a function that reads it');
    }
}
/**
 * A back-office text through `admin.translate`, then its `{name}` filled from
 * `vars`: `adminText('Mission #{id}', { id: 4 })`.
 */
export function adminText(text, vars) {
    var _a, _b, _c;
    const said = (_c = (_b = (_a = state.config) === null || _a === void 0 ? void 0 : _a.admin) === null || _b === void 0 ? void 0 : _b.translate) === null || _c === void 0 ? void 0 : _c.call(_b, text);
    const out = typeof said === 'string' && said ? said : text;
    return vars ? out.replace(/\{(\w+)\}/g, (all, key) => { var _a; return (key in vars ? String((_a = vars[key]) !== null && _a !== void 0 ? _a : '') : all); }) : out;
}
/** The back-office names in use: the defaults, renamed by `admin.collections`. */
export function collectionNames() {
    var _a, _b;
    const renamed = (_b = (_a = state.config.admin) === null || _a === void 0 ? void 0 : _a.collections) !== null && _b !== void 0 ? _b : {};
    const names = Object.assign({}, DEFAULT_COLLECTIONS);
    for (const key of Object.keys(names)) {
        if (renamed[key]) {
            names[key] = renamed[key];
        }
    }
    return names;
}
export const sequelize = () => { var _a; return (_a = etherial.database) === null || _a === void 0 ? void 0 : _a.sequelize; };
/** The project's models, resolved by name: they exist once the database ran. */
export function dispatchModels() {
    var _a, _b;
    const names = Object.assign(Object.assign({}, DEFAULT_MODELS), state.config.models);
    const registered = (_b = (_a = sequelize()) === null || _a === void 0 ? void 0 : _a.models) !== null && _b !== void 0 ? _b : {};
    const resolved = {};
    for (const [key, name] of Object.entries(names)) {
        const model = registered[name];
        if (!model) {
            throw new Error(`[ETHDispatchLeaf] No model "${name}": extend Base${key} in the project and register it`);
        }
        resolved[key] = model;
    }
    return resolved;
}
/** A model's table, quoted for a raw query. */
export function tableOf(model) {
    return sequelize().getQueryInterface().queryGenerator.quoteTable(model.getTableName());
}
