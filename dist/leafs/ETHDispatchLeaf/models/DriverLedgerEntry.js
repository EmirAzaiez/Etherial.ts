var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Column, Model, AllowNull, PrimaryKey, AutoIncrement, CreatedAt, DataType } from 'etherial/components/database/provider';
/** The lines the leaf and the back-office write. A project may add its own types. */
export var LedgerEntryType;
(function (LedgerEntryType) {
    /** −: the customer's money the driver keeps (`cash_to_collect`). */
    LedgerEntryType["CASH_COLLECTED"] = "cash_collected";
    /** +: what the driver advanced (`cash_to_pay`, the meal paid to the restaurant). */
    LedgerEntryType["CASH_PAID_OUT"] = "cash_paid_out";
    /** +: the driver's share (`driver_earning`). */
    LedgerEntryType["EARNING"] = "earning";
    /** +: the driver paid their debt (at the office, by mobile money). */
    LedgerEntryType["SETTLEMENT"] = "settlement";
    /** −: the platform paid the driver what it owed. */
    LedgerEntryType["PAYOUT"] = "payout";
    /** ±: a correction by staff, with a note the driver sees. */
    LedgerEntryType["ADJUSTMENT"] = "adjustment";
})(LedgerEntryType || (LedgerEntryType = {}));
/**
 * Base DriverLedgerEntry (no @Table): a movement of money between the platform
 * and a driver. The balance is the sum of the lines, never a number written by
 * hand: positive, the platform owes the driver; negative, the driver owes.
 * Never updated nor deleted: a mistake is corrected by an adjustment.
 *
 * The project defines the table with the index that keeps a mission from
 * writing a line twice, recognised by name:
 *
 * ```typescript
 * indexes: [
 *     { name: 'driver_ledger_entries_once', unique: true, fields: ['mission_id', 'type'], where: { mission_id: { [Op.ne]: null } } },
 *     { fields: ['driver_id', 'created_at'] },
 * ]
 * ```
 *
 * adds the foreign keys of `driver_id` and `mission_id`, and `updatedAt: false`.
 */
export class BaseDriverLedgerEntry extends Model {
}
__decorate([
    AutoIncrement,
    PrimaryKey,
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriverLedgerEntry.prototype, "id", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriverLedgerEntry.prototype, "driver_id", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriverLedgerEntry.prototype, "mission_id", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseDriverLedgerEntry.prototype, "type", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriverLedgerEntry.prototype, "amount", void 0);
__decorate([
    AllowNull(false),
    Column(DataType.STRING(3)),
    __metadata("design:type", String)
], BaseDriverLedgerEntry.prototype, "currency", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.STRING),
    __metadata("design:type", String)
], BaseDriverLedgerEntry.prototype, "note", void 0);
__decorate([
    AllowNull(true),
    Column(DataType.INTEGER),
    __metadata("design:type", Number)
], BaseDriverLedgerEntry.prototype, "created_by", void 0);
__decorate([
    CreatedAt,
    __metadata("design:type", Date)
], BaseDriverLedgerEntry.prototype, "created_at", void 0);
