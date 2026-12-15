import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'

import {
    acceptOffer,
    actors,
    availabilityProblems,
    DocumentApproval,
    DriverStatus,
    ledger,
    LedgerEntryType,
    MissionStatus as S,
    OfferStatus,
    recordLocation,
    setDriverStatus,
    transition,
} from 'etherial/leafs/ETHDispatchLeaf/app'

import {
    Driver,
    DriverDocument,
    DriverLocation,
    events,
    makeDriver,
    makeMission,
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

before(setup)
after(teardown)

const codes = (err: any) => err.details.reasons.map((r: any) => (r.data?.key ? `${r.code}:${r.data.key}` : r.code))

describe('going online', () => {
    beforeEach(() => reset())

    it('gives every reason at once', async () => {
        const driver = await makeDriver({ approved: false, vehicle: false, documents: false, status: DriverStatus.OFFLINE })
        const err = await rejectsWith(setDriverStatus(driver.id, 'available'), 'cannot_go_online', 422)
        assert.deepEqual(codes(err), ['not_approved', 'no_vehicle', 'document_missing:license', 'document_missing:insurance'])
        assert.equal((await driver.reload()).status, DriverStatus.OFFLINE)
    })

    it('tells an expired document from one waiting for approval', async () => {
        const driver = await makeDriver({ status: DriverStatus.OFFLINE })
        await DriverDocument.update({ expires_at: new Date(Date.now() - 86400000) }, { where: { driver_id: driver.id, type: 'license' } })
        await DriverDocument.update({ approval: DocumentApproval.PENDING }, { where: { driver_id: driver.id, type: 'insurance' } })
        const err = await rejectsWith(setDriverStatus(driver.id, 'available'), 'cannot_go_online', 422)
        assert.deepEqual(codes(err), ['document_expired:license', 'document_pending:insurance'])
    })

    it("asks the project too (an app too old)", async () => {
        await reset({ canGoOnline: (_driver, { appVersion }) => (appVersion === '1.0.0' ? 'Update the app' : null) })
        const driver = await makeDriver({ status: DriverStatus.OFFLINE })
        const err = await rejectsWith(setDriverStatus(driver.id, 'available', { appVersion: '1.0.0' }), 'cannot_go_online', 422)
        assert.deepEqual(err.details.reasons, [{ code: 'project', message: 'Update the app' }])
        await setDriverStatus(driver.id, 'available', { appVersion: '2.3.0' })
        assert.equal((await driver.reload()).app_version, '2.3.0')
    })

    it('closes the pending offers on going offline, and refuses during a mission', async () => {
        const driver = await makeDriver()
        const mission = await makeMission()
        const sent = await offer(mission, driver)
        await setDriverStatus(driver.id, 'offline')
        assert.equal((await sent.reload()).status, OfferStatus.CLOSED)
        assert.ok(events.some((e) => e.event === 'dispatch:offer_closed' && e.user_id === driver.user_id))

        const busy = await makeDriver({ at: north(PICKUP, 100) })
        await acceptOffer((await offer(mission, busy)).id, busy.id)
        await rejectsWith(setDriverStatus(busy.id, 'offline'), 'on_mission', 409)
    })
})

describe('the debt limit', () => {
    beforeEach(() => reset({ ledger: { debtLimit: 1000 }, arrival: { dropoff: false } }))

    it('sends the driver offline after the mission that crosses it, until they settle', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 40) })
        const mission = await makeMission({ cash_to_collect: 2500, driver_earning: 0 })
        await acceptOffer((await offer(mission, driver)).id, driver.id)
        await transition(mission, S.AT_PICKUP, { actor: actors.driver(driver.id) })
        await transition(mission, S.EN_ROUTE_TO_DROPOFF, { actor: actors.driver(driver.id) })
        await transition(mission, S.COMPLETED, { actor: actors.driver(driver.id) })

        assert.equal(await ledger.balance(driver.id), -2500)
        assert.equal((await driver.reload()).status, DriverStatus.OFFLINE)
        await settle()
        const debt = notices.find((n) => n.kind === 'debt_limit_reached')
        assert.equal(debt?.user_id, driver.user_id)
        assert.deepEqual(debt?.data, { balance: -2500, limit: 1000 })

        const err = await rejectsWith(setDriverStatus(driver.id, 'available'), 'cannot_go_online', 422)
        assert.deepEqual(codes(err), ['debt_limit'])

        await ledger.add(driver.id, { type: LedgerEntryType.SETTLEMENT, amount: 2000, created_by: 1 })
        assert.deepEqual(await availabilityProblems(await driver.reload()), [])
        await setDriverStatus(driver.id, 'available')
    })

    it('reads a limit given as a function at each check, and applies none when it fails', async () => {
        let limit: number | null = 1000
        let broken = false
        await reset({
            ledger: {
                debtLimit: async () => {
                    if (broken) throw new Error('settings table down')
                    return limit
                },
            },
            arrival: { dropoff: false },
        })
        const driver = await makeDriver()
        await ledger.add(driver.id, { type: LedgerEntryType.ADJUSTMENT, amount: -1500, note: 'cash', created_by: 1 })
        assert.deepEqual((await availabilityProblems(driver)).map((p) => p.code), ['debt_limit'])

        limit = 2000
        assert.deepEqual(await availabilityProblems(driver), [])
        limit = null
        assert.deepEqual(await availabilityProblems(driver), [])
        limit = 1000
        broken = true
        assert.deepEqual(await availabilityProblems(driver), [])
    })

    it('refuses a wrong amount, and an adjustment without a note', async () => {
        const driver = await makeDriver()
        await rejectsWith(ledger.add(driver.id, { type: LedgerEntryType.SETTLEMENT, amount: -500 }), 'invalid_amount', 422)
        await rejectsWith(ledger.add(driver.id, { type: LedgerEntryType.EARNING, amount: 10.5 }), 'invalid_amount', 422)
        await rejectsWith(ledger.add(driver.id, { type: LedgerEntryType.ADJUSTMENT, amount: 300 }), 'note_required', 422)
        await ledger.add(driver.id, { type: LedgerEntryType.ADJUSTMENT, amount: -300, note: 'Casque perdu' })
        assert.equal(await ledger.balance(driver.id), -300)
    })
})

describe('positions', () => {
    beforeEach(() => reset())

    it("drops an offline driver's positions", async () => {
        const driver = await makeDriver({ status: DriverStatus.OFFLINE })
        assert.deepEqual(await recordLocation(driver.id, PICKUP), { recorded: 0 })
        assert.equal(await DriverLocation.count(), 0)
    })

    it('keeps the latest position, whatever order they arrive in', async () => {
        const driver = await makeDriver()
        await recordLocation(driver.id, north(PICKUP, 100))
        await recordLocation(driver.id, { ...north(PICKUP, 900), recorded_at: new Date(Date.now() - 30000) })
        const location: any = await DriverLocation.findByPk(driver.id)
        assert.ok(Math.abs(location.position.coordinates[1] - north(PICKUP, 100).lat) < 1e-9)
        await rejectsWith(recordLocation(driver.id, { lat: 'x', lng: 2 } as any), 'invalid_point', 422)
        await rejectsWith(recordLocation(999, PICKUP), 'driver_not_found', 404)
        assert.equal(await Driver.count(), 1)
    })
})
