import { dispatchModels, sequelize, state } from './options.js'

/**
 * The links between the leaf's tables, declared once the project's models
 * exist: the back-office shows a mission's driver, a document's file, a
 * driver's account through them. One the project already declared under the
 * same name is kept. No constraint is added: the tables don't change.
 */
export function associateDispatchModels(): void {
    const { Driver, DriverVehicle, DriverDocument, Mission, MissionOffer, MissionStatusHistory, DriverLedgerEntry } = dispatchModels()
    const registered = sequelize()?.models ?? {}
    const User = registered[state.config.admin?.users?.model ?? 'User'] ?? null
    const Media = registered.Media ?? null

    const belongsTo = (source: any, target: any, as: string, foreignKey: string) => {
        if (!source || !target || source.associations?.[as]) {
            return
        }
        source.belongsTo(target, { as, foreignKey, constraints: false })
    }
    const hasMany = (source: any, target: any, as: string, foreignKey: string) => {
        if (!source || !target || source.associations?.[as]) {
            return
        }
        source.hasMany(target, { as, foreignKey, constraints: false })
    }

    belongsTo(Driver, User, 'user', 'user_id')
    belongsTo(Driver, DriverVehicle, 'active_vehicle', 'active_vehicle_id')
    hasMany(Driver, DriverVehicle, 'vehicles', 'driver_id')
    hasMany(Driver, DriverDocument, 'documents', 'driver_id')
    hasMany(Driver, DriverLedgerEntry, 'ledger_entries', 'driver_id')
    hasMany(Driver, Mission, 'missions', 'driver_id')

    belongsTo(DriverVehicle, Driver, 'driver', 'driver_id')

    belongsTo(DriverDocument, Driver, 'driver', 'driver_id')
    belongsTo(DriverDocument, DriverVehicle, 'vehicle', 'vehicle_id')
    belongsTo(DriverDocument, Media, 'media', 'media_id')

    belongsTo(Mission, Driver, 'driver', 'driver_id')
    belongsTo(Mission, User, 'user', 'user_id')
    hasMany(Mission, MissionOffer, 'offers', 'mission_id')
    hasMany(Mission, MissionStatusHistory, 'history', 'mission_id')

    belongsTo(MissionOffer, Mission, 'mission', 'mission_id')
    belongsTo(MissionOffer, Driver, 'driver', 'driver_id')

    belongsTo(DriverLedgerEntry, Driver, 'driver', 'driver_id')
    belongsTo(DriverLedgerEntry, Mission, 'mission', 'mission_id')
}
