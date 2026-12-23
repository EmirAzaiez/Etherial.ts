var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Column, Model, AllowNull, PrimaryKey, AutoIncrement, DataType } from 'etherial/components/database/provider';
/**
 * Base MissionRoutePoint (no @Table): the trace of a mission, a point per
 * position its driver sent while holding it. Never updated.
 *
 * The project adds the foreign key of `mission_id`, an index on
 * `['mission_id', 'recorded_at']`, and `timestamps: false` on its @Table.
 */
export class BaseMissionRoutePoint extends Model {
}
__decorate([
    AutoIncrement,
    PrimaryKey,
    AllowNull(false),
    Column(DataType.BIGINT),
    __metadata("design:type", Number)
], BaseMissionRoutePoint.prototype, "id", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseMissionRoutePoint.prototype, "mission_id", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.GEOGRAPHY('POINT', 4326)),
    __metadata("design:type", Object)
], BaseMissionRoutePoint.prototype, "position", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseMissionRoutePoint.prototype, "recorded_at", void 0);
