import { Column, Model, AllowNull, PrimaryKey, AutoIncrement, DataType } from 'etherial/components/database/provider'

import type { GeoPoint } from '../services/geo.js'

/**
 * Base MissionRoutePoint (no @Table): the trace of a mission, a point per
 * position its driver sent while holding it. Never updated.
 *
 * The project adds the foreign key of `mission_id`, an index on
 * `['mission_id', 'recorded_at']`, and `timestamps: false` on its @Table.
 */
export class BaseMissionRoutePoint extends Model<any> {
    @AutoIncrement
    @PrimaryKey
    @AllowNull(false)
    @Column(DataType.BIGINT)
    id: number

    @AllowNull(false)
    @Column(DataType.INTEGER)
    mission_id: number

    @AllowNull(false)
    @Column(DataType.GEOGRAPHY('POINT', 4326))
    position: GeoPoint

    @AllowNull(false)
    @Column(DataType.DATE)
    recorded_at: Date
}
