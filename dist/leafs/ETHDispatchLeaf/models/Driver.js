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
import { DriverApproval, DriverStatus } from '../services/machine.js';
/**
 * Base Driver (no @Table): an account that drives. One row per account that
 * asked to drive; the account itself stays the project's user.
 *
 * Two things apart: `status`, which the driver changes (offline, available)
 * and the missions change (on_mission), and `approval`, which only staff
 * change. An offer in progress is not a status: it is read in the offers.
 *
 * The project adds the foreign key of `user_id` with its association, and a
 * unique index on it (one driver row per account):
 *
 * ```typescript
 * indexes: [{ name: 'drivers_user_unique', unique: true, fields: ['user_id'] }, { fields: ['status'] }]
 * ```
 */
export class BaseDriver extends Model {
}
__decorate([
    AutoIncrement,
    PrimaryKey,
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriver.prototype, "id", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriver.prototype, "user_id", void 0);
__decorate([
    AllowNull(false),
    Default(DriverStatus.OFFLINE),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseDriver.prototype, "status", void 0);
__decorate([
    AllowNull(false),
    Default(DriverApproval.PENDING),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseDriver.prototype, "approval", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseDriver.prototype, "approval_note", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseDriver.prototype, "approved_at", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriver.prototype, "active_vehicle_id", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseDriver.prototype, "app_version", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseDriver.prototype, "status_changed_at", void 0);
__decorate([
    CreatedAt,
    __metadata("design:type", Date)
], BaseDriver.prototype, "created_at", void 0);
__decorate([
    UpdatedAt,
    __metadata("design:type", Date)
], BaseDriver.prototype, "updated_at", void 0);
