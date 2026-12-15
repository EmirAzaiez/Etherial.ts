import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'

import {
    acceptOffer,
    actors,
    cancelMission,
    createMission,
    declineOffer,
    DriverStatus,
    ledger,
    LedgerEntryType,
    MissionStatus as S,
    OfferStatus,
    recordLocation,
    transition,
} from 'etherial/leafs/ETHDispatchLeaf/app'

import {
    DriverLedgerEntry,
    DROPOFF,
    events,
    makeDriver,
    makeMission,
    Mission,
    MissionOffer,
    MissionRoutePoint,
    MissionStatusHistory,
    north,
    notices,
    offer,
    PICKUP,
    placeDriver,
    rejectsWith,
    reset,
    settle,
    setup,
    teardown,
    withSlowMissionReads,
} from './harness.js'

before(setup)
after(teardown)

const statuses = async (missionId: number) =>
    (await MissionStatusHistory.findAll({ where: { mission_id: missionId }, order: [['id', 'ASC']] })).map((h: any) => h.to_status)

const ledgerOf = async (driverId: number) =>
    (await DriverLedgerEntry.findAll({ where: { driver_id: driverId }, order: [['id', 'ASC']] })).map((e: any) => [e.type, e.amount])

/** Takes a mission to the driver as the dispatch task would: an offer, accepted. */
async function accepted(mission: any, driver: any) {
    const sent = await offer(mission, driver)
    return acceptOffer(sent.id, driver.id)
}

describe('a ride (VTC): no stop at the dropoff', () => {
    beforeEach(() => reset({ arrival: { dropoff: false } }))

    it('goes from the request to the payment, the ledger written once', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 900) })
        const mission = await makeMission()
        assert.equal(mission.status, S.SEARCHING)
        assert.equal(mission.currency, 'XOF')
        assert.ok(mission.search_started_at)

        await accepted(mission, driver)
        await mission.reload()
        assert.equal(mission.status, S.EN_ROUTE_TO_PICKUP)
        assert.equal(mission.driver_id, driver.id)
        assert.equal((await driver.reload()).status, DriverStatus.ON_MISSION)

        // On the way: the positions go to the trace and to the customer; one
        // kept from before the acceptance stays out of the trace.
        await recordLocation(driver.id, [
            { ...north(PICKUP, 400), recorded_at: new Date(Date.now() - 60000) },
            { ...north(PICKUP, 60) },
        ])
        assert.equal(await MissionRoutePoint.count({ where: { mission_id: mission.id } }), 1)
        assert.ok(events.some((e) => e.event === 'dispatch:driver_location' && e.user_id === 1000))

        await transition(mission, S.AT_PICKUP, { actor: actors.driver(driver.id) })
        await transition(mission, S.EN_ROUTE_TO_DROPOFF, { actor: actors.driver(driver.id) })
        await transition(mission, S.COMPLETED, { actor: actors.driver(driver.id) })
        await mission.reload()

        assert.equal(mission.status, S.COMPLETED)
        for (const column of ['accepted_at', 'arrived_at_pickup_at', 'picked_up_at', 'completed_at']) {
            assert.ok(mission[column], column)
        }
        assert.deepEqual(await statuses(mission.id), [S.SEARCHING, S.EN_ROUTE_TO_PICKUP, S.AT_PICKUP, S.EN_ROUTE_TO_DROPOFF, S.COMPLETED])
        assert.deepEqual(await ledgerOf(driver.id), [
            [LedgerEntryType.CASH_COLLECTED, -2500],
            [LedgerEntryType.EARNING, 2000],
        ])
        // The driver owes the platform its share: 500.
        assert.equal(await ledger.balance(driver.id), -500)
        assert.equal((await driver.reload()).status, DriverStatus.AVAILABLE)

        await settle()
        const kinds = notices.map((n) => `${n.kind}>${n.to}`)
        assert.deepEqual(kinds, ['accepted>client', 'at_pickup>client', 'picked_up>client', 'completed>client', 'completed>driver'])
        assert.ok(notices.every((n) => n.user_id === (n.to === 'client' ? 1000 : driver.user_id)))
    })

    it('writes the ledger once, even when completed twice at the same time', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 50) })
        const mission = await makeMission()
        await accepted(mission, driver)
        await transition(mission, S.AT_PICKUP, { actor: actors.driver(driver.id) })
        await transition(mission, S.EN_ROUTE_TO_DROPOFF, { actor: actors.driver(driver.id) })

        const results = await withSlowMissionReads(() =>
            Promise.allSettled([
                transition(mission.id, S.COMPLETED, { actor: actors.driver(driver.id) }),
                transition(mission.id, S.COMPLETED, { actor: actors.driver(driver.id) }),
            ])
        )
        assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected'])
        const refused: any = results.find((r) => r.status === 'rejected')
        assert.equal(refused.reason.key, 'invalid_transition')
        assert.equal(refused.reason.details.code, 'same_status')
        assert.equal(await DriverLedgerEntry.count({ where: { mission_id: mission.id } }), 2)

        // And the index holds if the code ever tried again.
        await rejectsWith(ledger.add(driver.id, { type: LedgerEntryType.EARNING, amount: 2000, mission_id: mission.id }), 'ledger_duplicate', 409)
    })
})

describe('a delivery: pays at the pickup, stops at the dropoff', () => {
    beforeEach(() => reset())

    it('goes through at_dropoff and writes the three lines', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 30), vehicleType: 'moto' })
        const mission = await makeMission({ vehicle_type: 'moto', cash_to_pay: 8000, cash_to_collect: 9500, driver_earning: 1200 })
        await accepted(mission, driver)
        await transition(mission, S.AT_PICKUP, { actor: actors.driver(driver.id) })
        await transition(mission, S.EN_ROUTE_TO_DROPOFF, { actor: actors.driver(driver.id) })

        await rejectsWith(transition(mission, S.COMPLETED, { actor: actors.driver(driver.id) }), 'invalid_transition', 409)
        // Still near the pickup: not at the dropoff.
        await rejectsWith(transition(mission, S.AT_DROPOFF, { actor: actors.driver(driver.id) }), 'too_far', 422)

        await recordLocation(driver.id, north(DROPOFF, 80))
        await transition(mission, S.AT_DROPOFF, { actor: actors.driver(driver.id) })
        await transition(mission, S.COMPLETED, { actor: actors.driver(driver.id) })

        assert.deepEqual(await ledgerOf(driver.id), [
            [LedgerEntryType.CASH_PAID_OUT, 8000],
            [LedgerEntryType.CASH_COLLECTED, -9500],
            [LedgerEntryType.EARNING, 1200],
        ])
        assert.equal(await ledger.balance(driver.id), -300)
    })
})

describe('offers', () => {
    beforeEach(() => reset())

    it('gives the mission to one of two drivers accepting at once', async () => {
        const first = await makeDriver({ at: north(PICKUP, 300) })
        const second = await makeDriver({ at: north(PICKUP, 500) })
        const mission = await makeMission()
        const offers = [await offer(mission, first), await offer(mission, second)]

        const results = await withSlowMissionReads(() =>
            Promise.allSettled([acceptOffer(offers[0].id, first.id), acceptOffer(offers[1].id, second.id)])
        )
        const won = results.filter((r) => r.status === 'fulfilled')
        const lost: any[] = results.filter((r) => r.status === 'rejected')
        assert.equal(won.length, 1)
        assert.equal(lost.length, 1)
        assert.equal(lost[0].reason.key, 'mission_taken')
        assert.equal(lost[0].reason.status, 409)

        await mission.reload()
        const winner = mission.driver_id === first.id ? first : second
        const loser = winner === first ? second : first
        assert.equal((await winner.reload()).status, DriverStatus.ON_MISSION)
        assert.equal((await loser.reload()).status, DriverStatus.AVAILABLE)
        const byDriver = Object.fromEntries((await MissionOffer.findAll()).map((o: any) => [o.driver_id, o.status]))
        assert.equal(byDriver[winner.id], OfferStatus.ACCEPTED)
        assert.equal(byDriver[loser.id], OfferStatus.CLOSED)
    })

    it('refuses an expired offer with a 410', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 300) })
        const mission = await makeMission()
        const late = await offer(mission, driver, -1)
        await rejectsWith(acceptOffer(late.id, driver.id), 'offer_expired', 410)
        assert.equal((await mission.reload()).status, S.SEARCHING)
        assert.equal((await driver.reload()).status, DriverStatus.AVAILABLE)
    })

    it("refuses another driver's offer, and an offer once the mission is cancelled", async () => {
        const driver = await makeDriver({ at: north(PICKUP, 300) })
        const other = await makeDriver()
        const mission = await makeMission()
        const sent = await offer(mission, driver)
        await rejectsWith(acceptOffer(sent.id, other.id), 'offer_not_found', 404)

        await cancelMission(mission, { by: actors.client(1000) })
        assert.equal((await sent.reload()).status, OfferStatus.CLOSED)
        await rejectsWith(acceptOffer(sent.id, driver.id), 'mission_cancelled', 409)
    })

    it('declines an offer', async () => {
        const driver = await makeDriver()
        const mission = await makeMission()
        const sent = await offer(mission, driver)
        await declineOffer(sent.id, driver.id)
        assert.equal((await sent.reload()).status, OfferStatus.DECLINED)
        await rejectsWith(acceptOffer(sent.id, driver.id), 'invalid_transition', 409)
    })
})

describe('arrivals, withdrawals, cancellations', () => {
    beforeEach(() => reset())

    it('refuses an arrival from far away, or from an old position', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 2000) })
        const mission = await makeMission()
        await accepted(mission, driver)
        const err = await rejectsWith(transition(mission, S.AT_PICKUP, { actor: actors.driver(driver.id) }), 'too_far', 422)
        assert.ok(Math.abs(err.details.meters - 2000) < 20, `${err.details.meters} m`)

        await placeDriver(driver.id, north(PICKUP, 20), new Date(Date.now() - 120000))
        await rejectsWith(transition(mission, S.AT_PICKUP, { actor: actors.driver(driver.id) }), 'location_stale', 422)
        assert.equal((await mission.reload()).status, S.EN_ROUTE_TO_PICKUP)
    })

    it('puts a mission back to searching when its driver withdraws', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 300) })
        const mission = await makeMission()
        await accepted(mission, driver)
        await transition(mission, S.SEARCHING, { actor: actors.driver(driver.id), reason: 'flat_tyre' })
        await mission.reload()

        assert.equal(mission.status, S.SEARCHING)
        assert.equal(mission.driver_id, null)
        assert.equal(mission.accepted_at, null)
        assert.equal((await driver.reload()).status, DriverStatus.AVAILABLE)
        const last: any = await MissionStatusHistory.findOne({ where: { mission_id: mission.id }, order: [['id', 'DESC']] })
        assert.equal(last.driver_id, driver.id)
        assert.equal(last.reason, 'flat_tyre')
        await settle()
        assert.deepEqual(notices.slice(-1).map((n) => `${n.kind}>${n.to}`), ['driver_withdrew>client'])
    })

    it("lets the driver cancel a no-show once the wait is over, and frees them", async () => {
        const driver = await makeDriver({ at: north(PICKUP, 20) })
        const mission = await makeMission()
        await accepted(mission, driver)
        await transition(mission, S.AT_PICKUP, { actor: actors.driver(driver.id) })

        await rejectsWith(cancelMission(mission, { by: actors.driver(driver.id), reason: 'no_show' }), 'invalid_transition', 409)
        const later = new Date(Date.now() + 6 * 60000)
        await cancelMission(mission, { by: actors.driver(driver.id), reason: 'no_show', now: later })
        await mission.reload()
        assert.equal(mission.status, S.CANCELLED)
        assert.equal(mission.cancelled_by, 'driver')
        assert.equal(mission.cancel_reason, 'no_show')
        assert.equal((await driver.reload()).status, DriverStatus.AVAILABLE)
        assert.equal(await DriverLedgerEntry.count(), 0)
    })

    it('keeps a driver to one mission in progress, down to the base', async () => {
        const driver = await makeDriver()
        const one = await makeMission()
        const two = await makeMission()
        await one.update({ status: S.EN_ROUTE_TO_PICKUP, driver_id: driver.id })
        await assert.rejects(two.update({ status: S.AT_PICKUP, driver_id: driver.id }), (err: any) => {
            assert.equal(err.parent?.constraint, 'missions_one_active_per_driver')
            return true
        })
    })
})

describe('onTransition', () => {
    it("receives the move's notices in its transaction, the same ones notify gets after the commit", async () => {
        const seen: { notices: any[]; inTransaction: boolean }[] = []
        await reset({
            onTransition: async (change) => {
                const row: any = await Mission.findByPk(change.mission.id, { transaction: change.transaction })
                seen.push({ notices: change.notices, inTransaction: row.status === change.to })
            },
        })
        const driver = await makeDriver({ at: north(PICKUP, 300) })
        const mission = await makeMission()
        await accepted(mission, driver)
        await cancelMission(mission, { by: actors.client(1000), reason: 'changed_mind' })
        await settle()

        // The creation, the acceptance, the cancellation by the customer: only their driver is told.
        assert.deepEqual(seen.map((s) => s.notices.map((n) => `${n.kind}>${n.to}`)), [[], ['accepted>client'], ['cancelled>driver']])
        assert.ok(seen.every((s) => s.inTransaction))
        const cancelled = seen[2].notices[0]
        assert.equal(cancelled.user_id, driver.user_id)
        assert.deepEqual(cancelled.transition, { from: S.EN_ROUTE_TO_PICKUP, to: S.CANCELLED, actor: 'client' })
        assert.deepEqual(
            notices.filter((n) => n.transition).map((n) => `${n.kind}>${n.to}:${n.user_id}`),
            [`accepted>client:1000`, `cancelled>driver:${driver.user_id}`]
        )
    })

    it('cancels the move when it throws: nothing written, nobody told', async () => {
        await reset({
            onTransition: (change) => {
                if (change.to === S.CANCELLED) throw new Error('outbox down')
            },
        })
        const mission = await makeMission()
        await assert.rejects(cancelMission(mission, { by: actors.client(1000) }), /outbox down/)
        await settle()
        assert.equal((await mission.reload()).status, S.SEARCHING)
        assert.deepEqual(await statuses(mission.id), [S.SEARCHING])
        assert.equal(notices.length, 0)
    })
})

describe('creating a mission', () => {
    beforeEach(() => reset())

    it('refuses what the leaf cannot carry', async () => {
        await rejectsWith(makeMission({ pickup: { lat: 120, lng: 0 } }), 'invalid_point', 422)
        await rejectsWith(makeMission({ vehicle_type: 'bus' }), 'invalid_mission', 422)
        await rejectsWith(makeMission({ cash_to_collect: 12.5 }), 'invalid_mission', 422)
        await rejectsWith(makeMission({ scheduled_at: new Date(Date.now() - 1000) }), 'invalid_mission', 422)
        assert.equal(await Mission.count(), 0)
    })

    it('schedules a mission for later, and ignores the columns the leaf writes', async () => {
        const at = new Date(Date.now() + 3 * 3600000)
        const mission = await createMission({ user_id: 1000, pickup: PICKUP, dropoff: DROPOFF, scheduled_at: at, status: S.COMPLETED, driver_id: 4 } as any)
        assert.equal(mission.status, S.SCHEDULED)
        assert.equal(mission.driver_id, null)
        assert.equal(mission.search_started_at, null)
        assert.equal(new Date(mission.scheduled_at).getTime(), at.getTime())
        assert.deepEqual(await statuses(mission.id), [S.SCHEDULED])
    })
})
