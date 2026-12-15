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
export var DocumentApproval;
(function (DocumentApproval) {
    DocumentApproval["PENDING"] = "pending";
    DocumentApproval["APPROVED"] = "approved";
    DocumentApproval["REJECTED"] = "rejected";
})(DocumentApproval || (DocumentApproval = {}));
/**
 * Base DriverDocument (no @Table): a document a driver sent, of a type the
 * config's `documents` lists, for the driver or for one of their vehicles.
 * The file itself is a private media of ETHMediaLeaf.
 *
 * A new document of a type doesn't replace the old one: both stay, and the
 * most recent approved one counts.
 *
 * The project adds the foreign keys of `driver_id`, `vehicle_id` and
 * `media_id`, with their associations.
 */
export class BaseDriverDocument extends Model {
}
__decorate([
    AutoIncrement,
    PrimaryKey,
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriverDocument.prototype, "id", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriverDocument.prototype, "driver_id", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriverDocument.prototype, "vehicle_id", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseDriverDocument.prototype, "type", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriverDocument.prototype, "media_id", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseDriverDocument.prototype, "expires_at", void 0);
__decorate([
    AllowNull(false),
    Default(DocumentApproval.PENDING),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseDriverDocument.prototype, "approval", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseDriverDocument.prototype, "rejection_reason", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.DATE),
    __metadata("design:type", Date)
], BaseDriverDocument.prototype, "expiry_notified_at", void 0);
__decorate([
    CreatedAt,
    __metadata("design:type", Date)
], BaseDriverDocument.prototype, "created_at", void 0);
__decorate([
    UpdatedAt,
    __metadata("design:type", Date)
], BaseDriverDocument.prototype, "updated_at", void 0);
