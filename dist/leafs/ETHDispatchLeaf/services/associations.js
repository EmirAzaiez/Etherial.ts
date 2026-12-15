import { dispatchModels, sequelize, state } from './options.js';
/**
 * The links between the leaf's tables, declared once the project's models
 * exist: the back-office shows a mission's driver, a document's file, a
 * driver's account through them. One the project already declared under the
 * same name is kept. No constraint is added: the tables don't change.
 */
export function associateDispatchModels() {
    var _a, _b, _c, _d, _e, _f, _g;
    const { Driver, DriverVehicle, DriverDocument, Mission, MissionOffer, MissionStatusHistory, DriverLedgerEntry } = dispatchModels();
    const registered = (_b = (_a = sequelize()) === null || _a === void 0 ? void 0 : _a.models) !== null && _b !== void 0 ? _b : {};
    const User = (_f = registered[(_e = (_d = (_c = state.config.admin) === null || _c === void 0 ? void 0 : _c.users) === null || _d === void 0 ? void 0 : _d.model) !== null && _e !== void 0 ? _e : 'User']) !== null && _f !== void 0 ? _f : null;
    const Media = (_g = registered.Media) !== null && _g !== void 0 ? _g : null;
    const belongsTo = (source, target, as, foreignKey) => {
        var _a;
        if (!source || !target || ((_a = source.associations) === null || _a === void 0 ? void 0 : _a[as])) {
            return;
        }
        source.belongsTo(target, { as, foreignKey, constraints: false });
    };
    const hasMany = (source, target, as, foreignKey) => {
        var _a;
        if (!source || !target || ((_a = source.associations) === null || _a === void 0 ? void 0 : _a[as])) {
            return;
        }
        source.hasMany(target, { as, foreignKey, constraints: false });
    };
    belongsTo(Driver, User, 'user', 'user_id');
    belongsTo(Driver, DriverVehicle, 'active_vehicle', 'active_vehicle_id');
    hasMany(Driver, DriverVehicle, 'vehicles', 'driver_id');
    hasMany(Driver, DriverDocument, 'documents', 'driver_id');
    hasMany(Driver, DriverLedgerEntry, 'ledger_entries', 'driver_id');
    hasMany(Driver, Mission, 'missions', 'driver_id');
    belongsTo(DriverVehicle, Driver, 'driver', 'driver_id');
    belongsTo(DriverDocument, Driver, 'driver', 'driver_id');
    belongsTo(DriverDocument, DriverVehicle, 'vehicle', 'vehicle_id');
    belongsTo(DriverDocument, Media, 'media', 'media_id');
    belongsTo(Mission, Driver, 'driver', 'driver_id');
    belongsTo(Mission, User, 'user', 'user_id');
    hasMany(Mission, MissionOffer, 'offers', 'mission_id');
    hasMany(Mission, MissionStatusHistory, 'history', 'mission_id');
    belongsTo(MissionOffer, Mission, 'mission', 'mission_id');
    belongsTo(MissionOffer, Driver, 'driver', 'driver_id');
    belongsTo(DriverLedgerEntry, Driver, 'driver', 'driver_id');
    belongsTo(DriverLedgerEntry, Mission, 'mission', 'mission_id');
}
