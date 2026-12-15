import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
    actors,
    DEFAULT_MACHINE_SETTINGS,
    MissionStatus as S,
    nextStatuses,
    noticesFor,
    refusal,
} from 'etherial/leafs/ETHDispatchLeaf/services/machine'

// The state machine alone: no base, no clock but the one given.

const now = new Date('2026-12-14T10:00:00Z')
const minutes = (n: number) => new Date(now.getTime() + n * 60000)
const delivery = { ...DEFAULT_MACHINE_SETTINGS, dropoff: true }
const vtc = { ...DEFAULT_MACHINE_SETTINGS, dropoff: false }

const mission = (status: S, more: Record<string, unknown> = {}) => ({ status, user_id: 1, driver_id: 7, ...more })

describe('the state machine', () => {
    it('lets a driver accept a searching mission that is not theirs yet', () => {
        assert.equal(refusal(mission(S.SEARCHING, { driver_id: null }), S.EN_ROUTE_TO_PICKUP, actors.driver(9), delivery, now), null)
        assert.equal(refusal(mission(S.SEARCHING, { driver_id: null }), S.EN_ROUTE_TO_PICKUP, actors.client(1), delivery, now), 'no_rule')
    })

    it("keeps a driver off another driver's mission, and a client off another's", () => {
        assert.equal(refusal(mission(S.EN_ROUTE_TO_PICKUP), S.AT_PICKUP, actors.driver(9), delivery, now), 'not_your_mission')
        assert.equal(refusal(mission(S.EN_ROUTE_TO_PICKUP), S.AT_PICKUP, actors.driver(7), delivery, now), null)
        assert.equal(refusal(mission(S.SEARCHING), S.CANCELLED, actors.client(2), delivery, now), 'not_your_mission')
    })

    it('asks a delivery to go through at_dropoff, and a ride to skip it', () => {
        assert.equal(refusal(mission(S.EN_ROUTE_TO_DROPOFF), S.COMPLETED, actors.driver(7), delivery, now), 'dropoff_required')
        assert.equal(refusal(mission(S.EN_ROUTE_TO_DROPOFF), S.COMPLETED, actors.driver(7), vtc, now), null)
        assert.equal(refusal(mission(S.EN_ROUTE_TO_DROPOFF), S.AT_DROPOFF, actors.driver(7), vtc, now), 'no_rule')
        assert.deepEqual(nextStatuses(S.EN_ROUTE_TO_DROPOFF, 'driver', vtc), [S.COMPLETED])
        // Support may close it without the stop, if the driver's phone died.
        assert.equal(refusal(mission(S.EN_ROUTE_TO_DROPOFF), S.COMPLETED, actors.support(3), delivery, now), null)
    })

    it('lets the client cancel before pickup only; support until the end', () => {
        for (const status of [S.SCHEDULED, S.SEARCHING, S.EN_ROUTE_TO_PICKUP, S.AT_PICKUP, S.NO_DRIVER]) {
            assert.equal(refusal(mission(status), S.CANCELLED, actors.client(1), delivery, now), null, status)
        }
        assert.equal(refusal(mission(S.EN_ROUTE_TO_DROPOFF), S.CANCELLED, actors.client(1), delivery, now), 'no_rule')
        assert.equal(refusal(mission(S.EN_ROUTE_TO_DROPOFF), S.CANCELLED, actors.support(3), delivery, now), null)
        assert.equal(refusal(mission(S.COMPLETED), S.CANCELLED, actors.support(3), delivery, now), 'no_rule')
    })

    it('lets a driver cancel on the spot only, with a reason, after the wait for a no-show', () => {
        const waiting = mission(S.AT_PICKUP, { arrived_at_pickup_at: minutes(-2) })
        assert.equal(refusal(mission(S.EN_ROUTE_TO_PICKUP), S.CANCELLED, actors.driver(7), delivery, now, 'no_show'), 'no_rule')
        assert.equal(refusal(waiting, S.CANCELLED, actors.driver(7), delivery, now), 'reason_required')
        assert.equal(refusal(waiting, S.CANCELLED, actors.driver(7), delivery, now, 'no_show'), 'wait_not_over')
        assert.equal(refusal(waiting, S.CANCELLED, actors.driver(7), delivery, minutes(4), 'no_show'), null)
    })

    it('starts a scheduled mission at its time, not before', () => {
        const booked = mission(S.SCHEDULED, { driver_id: null, scheduled_at: minutes(60) })
        assert.equal(refusal(booked, S.SEARCHING, actors.system(), delivery, now), 'too_early')
        assert.equal(refusal(booked, S.SEARCHING, actors.system(), delivery, minutes(41)), null)
        assert.equal(refusal({ ...booked, driver_id: 7 }, S.SEARCHING, actors.system(), delivery, minutes(41)), 'driver_assigned')

        const assigned = mission(S.SCHEDULED, { scheduled_at: minutes(60) })
        assert.equal(refusal(assigned, S.EN_ROUTE_TO_PICKUP, actors.driver(7), delivery, now), 'too_early')
        assert.equal(refusal(assigned, S.EN_ROUTE_TO_PICKUP, actors.driver(7), delivery, minutes(16)), null)
    })

    it('never moves a mission out of a final status, nor to the same one', () => {
        for (const to of [S.SEARCHING, S.CANCELLED, S.COMPLETED]) {
            assert.equal(refusal(mission(S.COMPLETED), to, actors.support(3), delivery, now), to === S.COMPLETED ? 'same_status' : 'no_rule')
            assert.equal(refusal(mission(S.CANCELLED), to, actors.support(3), delivery, now), to === S.CANCELLED ? 'same_status' : 'no_rule')
        }
    })

    it('tells the other side, never the one who moved', () => {
        assert.deepEqual(noticesFor(S.AT_PICKUP, S.CANCELLED, actors.client(1), true), [{ kind: 'cancelled', to: 'driver' }])
        assert.deepEqual(noticesFor(S.AT_PICKUP, S.CANCELLED, actors.driver(7), true), [{ kind: 'cancelled', to: 'client' }])
        assert.deepEqual(noticesFor(S.SEARCHING, S.CANCELLED, actors.client(1), false), [])
        assert.deepEqual(noticesFor(S.EN_ROUTE_TO_PICKUP, S.SEARCHING, actors.driver(7), true), [{ kind: 'driver_withdrew', to: 'client' }])
        assert.deepEqual(
            noticesFor(S.AT_DROPOFF, S.COMPLETED, actors.driver(7), true).map((n) => n.to).sort(),
            ['client', 'driver']
        )
    })
})
