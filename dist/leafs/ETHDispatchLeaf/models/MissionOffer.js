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
import { OfferStatus } from '../services/machine.js';
/**
 * Base MissionOffer (no @Table): a mission offered to a driver, until they
 * answer or it expires. A driver is offered a mission once per search: after
 * a « Réessayer » the drivers of the last search may be asked again.
 *
 * The project defines the table with the indexes the leaf recognises by name:
 *
 * ```typescript
 * indexes: [
 *     { name: 'mission_offers_one_pending_per_driver', unique: true, fields: ['driver_id'], where: { status: 'pending' } },
 *     { name: 'mission_offers_once_per_search', unique: true, fields: ['mission_id', 'driver_id', 'search_started_at'] },
 *     { fields: ['status', 'expires_at'] },
 * ]
 * ```
 *
 * and adds the foreign keys of `mission_id` and `driver_id`.
 */
export class BaseMissionOffer extends Model {
}
__decorate([
    AutoIncrement,
    PrimaryKey,
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseMissionOffer.prototype, "id", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseMissionOffer.prototype, "mission_id", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseMissionOffer.prototype, "driver_id", void 0);
__decorate([
    AllowNull(false),
    Default(OfferStatus.PENDING),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseMissionOffer.prototype, "status", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.DATE),
    __metadata("design:type", Date
    /** The search it belongs to: its mission's `search_started_at` when made. */
    )
], BaseMissionOffer.prototype, "expires_at", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseMissionOffer.prototype, "search_started_at", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseMissionOffer.prototype, "distance_meters", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseMissionOffer.prototype, "responded_at", void 0);
__decorate([
    CreatedAt,
    __metadata("design:type", Date)
], BaseMissionOffer.prototype, "created_at", void 0);
__decorate([
    UpdatedAt,
    __metadata("design:type", Date)
], BaseMissionOffer.prototype, "updated_at", void 0);
