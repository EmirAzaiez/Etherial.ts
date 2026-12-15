import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'

import etherial from 'etherial'
import { DataTypes } from 'sequelize'

import ETHDispatchLeaf, {
    acceptOffer,
    actors,
    adminText,
    approveDriver,
    DISPATCH_ACTIONS,
    DispatchError,
    DocumentApproval,
    DriverApproval,
    DriverStatus,
    ledger,
    LedgerEntryType,
    MissionStatus as S,
    OfferStatus,
    recordCash,
    reviewDocument,
    reviewVehicle,
    setDriverOffline,
    staffAssign,
    staffCancel,
    staffComplete,
    staffMessage,
    staffRestartSearch,
    suspendDriver,
    transition,
    VehicleApproval,
} from 'etherial/leafs/ETHDispatchLeaf/app'

import {
    BASE_CONFIG,
    Driver,
    DriverDocument,
    DriverLedgerEntry,
    DriverVehicle,
    events,
    makeDriver,
    makeMission,
    Mission,
    MissionOffer,
    north,
    notices,
    offer,
    PICKUP,
    rejectsWith,
    reset,
    settle,
    setup,
    teardown,
} from './harness.js'

// ──────────────────────────────────────────────────────────────────────────
// What the staff does: the services behind the back-office's actions, then
// the leaf registered in an admin leaf (a fake one, as much as the leaf uses).
// ──────────────────────────────────────────────────────────────────────────

before(setup)
after(teardown)
beforeEach(() => reset())

const kinds = () => notices.map((n) => n.kind)

/** A driver on a mission, the passenger on board. */
async function onBoard(): Promise<{ driver: any; mission: any }> {
    // At the pickup: the arrival is checked against the driver's position.
    const driver = await makeDriver({ at: north(PICKUP, 50) })
    const mission = await makeMission()
    const sent = await offer(mission, driver)
    await acceptOffer(sent.id, driver.id)
    let current = await Mission.findByPk(mission.id)
    current = await transition(current, S.AT_PICKUP, { actor: actors.driver(driver.id) })
    current = await transition(current, S.EN_ROUTE_TO_DROPOFF, { actor: actors.driver(driver.id) })
    return { driver: await driver.reload(), mission: current }
}

describe('drivers, from the back-office', () => {
    it('approves a driver once, and tells them', async () => {
        const driver = await makeDriver({ approved: false, status: DriverStatus.OFFLINE })
        await approveDriver(driver.id, { by: 1, note: '  papiers vus  ' })
        await settle()
        await driver.reload()
        assert.equal(driver.approval, DriverApproval.APPROVED)
        assert.ok(driver.approved_at)
        assert.equal(driver.approval_note, 'papiers vus')
        assert.deepEqual(kinds(), ['approved'])
        assert.ok(events.some((e) => e.user_id === driver.user_id && e.event === 'dispatch:driver'))

        await rejectsWith(approveDriver(driver.id), 'already_approved', 409)
        await rejectsWith(approveDriver(999999), 'driver_not_found', 404)
    })

    it('suspends with a reason: available, the driver goes offline at once and their offer closes', async () => {
        const driver = await makeDriver()
        const mission = await makeMission()
        const sent = await offer(mission, driver)

        await rejectsWith(suspendDriver(driver.id, { note: '   ' }), 'note_required', 422)
        await suspendDriver(driver.id, { by: 1, note: 'Plaintes répétées' })
        await settle()

        await driver.reload()
        assert.equal(driver.approval, DriverApproval.SUSPENDED)
        assert.equal(driver.status, DriverStatus.OFFLINE)
        assert.equal(driver.approval_note, 'Plaintes répétées')
        assert.equal((await sent.reload()).status, OfferStatus.CLOSED)
        const told = notices.find((n) => n.kind === 'suspended')
        assert.equal(told?.data?.note, 'Plaintes répétées')
        // Once on the socket: the service tells it, not setDriverStatus too.
        assert.equal(events.filter((e) => e.user_id === driver.user_id && e.event === 'dispatch:driver').length, 1)

        await rejectsWith(suspendDriver(driver.id, { note: 'encore' }), 'already_suspended', 409)
    })

    it('suspends a driver on a mission: they finish it, then go offline', async () => {
        const { driver, mission } = await onBoard()
        await suspendDriver(driver.id, { note: 'Retards' })
        assert.equal((await driver.reload()).status, DriverStatus.ON_MISSION)

        await staffComplete(mission.id, { by: 1 })
        assert.equal((await driver.reload()).status, DriverStatus.OFFLINE)
    })

    it('takes an available driver offline, never one on a mission', async () => {
        const driver = await makeDriver()
        await setDriverOffline(driver.id, { by: 1 })
        assert.equal((await driver.reload()).status, DriverStatus.OFFLINE)

        const busy = await onBoard()
        await rejectsWith(setDriverOffline(busy.driver.id), 'on_mission', 409)
    })
})

describe('vehicles and documents, checked', () => {
    it('rejects the vehicle a driver is driving with a reason: they go offline and are told why', async () => {
        const driver = await makeDriver()
        await rejectsWith(reviewVehicle(driver.active_vehicle_id, 'reject'), 'reason_required', 422)
        await rejectsWith(reviewVehicle(999999, 'approve'), 'vehicle_not_found', 404)

        await reviewVehicle(driver.active_vehicle_id, 'reject', { by: 1, reason: 'Plaque illisible' })
        await settle()
        const vehicle: any = await DriverVehicle.findByPk(driver.active_vehicle_id)
        assert.equal(vehicle.approval, VehicleApproval.REJECTED)
        assert.equal(vehicle.rejection_reason, 'Plaque illisible')
        assert.equal((await driver.reload()).status, DriverStatus.OFFLINE)
        const told = notices.find((n) => n.kind === 'vehicle_rejected')
        assert.equal(told?.data?.reason, 'Plaque illisible')
        assert.equal(told?.data?.vehicle_id, vehicle.id)

        await reviewVehicle(vehicle.id, 'approve', { by: 1 })
        await settle()
        await vehicle.reload()
        assert.equal(vehicle.approval, VehicleApproval.APPROVED)
        assert.equal(vehicle.rejection_reason, null)
        assert.ok(kinds().includes('vehicle_approved'))
    })

    it('rejects a document: the driver it stops goes offline; approved, it counts again', async () => {
        const driver = await makeDriver()
        const license: any = await DriverDocument.findOne({ where: { driver_id: driver.id, type: 'license' } })

        await rejectsWith(reviewDocument(license.id, 'reject', { reason: '' }), 'reason_required', 422)
        await reviewDocument(license.id, 'reject', { by: 1, reason: 'Photo floue' })
        await settle()
        assert.equal((await license.reload()).approval, DocumentApproval.REJECTED)
        assert.equal((await driver.reload()).status, DriverStatus.OFFLINE)
        const told = notices.find((n) => n.kind === 'document_rejected')
        assert.equal(told?.data?.label, 'Permis')
        assert.equal(told?.data?.reason, 'Photo floue')

        await reviewDocument(license.id, 'approve', { by: 1 })
        await settle()
        assert.equal((await license.reload()).approval, DocumentApproval.APPROVED)
        assert.ok(kinds().includes('document_approved'))
    })

    it('leaves an offline driver as they are', async () => {
        const driver = await makeDriver({ status: DriverStatus.OFFLINE })
        await reviewVehicle(driver.active_vehicle_id, 'reject', { reason: 'Rayures' })
        assert.equal((await driver.reload()).status, DriverStatus.OFFLINE)
    })
})

describe('the cash, written by the staff', () => {
    it('writes settlements, payouts and adjustments with their sign, and answers the balance', async () => {
        const driver = await makeDriver()
        await ledger.add(driver.id, { type: LedgerEntryType.CASH_COLLECTED, amount: -10000, note: null })

        const paid = await recordCash(driver.id, 'settlement', 6000, { by: 3, note: 'Reçu 0042' })
        assert.equal(paid.balance, -4000)
        assert.equal(paid.entry.amount, 6000)
        assert.equal(paid.entry.created_by, 3)

        const out = await recordCash(driver.id, 'payout', 1000, { by: 3 })
        assert.equal(out.entry.amount, -1000)
        assert.equal(out.balance, -5000)

        await rejectsWith(recordCash(driver.id, 'adjustment', 500), 'note_required', 422)
        const fixed = await recordCash(driver.id, 'adjustment', -500, { by: 3, note: 'Double saisie' })
        assert.equal(fixed.balance, -5500)

        await rejectsWith(recordCash(driver.id, 'settlement', -10), 'invalid_amount', 422)
        await rejectsWith(recordCash(driver.id, 'payout', 12.5), 'invalid_amount', 422)
        await rejectsWith(recordCash(driver.id, 'settlement', 0), 'invalid_amount', 422)
        await rejectsWith(recordCash(999999, 'settlement', 100), 'driver_not_found', 404)

        await settle()
        const last = events.filter((e) => e.event === 'dispatch:balance').pop()
        assert.deepEqual(last?.data, { balance: -5500, currency: 'XOF' })
        assert.equal(await DriverLedgerEntry.count({ where: { driver_id: driver.id } }), 4)
    })
})

describe('missions, from the back-office', () => {
    it('assigns a scheduled mission, takes it back, then starts its search now', async () => {
        const driver = await makeDriver()
        const mission = await makeMission({ scheduled_at: new Date(Date.now() + 3 * 3600000) })
        assert.equal(mission.status, S.SCHEDULED)

        await staffAssign(mission.id, driver.id, { by: 1 })
        assert.equal((await mission.reload()).driver_id, driver.id)
        await staffAssign(mission.id, null, { by: 1 })
        assert.equal((await mission.reload()).driver_id, null)

        await staffRestartSearch(mission.id, { by: 1, reason: 'Client pressé' })
        await mission.reload()
        assert.equal(mission.status, S.SEARCHING)
        await rejectsWith(staffAssign(mission.id, driver.id), 'invalid_transition', 409)
        await rejectsWith(staffAssign(999999, driver.id), 'mission_not_found', 404)
    })

    it('completes a mission the driver could not close: the cash is in their ledger', async () => {
        const { driver, mission } = await onBoard()
        await staffComplete(mission.id, { by: 1, reason: 'Téléphone mort' })
        assert.equal((await mission.reload()).status, S.COMPLETED)
        assert.equal(await ledger.balance(driver.id), -500)
        assert.equal((await driver.reload()).status, DriverStatus.AVAILABLE)
    })

    it('cancels only with a reason, which the customer and the driver are given', async () => {
        const { driver, mission } = await onBoard()
        await rejectsWith(staffCancel(mission.id, { by: 1 }), 'reason_required', 422)
        await staffCancel(mission.id, { by: 1, reason: 'Accident sur la route' })
        await settle()
        await mission.reload()
        assert.equal(mission.status, S.CANCELLED)
        assert.equal(mission.cancelled_by, 'support')
        assert.equal(mission.cancel_reason, 'Accident sur la route')
        const told = notices.filter((n) => n.kind === 'cancelled').map((n) => n.to).sort()
        assert.deepEqual(told, ['client', 'driver'])
        assert.equal((await driver.reload()).status, DriverStatus.AVAILABLE)
    })

    it('says the leaf’s refusals in words', () => {
        assert.equal(staffMessage(new DispatchError('already_approved', 409)), 'This driver is already approved.')
        assert.match(staffMessage(new DispatchError('invalid_transition', 409, { code: 'not_scheduled' })), /\(not scheduled\)$/)
        assert.equal(staffMessage(new DispatchError('something_new', 400)), 'something new')
        assert.equal(staffMessage(new Error('boom')), 'boom')
    })
})

// ──────────────────────────────────────────────────────────────────────────
// The leaf in the back-office.
// ──────────────────────────────────────────────────────────────────────────

/** The admin leaf, as much of it as the dispatch registers into. */
function fakeAdmin(existing: string[] = []) {
    const actions = new Map<string, any>()
    const hooks = new Map<string, any>()
    const collections = new Map<string, any>(existing.map((name) => [name, { name, fields: [], views: {} }]))
    const pages = new Map<string, any>()
    const pageHandlers = new Map<string, any>()
    return {
        actions: { get: (n: string) => actions.get(n), register: (n: string, d: any) => actions.set(n, d) },
        hooks: { has: (n: string) => hooks.has(n), register: (n: string, h: any) => hooks.set(n, h) },
        getCollection: (n: string) => collections.get(n),
        registerCollection: (c: any) => collections.set(c.name, c),
        getPage: (n: string) => pages.get(n),
        registerPage: (p: any) => pages.set(p.name, p),
        registerPageFormHandler: (n: string, h: any) => pageHandlers.set(n, h),
        canAccessAdmin: async () => true,
        notify: async () => undefined,
        _: { actions, hooks, collections, pages, pageHandlers },
    }
}

describe('the leaf in the back-office', () => {
    let User: any = null

    before(async () => {
        // The project's accounts, as much as the back-office shows.
        const sequelize = (etherial as any).database.sequelize
        User = sequelize.define('User', { id: { type: DataTypes.INTEGER, primaryKey: true }, email: DataTypes.STRING }, { tableName: 'users', timestamps: false })
        await User.sync({ force: true })
    })

    it('registers its actions, hooks, collections and Live Map, once, then links the accounts', async () => {
        const admin = fakeAdmin(['users'])
        ;(etherial as any).eth_admin_leaf = admin
        try {
            const leaf = new ETHDispatchLeaf({ ...BASE_CONFIG, admin: { extend: (name, c) => (name === 'drivers' ? { ...c, meta: { ...c.meta, label: 'Chauffeur' } } : c) } })
            leaf.run({} as any)
            leaf.run({} as any)
            leaf.afterRun(etherial as any)
        } finally {
            ;(etherial as any).eth_admin_leaf = undefined
        }
        const { actions, hooks, collections, pages, pageHandlers } = admin._

        assert.deepEqual([...actions.keys()].sort(), Object.values(DISPATCH_ACTIONS).sort())
        assert.equal(hooks.size, 4)
        assert.deepEqual(
            [...collections.keys()].sort(),
            ['driver-documents', 'driver-ledger', 'driver-vehicles', 'drivers', 'mission-offers', 'missions', 'users']
        )
        for (const [name, c] of collections) {
            if (name !== 'users') assert.equal(c.meta.group, 'Dispatch', name)
        }
        assert.equal(collections.get('drivers').meta.label, 'Chauffeur')
        assert.ok(pages.get('dispatch-live-map'))
        assert.ok(pageHandlers.get('dispatch-live-map'))

        // Every action a collection names exists.
        for (const c of collections.values()) {
            for (const action of c.actions ?? []) assert.ok(actions.get(action), action)
        }

        // The accounts are links now, loaded with the rows.
        const userField = collections.get('missions').fields.find((f: any) => f.name === 'user_id')
        assert.equal(userField.type, 'relation')
        assert.equal(userField.relation.collection, 'users')
        assert.ok(collections.get('drivers').views.list.include.some((i: any) => i.association === 'user'))
        // No file model in this project: the document's file is its id.
        assert.equal(collections.get('driver-documents').fields.find((f: any) => f.name === 'media_id').type, 'integer')
    })

    it('loads what the collections show: the links between the tables exist', async () => {
        const { driver, mission } = await onBoard()
        await User.create({ id: mission.user_id, email: 'client@faster.sn' })
        const offers = await MissionOffer.findAll({ include: [{ association: 'driver' }, { association: 'mission' }] })
        assert.equal((offers[0] as any).driver.id, driver.id)
        const loaded: any = await Mission.findByPk(mission.id, { include: [{ association: 'driver' }, { association: 'user' }, { association: 'offers' }, { association: 'history' }] })
        assert.equal(loaded.driver.id, driver.id)
        assert.equal(loaded.user.email, 'client@faster.sn')
        assert.ok(loaded.history.length >= 3)
        const withVehicle: any = await Driver.findByPk(driver.id, { include: [{ association: 'active_vehicle' }, { association: 'vehicles' }, { association: 'documents' }] })
        assert.equal(withVehicle.active_vehicle.id, driver.active_vehicle_id)
        assert.equal(withVehicle.documents.length, 2)
        const document: any = await DriverDocument.findOne({ where: { vehicle_id: driver.active_vehicle_id }, include: [{ association: 'vehicle' }, { association: 'driver' }] })
        assert.equal(document.vehicle.id, driver.active_vehicle_id)
    })

    it('answers the staff in words from the actions, never a 500', async () => {
        const admin = fakeAdmin()
        ;(etherial as any).eth_admin_leaf = admin
        try {
            new ETHDispatchLeaf({ ...BASE_CONFIG }).run({} as any)
        } finally {
            ;(etherial as any).eth_admin_leaf = undefined
        }
        const { actions, hooks } = admin._
        const driver = await makeDriver()
        const req = { user: { id: 9 } }

        const again = await actions.get(DISPATCH_ACTIONS.approveDriver).handler(driver, {}, req)
        assert.deepEqual(again, { success: false, error: 'This driver is already approved.' })

        const paid = await actions.get(DISPATCH_ACTIONS.settlement).handler(driver, { amount: 1500, note: 'Reçu' }, req)
        assert.equal(paid.success, true)
        assert.equal(paid.data.balance, 1500)
        assert.equal(paid.data.entry.created_by, 9)

        const suspended = await actions.get(DISPATCH_ACTIONS.suspendDriver).handler(driver, { note: 'Contrôle' }, req)
        assert.deepEqual(suspended, { success: true, data: { id: driver.id } })

        // The forms ask what the services need.
        await assert.rejects(actions.get(DISPATCH_ACTIONS.suspendDriver).form.validate({}))
        await assert.rejects(actions.get(DISPATCH_ACTIONS.settlement).form.validate({ amount: -5 }))
        await assert.rejects(actions.get(DISPATCH_ACTIONS.cancel).form.validate({}))

        // Edits can't approve a vehicle; plates are in capitals; nothing is deleted.
        const vehicleHook = [...hooks.values()].find((h) => h.collection === 'driver-vehicles')
        const data = await vehicleHook.beforeUpdate({}, { plate: ' dk-1234-ab ', approval: 'approved', make: 'Kia' })
        assert.deepEqual(data, { plate: 'DK-1234-AB', make: 'Kia' })
        for (const hook of hooks.values()) {
            assert.equal(await hook.beforeDelete({}, req), false, hook.collection)
        }
    })

    it('says every word in the project’s language, when it gives one', async () => {
        const admin = fakeAdmin(['users'])
        const extended: string[] = []
        ;(etherial as any).eth_admin_leaf = admin
        try {
            const leaf = new ETHDispatchLeaf({
                ...BASE_CONFIG,
                admin: {
                    translate: (text) => (text === 'Plate' ? undefined : `«${text}»`),
                    // `extend` gets the collection in the project's words already.
                    extend: (_name, c) => {
                        extended.push(c.meta.label)
                        return c
                    },
                },
            })
            leaf.run({} as any)
            leaf.afterRun(etherial as any)
        } finally {
            ;(etherial as any).eth_admin_leaf = undefined
        }
        const { actions, collections, pages } = admin._
        const SAID = new Set(['label', 'labelPlural', 'description', 'title', 'helpText', 'placeholder', 'message', 'confirmText', 'cancelText'])
        const english: string[] = []
        const walk = (value: any, where: string) => {
            if (Array.isArray(value)) return value.forEach((item, i) => walk(item, `${where}[${i}]`))
            if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return
            for (const [key, item] of Object.entries(value)) {
                if (typeof item === 'string' && SAID.has(key)) {
                    if (!item.startsWith('«') && item !== 'Plate') english.push(`${where}.${key}: ${item}`)
                } else {
                    walk(item, `${where}.${key}`)
                }
            }
        }
        for (const [name, c] of collections) if (name !== 'users') walk({ ...c, model: undefined }, name)
        for (const [name, a] of actions) {
            walk(a.meta, name)
            for (const [field, d] of Object.entries<any>(a.form?.describe().fields ?? {})) {
                if (!d.label?.startsWith('«')) english.push(`${name}.form.${field}: ${d.label}`)
            }
        }
        walk(pages.get('dispatch-live-map'), 'live map')
        assert.deepEqual(english, [])
        assert.ok(extended.every((label) => label.startsWith('«')))

        // A unit stays out of the words; nothing translated: the English.
        const drivers = collections.get('drivers')
        const plate = collections.get('driver-vehicles').fields.find((f: any) => f.name === 'plate')
        assert.equal(plate.label, 'Plate')
        assert.equal(drivers.fields.find((f: any) => f.name === 'user_id').label, '«Account»')
        const toCollect = collections.get('missions').fields.find((f: any) => f.name === 'cash_to_collect')
        assert.equal(toCollect.label, '«Cash to collect (XOF)»')

        // The forms' refusals and the services' too, with what fills them in.
        await assert.rejects(actions.get(DISPATCH_ACTIONS.suspendDriver).form.validate({}), (err: any) => {
            assert.equal(err.message, '««Reason, read by the driver» is required.»')
            return true
        })
        await assert.rejects(actions.get(DISPATCH_ACTIONS.settlement).form.validate({ amount: 'abc' }), (err: any) => {
            assert.equal(err.message, '««Amount received» (XOF) must be a number.»')
            return true
        })
        assert.equal(staffMessage(new DispatchError('already_approved', 409)), '«This driver is already approved.»')
        assert.equal(staffMessage(new DispatchError('invalid_transition', 409, { code: 'not_scheduled' })), '«The mission is no longer in a state that allows this. Reload the page.» (not scheduled)')
        assert.equal(adminText('Scheduled mission #{id}: no driver assigned', { id: 12 }), '«Scheduled mission #12: no driver assigned»')
    })
})
