import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'

import {
    acceptOffer,
    assignDriver,
    declineOffer,
    DriverStatus,
    MissionStatus as S,
    nearbyDrivers,
    OfferStatus,
    onScheduledSearch,
    setDriverStatus,
    tick,
    transition,
    actors,
} from 'etherial/leafs/ETHDispatchLeaf/app'

import {
    Driver,
    events,
    makeDriver,
    makeMission,
    Mission,
    MissionOffer,
    MissionStatusHistory,
    north,
    notices,
    PICKUP,
    placeDriver,
    reset,
    settle,
    setup,
    teardown,
    configure,
} from './harness.js'

before(setup)
after(teardown)

/** The task's clock, `seconds` from now. */
const at = (seconds: number) => new Date(Date.now() + seconds * 1000)

const offersOf = (mission: any) => MissionOffer.findAll({ where: { mission_id: mission.id }, order: [['id', 'ASC']] })
const pendingFor = async (mission: any) => (await offersOf(mission)).filter((o: any) => o.status === OfferStatus.PENDING).map((o: any) => o.driver_id)

describe('the search', () => {
    beforeEach(() => reset())

    it('offers the mission to the nearest driver, by socket and by notify', async () => {
        const far = await makeDriver({ at: north(PICKUP, 2500) })
        const near = await makeDriver({ at: north(PICKUP, 400) })
        const mission = await makeMission()

        const result = await tick()
        await settle()

        assert.equal(result.offered, 1)
        assert.deepEqual(await pendingFor(mission), [near.id])
        const [sent] = await offersOf(mission)
        assert.ok(Math.abs(sent.distance_meters - 400) < 5)
        assert.ok(new Date(sent.expires_at).getTime() > Date.now() + 10000)

        const socket = events.find((e) => e.event === 'dispatch:offer')
        assert.equal(socket?.user_id, near.user_id)
        assert.equal(socket?.data.mission.id, mission.id)
        assert.deepEqual(socket?.data.mission.pickup, PICKUP)
        assert.ok(notices.some((n) => n.kind === 'offer' && n.user_id === near.user_id && n.offer.id === sent.id))
        assert.ok(!events.some((e) => e.user_id === far.user_id))

        // One offer at a time: the next turn offers nothing more.
        assert.equal((await tick()).offered, 0)
    })

    it('leaves out the drivers who cannot take it', async () => {
        await makeDriver({ status: DriverStatus.OFFLINE, at: north(PICKUP, 100) })
        await makeDriver({ vehicleType: 'moto', at: north(PICKUP, 150) })
        const stale = await makeDriver()
        await placeDriver(stale.id, north(PICKUP, 200), new Date(Date.now() - 60000))
        await makeDriver({ at: north(PICKUP, 7000) })
        const unapproved = await makeDriver({ at: north(PICKUP, 250) })
        await unapproved.update({ approval: 'suspended' })
        const busy = await makeDriver({ at: north(PICKUP, 300) })
        const other = await makeMission({ user_id: 1001, pickup: north(PICKUP, 300) })
        await tick()
        assert.deepEqual(await pendingFor(other), [busy.id])

        const good = await makeDriver({ at: north(PICKUP, 3000) })
        const mission = await makeMission()
        await tick()
        assert.deepEqual(await pendingFor(mission), [good.id])
    })

    it('goes to the next driver after a decline, and never back to the one who said no', async () => {
        const first = await makeDriver({ at: north(PICKUP, 300) })
        const second = await makeDriver({ at: north(PICKUP, 900) })
        const mission = await makeMission()

        await tick()
        const [offered] = await offersOf(mission)
        await declineOffer(offered.id, first.id)
        await tick()
        assert.deepEqual(await pendingFor(mission), [second.id])

        const [, secondOffer] = await offersOf(mission)
        await declineOffer(secondOffer.id, second.id)
        await tick()
        assert.deepEqual(await pendingFor(mission), [])
        assert.equal((await mission.reload()).status, S.SEARCHING)
    })

    it('expires an unanswered offer and moves on', async () => {
        const first = await makeDriver({ at: north(PICKUP, 300) })
        const second = await makeDriver({ at: north(PICKUP, 900) })
        const mission = await makeMission()
        await tick()

        const result = await tick({ now: at(13) })
        await settle()

        const offers = await offersOf(mission)
        assert.equal(result.expired, 1)
        assert.deepEqual(
            offers.map((o: any) => [o.driver_id, o.status]),
            [
                [first.id, OfferStatus.EXPIRED],
                [second.id, OfferStatus.PENDING],
            ]
        )
        const closed = events.find((e) => e.event === 'dispatch:offer_closed')
        assert.equal(closed?.user_id, first.user_id)
        assert.equal(closed?.data.status, OfferStatus.EXPIRED)
    })

    it('offers to several drivers at once with parallel, and closes the others on acceptance', async () => {
        await reset({ search: { parallel: 2 } })
        const a = await makeDriver({ at: north(PICKUP, 300) })
        const b = await makeDriver({ at: north(PICKUP, 600) })
        const c = await makeDriver({ at: north(PICKUP, 900) })
        const mission = await makeMission()

        await tick()
        assert.deepEqual((await pendingFor(mission)).sort(), [a.id, b.id].sort())

        const offerB = (await offersOf(mission)).find((o: any) => o.driver_id === b.id)
        await acceptOffer(offerB.id, b.id)
        await settle()

        const offers = await offersOf(mission)
        assert.equal(offers.find((o: any) => o.driver_id === a.id).status, OfferStatus.CLOSED)
        assert.equal(offers.find((o: any) => o.driver_id === b.id).status, OfferStatus.ACCEPTED)
        assert.ok(events.some((e) => e.event === 'dispatch:offer_closed' && e.user_id === a.user_id))
        assert.equal((await tick()).offered, 0)
        assert.ok(!offers.some((o: any) => o.driver_id === c.id))
    })

    it('offers the mission to a driver who goes available during the search', async () => {
        const mission = await makeMission()
        assert.equal((await tick()).offered, 0)
        assert.equal((await mission.reload()).status, S.SEARCHING)

        const late = await makeDriver({ at: north(PICKUP, 500) })
        await tick({ now: at(20) })
        assert.deepEqual(await pendingFor(mission), [late.id])
    })
})

describe('the end of a search', () => {
    beforeEach(() => reset())

    it('puts a search past timeoutSeconds in no_driver, and tells the customer', async () => {
        const mission = await makeMission()
        await tick({ now: at(30) })
        assert.equal((await mission.reload()).status, S.SEARCHING)

        const result = await tick({ now: at(61) })
        await settle()
        assert.equal(result.noDriver, 1)
        assert.equal((await mission.reload()).status, S.NO_DRIVER)
        const last = await MissionStatusHistory.findOne({ where: { mission_id: mission.id }, order: [['id', 'DESC']] })
        assert.equal(last.actor, 'system')
        assert.ok(notices.some((n) => n.kind === 'no_driver' && n.user_id === mission.user_id))

        // The customer starts it again: a new clock, a new search.
        await transition(mission, S.SEARCHING, { actor: actors.client(mission.user_id) })
        const driver = await makeDriver({ at: north(PICKUP, 500) })
        await tick()
        assert.deepEqual(await pendingFor(mission), [driver.id])
    })

    it('asks again, in a new search, the drivers who let the last one pass', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 500) })
        const mission = await makeMission()
        await tick()
        assert.deepEqual(await pendingFor(mission), [driver.id])

        // Within a search, an offer let pass is not made again.
        await tick({ now: at(13) })
        assert.deepEqual(await pendingFor(mission), [])
        await tick({ now: at(61) })
        assert.equal((await mission.reload()).status, S.NO_DRIVER)

        await transition(mission, S.SEARCHING, { actor: actors.client(mission.user_id) })
        await placeDriver(driver.id, north(PICKUP, 500))
        await tick()
        assert.deepEqual(await pendingFor(mission), [driver.id])
        assert.equal((await offersOf(mission)).length, 2)
    })

    it('lets a driver finish reading an offer made before the end', async () => {
        const driver = await makeDriver()
        // Its position, fresh at the task's clock.
        await placeDriver(driver.id, north(PICKUP, 500), at(55))
        const mission = await makeMission()
        await tick({ now: at(55) })
        assert.deepEqual(await pendingFor(mission), [driver.id])

        await tick({ now: at(61) })
        assert.equal((await mission.reload()).status, S.SEARCHING)

        await tick({ now: at(68) })
        assert.equal((await mission.reload()).status, S.NO_DRIVER)
        const [offered] = await offersOf(mission)
        assert.equal(offered.status, OfferStatus.EXPIRED)
    })

    it('goes on after a restart: everything it needs is in the base', async () => {
        const first = await makeDriver({ at: north(PICKUP, 300) })
        const second = await makeDriver({ at: north(PICKUP, 900) })
        const mission = await makeMission()
        await tick()
        assert.deepEqual(await pendingFor(mission), [first.id])

        // A new process: a new leaf, nothing in memory.
        configure()
        await tick({ now: at(13) })
        assert.deepEqual(await pendingFor(mission), [second.id])
        await tick({ now: at(61 + 13) })
        assert.equal((await mission.reload()).status, S.NO_DRIVER)
    })
})

describe('scheduled missions', () => {
    beforeEach(() => reset())

    it('starts the search searchBeforeMinutes before, unless a driver is assigned', async () => {
        const told: number[] = []
        onScheduledSearch((m) => told.push(m.id))
        const in30 = new Date(Date.now() + 30 * 60000)
        const open = await makeMission({ scheduled_at: in30 })
        const assigned = await makeMission({ user_id: 1001, scheduled_at: in30 })
        const driver = await makeDriver({ status: DriverStatus.OFFLINE })
        await assignDriver(assigned, driver.id)

        assert.equal((await tick({ now: at(5 * 60) })).started, 0)
        assert.equal((await open.reload()).status, S.SCHEDULED)

        const result = await tick({ now: at(11 * 60) })
        await settle()
        assert.equal(result.started, 1)
        const started = await open.reload()
        assert.equal(started.status, S.SEARCHING)
        assert.ok(started.search_started_at)
        assert.equal((await assigned.reload()).status, S.SCHEDULED)
        assert.deepEqual(told, [open.id])
        const last = await MissionStatusHistory.findOne({ where: { mission_id: open.id }, order: [['id', 'DESC']] })
        assert.deepEqual([last.from_status, last.to_status, last.actor], [S.SCHEDULED, S.SEARCHING, 'system'])
    })
})

describe('silent drivers', () => {
    beforeEach(() => reset())

    it('puts an available driver silent for offlineAfterMinutes offline, and tells them', async () => {
        const silent = await makeDriver()
        await placeDriver(silent.id, PICKUP, new Date(Date.now() - 6 * 60000))
        await silent.update({ status_changed_at: new Date(Date.now() - 10 * 60000) })
        // Back online a moment ago with an old position: not silent yet.
        const back = await makeDriver()
        await placeDriver(back.id, PICKUP, new Date(Date.now() - 60 * 60000))
        await back.update({ status_changed_at: new Date() })
        const talking = await makeDriver({ at: PICKUP })

        const result = await tick()
        await settle()
        assert.equal(result.offline, 1)
        assert.equal((await silent.reload()).status, DriverStatus.OFFLINE)
        assert.equal((await back.reload()).status, DriverStatus.AVAILABLE)
        assert.equal((await talking.reload()).status, DriverStatus.AVAILABLE)
        const told = events.find((e) => e.event === 'dispatch:driver')
        assert.equal(told?.user_id, silent.user_id)
        assert.equal(told?.data.status, DriverStatus.OFFLINE)
    })

    it('never touches a driver on a mission', async () => {
        const driver = await makeDriver({ at: PICKUP })
        const mission = await makeMission()
        await tick()
        const [offered] = await offersOf(mission)
        await acceptOffer(offered.id, driver.id)
        await placeDriver(driver.id, PICKUP, new Date(Date.now() - 30 * 60000))
        await tick({ now: at(10 * 60) })
        assert.equal((await Driver.findByPk(driver.id)).status, DriverStatus.ON_MISSION)
    })
})

describe("the project's say", () => {
    it('keeps out who canReceive refuses, and follows rank', async () => {
        await reset({
            canReceive: (driver) => driver.app_version !== 'old',
            // The farthest first: what a project ranking by real travel time may give.
            rank: (candidates) => [...candidates].sort((x, y) => y.distance_meters - x.distance_meters),
        })
        const refused = await makeDriver({ at: north(PICKUP, 100) })
        await refused.update({ app_version: 'old' })
        const near = await makeDriver({ at: north(PICKUP, 300) })
        const far = await makeDriver({ at: north(PICKUP, 2000) })
        const mission = await makeMission()
        await tick()
        assert.deepEqual(await pendingFor(mission), [far.id])
        assert.ok(near.id)
    })

    it('keeps the hiddenFields from each audience', async () => {
        await reset({ hiddenFields: { client: ['driver_earning'], offer: ['pickup_note'] } })
        const driver = await makeDriver({ at: north(PICKUP, 200) })
        const mission = await makeMission({ pickup_note: 'Appeler au 77 000 00 00' })
        await settle()
        const created = events.find((e) => e.event === 'dispatch:mission' && e.user_id === 1000)
        assert.ok(created, 'the customer is told')
        assert.equal(created.data.driver_earning, undefined, 'the customer never sees the driver’s earning')
        assert.equal(created.data.cash_to_collect, 2500)

        await tick()
        await settle()
        const offered = events.find((e) => e.event === 'dispatch:offer' && e.user_id === driver.user_id)
        assert.ok(offered, 'the driver is offered the mission')
        assert.equal(offered.data.mission.pickup_note, undefined, 'an offered driver doesn’t see it')
        assert.equal(offered.data.mission.driver_earning, 2000, 'the driver sees what they earn')

        const [row] = await offersOf(mission)
        await acceptOffer(row.id, driver.id)
        await settle()
        const mine = events.filter((e) => e.event === 'dispatch:mission' && e.user_id === driver.user_id).pop()
        assert.equal(mine?.data.pickup_note, 'Appeler au 77 000 00 00', 'the mission is theirs: they see it')
        const customer = events.filter((e) => e.event === 'dispatch:mission' && e.user_id === 1000).pop()
        assert.equal(customer?.data.driver_earning, undefined)
    })
})

describe('the drivers around a point', () => {
    beforeEach(() => reset())

    it('shows the available drivers, rounded, without who they are', async () => {
        await makeDriver({ at: north(PICKUP, 300) })
        await makeDriver({ vehicleType: 'moto', at: north(PICKUP, 600) })
        await makeDriver({ status: DriverStatus.OFFLINE, at: north(PICKUP, 100) })
        await makeDriver({ at: north(PICKUP, 9000) })

        const around = await nearbyDrivers(PICKUP)
        assert.equal(around.length, 2)
        for (const spot of around) {
            assert.deepEqual(Object.keys(spot).sort(), ['heading', 'lat', 'lng', 'vehicle_type'])
            assert.ok(Math.abs(spot.lat * 1000 - Math.round(spot.lat * 1000)) < 1e-6)
        }
        assert.deepEqual(
            (await nearbyDrivers(PICKUP, { vehicleType: 'moto' })).map((s) => s.vehicle_type),
            ['moto']
        )
    })
})

describe('a ride found by the task, end to end', () => {
    beforeEach(() => reset({ arrival: { dropoff: false } }))

    it('goes from the request to completed with the task finding the driver', async () => {
        const driver = await makeDriver({ at: north(PICKUP, 400) })
        const mission = await makeMission()
        await tick()
        const [offered] = await offersOf(mission)
        await acceptOffer(offered.id, driver.id)
        await placeDriver(driver.id, north(PICKUP, 20))
        await transition(mission, S.AT_PICKUP, { actor: actors.driver(driver.id) })
        await transition(mission, S.EN_ROUTE_TO_DROPOFF, { actor: actors.driver(driver.id) })
        await transition(mission, S.COMPLETED, { actor: actors.driver(driver.id) })
        assert.equal((await Mission.findByPk(mission.id)).status, S.COMPLETED)
        assert.equal((await driver.reload()).status, DriverStatus.AVAILABLE)
        // Free again: the next mission can be offered to them.
        const next = await makeMission({ user_id: 1002 })
        await tick()
        assert.deepEqual(await pendingFor(next), [driver.id])
        await setDriverStatus(driver.id, 'offline')
        assert.deepEqual(await pendingFor(next), [])
    })
})
