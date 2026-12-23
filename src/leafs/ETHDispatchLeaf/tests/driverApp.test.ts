import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, before, beforeEach, describe, it } from 'node:test'

import etherial from 'etherial'
import express from 'express'
import { DataTypes } from 'sequelize'

import { DriverStatus, MissionStatus as S, OfferStatus, registerLiveMapPage, tick, warnExpiringDocuments } from 'etherial/leafs/ETHDispatchLeaf/app'

import {
    Driver,
    DriverDocument,
    DriverLedgerEntry,
    DriverVehicle,
    DROPOFF,
    makeDriver,
    makeMission,
    MissionOffer,
    north,
    notices,
    PICKUP,
    reset,
    settle,
    setup,
    teardown,
} from './harness.js'

// ──────────────────────────────────────────────────────────────────────────
// The driver app, through HTTP: the leaf's controllers mounted on Express as
// the http component mounts them, an account given by a header in place of
// the JWT.
// ──────────────────────────────────────────────────────────────────────────

let server: any = null
let base = ''
let Media: any = null
/** Who the admin leaf lets in. */
let staff = new Set<number>()
const pages = new Map<string, any>()
const pageHandlers = new Map<string, (data: any, req: any) => Promise<any>>()

async function mount(app: express.Express, file: string): Promise<void> {
    const module = await import(`etherial/leafs/ETHDispatchLeaf/routes/${file}`)
    const Controller = module.default
    const instance = new Controller()
    const prefix = Reflect.getMetadata('prefix', Controller) || ''
    for (const route of Reflect.getMetadata('routes', Controller) || []) {
        ;(app as any)[route.requestMethod](prefix + route.path, route.middlewares || [], async (req: any, res: any, next: any) => {
            try {
                await instance[route.methodName](req, res, next)
            } catch (err) {
                next(err)
            }
        })
    }
}

before(async () => {
    await setup()
    // Read when the controllers are decorated: set before they are imported.
    ;(etherial as any).http_auth = {
        authMiddleware: (req: any, res: any, next: any) => {
            const id = Number(req.headers['x-user'])
            if (!id) {
                res.status(401).json({ status: 401, errors: ['api.errors.unauthorized'] })
                return
            }
            req.user = { id }
            next()
        },
    }
    // The admin leaf, as much of it as the Live Map's page uses.
    ;(etherial as any).eth_admin_leaf = {
        canAccessAdmin: async (user: any) => staff.has(user.id),
        getPage: (name: string) => pages.get(name),
        registerPage: (page: any) => pages.set(page.name, page),
        registerPageFormHandler: (name: string, handler: any) => pageHandlers.set(name, handler),
    }
    const app = express()
    app.use(express.json())
    app.use((_req: any, res: any, next: any) => {
        res.success = (json: any) => res.status(json.status || 200).json(json)
        res.error = (json: any) => res.status(json.status || 400).json(json)
        next()
    })
    await mount(app, 'driver')
    app.use((err: any, _req: any, res: any, _next: any) => {
        res.status(500).json({ status: 500, errors: [String(err?.message || err)] })
    })
    server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s))
    })
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    // ETHMediaLeaf's table, as much of it as the leaf reads.
    const sequelize = (etherial as any).database.sequelize
    Media = sequelize.define(
        'Media',
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
            uploaded_by: DataTypes.INTEGER,
            status: DataTypes.STRING,
            deleted_at: DataTypes.DATE,
        },
        { tableName: 'media', timestamps: false }
    )
    await Media.sync({ force: true })
})

after(async () => {
    await new Promise((resolve) => server?.close(resolve))
    await teardown()
})

beforeEach(async () => {
    staff = new Set()
    await reset()
    await Media.destroy({ where: {}, truncate: true })
})

async function call(method: string, path: string, user: number | null, body?: unknown): Promise<{ status: number; body: any }> {
    const res = await fetch(base + path, {
        method,
        headers: { 'content-type': 'application/json', ...(user ? { 'x-user': String(user) } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, body: await res.json() }
}

const errorOf = (res: { body: any }) => res.body.errors?.[0]

describe('signing up to drive', () => {
    it('needs an account, then a driver row', async () => {
        assert.equal((await call('GET', '/dispatch/me', null)).status, 401)
        const me = await call('GET', '/dispatch/me', 42)
        assert.equal(me.status, 403)
        assert.equal(errorOf(me), 'api.errors.dispatch.not_a_driver')
    })

    it('creates a pending driver once, and says what is missing', async () => {
        const first = await call('POST', '/dispatch/me', 42)
        assert.equal(first.status, 201)
        assert.equal(first.body.data.driver.approval, 'pending')
        assert.equal(first.body.data.can_go_online, false)
        assert.ok(first.body.data.problems.length > 0)
        assert.deepEqual(
            first.body.data.documents.required.map((d: any) => d.key),
            ['license', 'insurance']
        )

        const again = await call('POST', '/dispatch/me', 42)
        assert.equal(again.status, 200)
        assert.equal(again.body.data.driver.id, first.body.data.driver.id)
        assert.equal(await Driver.count(), 1)
    })

    it('refuses to go online while not approved, with every reason', async () => {
        await call('POST', '/dispatch/me', 42)
        const res = await call('PUT', '/dispatch/me/status', 42, { status: 'available' })
        assert.equal(res.status, 422)
        assert.equal(errorOf(res), 'api.errors.dispatch.cannot_go_online')
        assert.ok(Array.isArray(res.body.details?.reasons) && res.body.details.reasons.length > 0)
    })

    it('checks the form after the account', async () => {
        assert.equal((await call('PUT', '/dispatch/me/status', null, { status: 'nope' })).status, 401)
        const bad = await call('PUT', '/dispatch/me/status', 42, { status: 'nope' })
        assert.equal(bad.status, 400)
    })
})

describe('vehicles and documents', () => {
    it('adds a pending vehicle, the first one driven', async () => {
        await call('POST', '/dispatch/me', 42)
        assert.equal((await call('POST', '/dispatch/me/vehicles', 42, { make: 'Toyota', model: 'Yaris' })).status, 400)

        const res = await call('POST', '/dispatch/me/vehicles', 42, { vehicle_type: 'car', make: 'Toyota', model: 'Yaris', plate: 'dk-1234-ab', year: 2019 })
        assert.equal(res.status, 201)
        assert.equal(res.body.data.plate, 'DK-1234-AB')
        assert.equal(res.body.data.approval, 'pending')
        const driver = await Driver.findOne({ where: { user_id: 42 } })
        assert.equal(driver.active_vehicle_id, res.body.data.id)

        const wrongType = await call('POST', '/dispatch/me/vehicles', 42, { vehicle_type: 'boat', make: 'X', model: 'Y', plate: 'Z' })
        assert.equal(wrongType.status, 422)
    })

    it('changes the vehicle driven only offline, and only to one of the driver’s', async () => {
        const driver = await makeDriver({ status: DriverStatus.OFFLINE })
        const second = await DriverVehicle.create({ driver_id: driver.id, vehicle_type: 'moto', make: 'Yamaha', model: 'X', plate: 'M-1', approval: 'approved' })
        const other = await makeDriver({ status: DriverStatus.OFFLINE })

        const ok = await call('PUT', '/dispatch/me/vehicle', driver.user_id, { vehicle_id: second.id })
        assert.equal(ok.status, 200)
        assert.equal(ok.body.data.active_vehicle_id, second.id)

        const notMine = await call('PUT', '/dispatch/me/vehicle', other.user_id, { vehicle_id: second.id })
        assert.equal(notMine.status, 404)

        await driver.update({ status: DriverStatus.AVAILABLE })
        const online = await call('PUT', '/dispatch/me/vehicle', driver.user_id, { vehicle_id: driver.active_vehicle_id })
        assert.equal(online.status, 409)
        assert.equal(errorOf(online), 'api.errors.dispatch.driver_not_offline')
    })

    it('takes a document only from the driver’s own confirmed upload', async () => {
        const driver = await makeDriver({ status: DriverStatus.OFFLINE })
        const mine = await Media.create({ uploaded_by: driver.user_id, status: 'uploaded' })
        const pending = await Media.create({ uploaded_by: driver.user_id, status: 'pending' })
        const theirs = await Media.create({ uploaded_by: 9999, status: 'uploaded' })
        const inAYear = new Date(Date.now() + 365 * 86400000).toISOString()

        for (const media of [pending, theirs]) {
            const res = await call('POST', '/dispatch/me/documents', driver.user_id, { type: 'license', media_id: media.id, expires_at: inAYear })
            assert.equal(res.status, 422)
            assert.equal(errorOf(res), 'api.errors.dispatch.invalid_media')
        }
        const noDate = await call('POST', '/dispatch/me/documents', driver.user_id, { type: 'license', media_id: mine.id })
        assert.equal(noDate.status, 422)
        const unknown = await call('POST', '/dispatch/me/documents', driver.user_id, { type: 'passport', media_id: mine.id })
        assert.equal(unknown.status, 422)

        const res = await call('POST', '/dispatch/me/documents', driver.user_id, { type: 'insurance', media_id: mine.id, expires_at: inAYear })
        assert.equal(res.status, 201)
        assert.equal(res.body.data.approval, 'pending')
        assert.equal(res.body.data.vehicle_id, driver.active_vehicle_id)
    })

    it('warns once of a document about to expire, not of one already replaced', async () => {
        const driver = await makeDriver()
        const soon = new Date(Date.now() + 10 * 86400000)
        const license = await DriverDocument.findOne({ where: { driver_id: driver.id, type: 'license' } })
        await license.update({ expires_at: soon })
        const insurance = await DriverDocument.findOne({ where: { driver_id: driver.id, type: 'insurance' } })
        await insurance.update({ expires_at: soon })
        await DriverDocument.create({
            driver_id: driver.id,
            vehicle_id: insurance.vehicle_id,
            type: 'insurance',
            expires_at: new Date(Date.now() + 300 * 86400000),
            approval: 'approved',
        })

        assert.equal(await warnExpiringDocuments(), 1)
        assert.equal(await warnExpiringDocuments(), 0)
        await settle()
        const warned = notices.filter((n) => n.kind === 'document_expiring')
        assert.equal(warned.length, 1)
        assert.equal(warned[0].user_id, driver.user_id)
        assert.equal(warned[0].data?.type, 'license')
    })
})

describe('a mission, from the driver’s phone', () => {
    it('goes from the offer to the cash collected', async () => {
        const driver = await makeDriver({ status: DriverStatus.OFFLINE })
        const user = driver.user_id

        assert.equal((await call('PUT', '/dispatch/me/status', user, { status: 'available', app_version: '2.0.0' })).status, 200)
        assert.deepEqual((await call('POST', '/dispatch/me/location', user, north(PICKUP, 400))).body.data, { recorded: 1 })

        const mission = await makeMission()
        await tick()
        const me = await call('GET', '/dispatch/me', user)
        assert.equal(me.body.data.offer?.mission.id, mission.id)
        const offerId = me.body.data.offer.id

        const accepted = await call('POST', `/dispatch/offers/${offerId}/accept`, user)
        assert.equal(accepted.status, 200)
        assert.equal(accepted.body.data.status, S.EN_ROUTE_TO_PICKUP)
        assert.equal((await MissionOffer.findByPk(offerId)).status, OfferStatus.ACCEPTED)

        const tooFar = await call('POST', `/dispatch/missions/${mission.id}/arrived`, user, {})
        assert.equal(tooFar.status, 422)
        assert.equal(errorOf(tooFar), 'api.errors.dispatch.too_far')

        const atPickup = await call('POST', `/dispatch/missions/${mission.id}/arrived`, user, { location: north(PICKUP, 30) })
        assert.equal(atPickup.body.data.status, S.AT_PICKUP)
        assert.equal((await call('POST', `/dispatch/missions/${mission.id}/picked-up`, user, {})).body.data.status, S.EN_ROUTE_TO_DROPOFF)
        const atDropoff = await call('POST', `/dispatch/missions/${mission.id}/arrived`, user, { location: north(DROPOFF, 20) })
        assert.equal(atDropoff.body.data.status, S.AT_DROPOFF)
        const done = await call('POST', `/dispatch/missions/${mission.id}/complete`, user, {})
        assert.equal(done.status, 200)
        assert.equal(done.body.data.status, S.COMPLETED)

        const ledger = await call('GET', '/dispatch/me/ledger?limit=5', user)
        assert.equal(ledger.status, 200)
        assert.equal(ledger.body.data.lines.length, await DriverLedgerEntry.count())
        assert.ok(ledger.body.data.lines.length > 0)
        assert.equal(ledger.body.data.currency, 'XOF')

        const history = await call('GET', '/dispatch/missions?status=completed', user)
        assert.deepEqual(history.body.data.missions.map((m: any) => m.id), [mission.id])
    })

    it('sums the earnings by the driver’s day', async () => {
        const driver = await makeDriver({ status: DriverStatus.OFFLINE })
        const other = await makeDriver({ status: DriverStatus.OFFLINE })
        const sequelize = (etherial as any).database.sequelize
        const table = DriverLedgerEntry.getTableName()
        const line = async (driverId: number, type: string, amount: number, daysAgo: number) => {
            const row = await DriverLedgerEntry.create({ driver_id: driverId, type, amount, currency: 'XOF' })
            await sequelize.query(`UPDATE "${table}" SET created_at = :at WHERE id = :id`, {
                replacements: { at: new Date(Date.now() - daysAgo * 86_400_000), id: row.id },
            })
        }
        await line(driver.id, 'earning', 2000, 0)
        await line(driver.id, 'cash_collected', -3000, 0)
        await line(driver.id, 'earning', 1500, 1)
        await line(driver.id, 'earning', 9999, 40)
        await line(other.id, 'earning', 500, 0)

        const res = await call('GET', '/dispatch/me/earnings?days=3&tz=Africa/Dakar', driver.user_id)
        assert.equal(res.status, 200)
        const data = res.body.data
        const today = new Date().toISOString().slice(0, 10)
        const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
        assert.equal(data.timezone, 'Africa/Dakar')
        assert.deepEqual(data.today, { date: today, earning: 2000, missions: 1 })
        assert.deepEqual(
            data.days.map((d: any) => [d.earning, d.missions]),
            [[0, 0], [1500, 1], [2000, 1]]
        )
        assert.equal(data.days[1].date, yesterday)
        const sameMonth = yesterday.slice(0, 7) === today.slice(0, 7)
        assert.deepEqual(data.month, { month: today.slice(0, 7), earning: sameMonth ? 3500 : 2000, missions: sameMonth ? 2 : 1 })

        const fallback = await call('GET', '/dispatch/me/earnings?days=999&tz=Mars/Olympus', driver.user_id)
        assert.equal(fallback.body.data.timezone, 'UTC')
        assert.equal(fallback.body.data.days.length, 31)
        assert.equal((await call('GET', '/dispatch/me/earnings', 999_999)).status, 403)
    })

    it('keeps a driver to their own missions and offers', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 300) })
        const other = await makeDriver({ at: north(PICKUP, 5000) })
        const mission = await makeMission()
        await tick()
        const offer = await MissionOffer.findOne({ where: { mission_id: mission.id } })
        assert.equal(offer.driver_id, driver.id)

        assert.equal((await call('POST', `/dispatch/offers/${offer.id}/accept`, other.user_id)).status, 404)
        assert.equal((await call('GET', `/dispatch/missions/${mission.id}`, other.user_id)).status, 404)
        assert.equal((await call('POST', `/dispatch/missions/${mission.id}/start`, other.user_id, {})).status, 404)
        assert.equal((await call('GET', `/dispatch/missions/abc`, driver.user_id)).status, 404)

        const declined = await call('POST', `/dispatch/offers/${offer.id}/decline`, driver.user_id)
        assert.equal(declined.status, 200)
        assert.equal(declined.body.data.status, OfferStatus.DECLINED)
    })

    it('gives a mission back, and starts the search again', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 300) })
        const mission = await makeMission()
        await tick()
        const offer = await MissionOffer.findOne({ where: { mission_id: mission.id } })
        await call('POST', `/dispatch/offers/${offer.id}/accept`, driver.user_id)

        const res = await call('POST', `/dispatch/missions/${mission.id}/withdraw`, driver.user_id, { reason: 'flat tyre' })
        assert.equal(res.status, 200)
        assert.equal(res.body.data.status, S.SEARCHING)
        assert.equal((await driver.reload()).status, DriverStatus.AVAILABLE)
    })
})

describe('the Live Map', () => {
    it('is a page of the back-office, for the staff, its data from the leaf', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 300) })
        await makeMission()

        const admin = (etherial as any).eth_admin_leaf
        registerLiveMapPage(admin)
        registerLiveMapPage(admin)
        const page = pages.get('dispatch-live-map')
        assert.equal(page.component, 'dispatch-live-map')
        assert.equal(page.group, 'Dispatch')
        // Without roles, whoever may open the back-office (the admin's page endpoint asks the page).
        assert.equal(await page.canAccess({ id: 7 }), false)
        staff.add(7)
        assert.equal(await page.canAccess({ id: 7 }), true)

        // What `POST /admin/pages/dispatch-live-map/submit` answers in `data`.
        const data = await pageHandlers.get('dispatch-live-map')!({}, { user: { id: 7 } })
        const spot = data.drivers.find((d: any) => d.id === driver.id)
        assert.equal(spot.fresh, true)
        assert.equal(spot.vehicle_type, 'car')
        assert.ok(Math.abs(spot.position.lat - north(PICKUP, 300).lat) < 1e-6)
        assert.equal(data.missions.length, 1)
        assert.equal(data.missions[0].status, S.SEARCHING)
    })
})
