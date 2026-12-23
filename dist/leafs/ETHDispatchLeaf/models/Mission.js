var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Column, Model, AllowNull, PrimaryKey, AutoIncrement, CreatedAt, UpdatedAt, DataType, Default } from 'etherial/components/database/provider';
import { MissionStatus } from '../services/machine.js';
/**
 * Base Mission (no @Table): go to a pickup point, do something there, go to a
 * dropoff point, do something there. A ride and a meal delivery have this shape.
 *
 * Its status only changes through `transition()`. The amounts are integers in
 * the smallest unit of the currency, written by the project when it creates
 * the mission: the leaf never prices.
 *
 * The project defines the table with the indexes that make the guarantees,
 * recognised by name:
 *
 * ```typescript
 * indexes: [
 *     { name: 'missions_one_active_per_driver', unique: true, fields: ['driver_id'],
 *       where: { status: ['en_route_to_pickup', 'at_pickup', 'en_route_to_dropoff', 'at_dropoff'] } },
 *     { fields: ['status'] },
 *     { fields: ['user_id'] },
 * ]
 * ```
 *
 * and adds the foreign keys of `user_id` (the customer) and `driver_id`, what
 * it carries (`quote_id`, `order_id`…) and their associations.
 */
export class BaseMission extends Model {
}
__decorate([
    AutoIncrement,
    PrimaryKey,
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseMission.prototype, "id", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseMission.prototype, "user_id", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseMission.prototype, "driver_id", void 0);
__decorate([
    AllowNull(false),
    Default(MissionStatus.SEARCHING),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseMission.prototype, "status", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseMission.prototype, "scheduled_at", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.GEOGRAPHY('POINT', 4326)),
    __metadata("design:type", Object)
], BaseMission.prototype, "pickup", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseMission.prototype, "pickup_address", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseMission.prototype, "pickup_note", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.GEOGRAPHY('POINT', 4326)),
    __metadata("design:type", Object)
], BaseMission.prototype, "dropoff", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseMission.prototype, "dropoff_address", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseMission.prototype, "dropoff_note", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseMission.prototype, "vehicle_type", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.STRING(3)),
    __metadata("design:type", String)
], BaseMission.prototype, "currency", void 0);
__decorate([
    AllowNull(false),
    Default(0),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseMission.prototype, "cash_to_collect", void 0);
__decorate([
    AllowNull(false),
    Default(0),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseMission.prototype, "cash_to_pay", void 0);
__decorate([
    AllowNull(false),
    Default(0),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseMission.prototype, "driver_earning", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseMission.prototype, "cancelled_by", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseMission.prototype, "cancel_reason", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseMission.prototype, "search_started_at", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseMission.prototype, "accepted_at", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseMission.prototype, "arrived_at_pickup_at", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseMission.prototype, "picked_up_at", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseMission.prototype, "arrived_at_dropoff_at", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseMission.prototype, "completed_at", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseMission.prototype, "cancelled_at", void 0);
__decorate([
    CreatedAt,
    __metadata("design:type", Date)
], BaseMission.prototype, "created_at", void 0);
__decorate([
    UpdatedAt,
    __metadata("design:type", Date)
], BaseMission.prototype, "updated_at", void 0);
