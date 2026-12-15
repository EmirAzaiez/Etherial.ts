var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import { Controller, Get, Post, Put } from 'etherial/components/http/provider';
import { ShouldBeAuthenticated } from 'etherial/components/http.auth/provider';
import { ShouldValidateYupForm } from 'etherial/components/http/yup.validator';
import { ChooseVehicleForm, DocumentForm, DriverStatusForm, LocationForm, StepForm, VehicleForm, } from '../forms/driver.js';
import { isDispatchError } from '../services/errors.js';
import { driverPayload, recordLocation, setDriverStatus } from '../services/drivers.js';
import { addDocument, addVehicle, becomeDriver, chooseVehicle, documentPayload, driverMission, driverMissions, driverSnapshot, earningsSummary, ledgerPage, missionStep, requireDriver, vehiclePayload, } from '../services/driverApp.js';
import { actors } from '../services/machine.js';
import { acceptOffer, declineOffer, missionPayload } from '../services/missions.js';
/** The answer of a route: a refusal of the leaf becomes its status and key; any other error, a 500. */
export function answer(res, fn) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            const { status = 200, data } = yield fn();
            res.success({ status, data });
        }
        catch (err) {
            if (isDispatchError(err)) {
                ;
                res.error(err.toResponse());
                return;
            }
            throw err;
        }
    });
}
const idParam = (req) => {
    const id = Number(req.params.id);
    return Number.isInteger(id) && id > 0 ? id : 0;
};
/**
 * The driver app, the same for every project: the account's driver row, its
 * status and position, its vehicles and documents, the offers and the
 * missions' steps. Every route but sign-up needs a driver row (403
 * not_a_driver). Refusals answer `api.errors.dispatch.<key>` with `details`.
 *
 * Auth is decorated nearest the method: it runs before the form's check.
 */
let ETHDispatchDriverController = class ETHDispatchDriverController {
    /** POST /dispatch/me — signs the account up to drive: 201 the new pending driver, 200 if it already was one. */
    become(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () {
                const { driver, created } = yield becomeDriver(req.user.id);
                return { status: created ? 201 : 200, data: yield driverSnapshot(driver) };
            }));
        });
    }
    /** GET /dispatch/me — what the app shows at launch and after a reconnection. */
    me(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () { return ({ data: yield driverSnapshot(yield requireDriver(req.user.id)) }); }));
        });
    }
    /** PUT /dispatch/me/status — `{ status: 'available' | 'offline', app_version? }`. 422 cannot_go_online with every reason. */
    status(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const form = req.form;
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () {
                const driver = yield requireDriver(req.user.id);
                const updated = yield setDriverStatus(driver.id, form.status, {
                    appVersion: form.app_version,
                    actor: actors.driver(driver.id),
                });
                return { data: driverPayload(updated) };
            }));
        });
    }
    /** POST /dispatch/me/location — one position, or `{ locations: [...] }`. An offline driver's are dropped (`recorded: 0`). */
    location(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const form = req.form;
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () {
                var _a;
                const driver = yield requireDriver(req.user.id);
                const input = ((_a = form.locations) === null || _a === void 0 ? void 0 : _a.length) ? form.locations : form;
                return { data: yield recordLocation(driver.id, input) };
            }));
        });
    }
    /** POST /dispatch/me/vehicles — offers a vehicle, pending for the staff; the first becomes the one driven. */
    addVehicle(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const form = req.form;
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () {
                const driver = yield requireDriver(req.user.id);
                const vehicle = yield addVehicle(driver, form);
                return { status: 201, data: vehiclePayload(vehicle) };
            }));
        });
    }
    /** PUT /dispatch/me/vehicle — `{ vehicle_id }`: the vehicle driven from now on. Offline only (409 driver_not_offline). */
    chooseVehicle(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const form = req.form;
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () {
                const driver = yield requireDriver(req.user.id);
                return { data: driverPayload(yield chooseVehicle(driver, form.vehicle_id)) };
            }));
        });
    }
    /** POST /dispatch/me/documents — `{ type, media_id, vehicle_id?, expires_at? }`: a document uploaded through ETHMediaLeaf. */
    addDocument(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const form = req.form;
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () {
                const driver = yield requireDriver(req.user.id);
                return { status: 201, data: documentPayload(yield addDocument(driver, form)) };
            }));
        });
    }
    /** GET /dispatch/me/ledger?limit=20&offset=0 — the balance and the lines, the latest first. */
    ledger(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () { return ({ data: yield ledgerPage(yield requireDriver(req.user.id), req.query) }); }));
        });
    }
    /** GET /dispatch/me/earnings?days=7&tz=Africa/Dakar — what the driver earned today, each day, this month (their days). */
    earnings(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () { return ({ data: yield earningsSummary(yield requireDriver(req.user.id), req.query) }); }));
        });
    }
    /** POST /dispatch/offers/:id/accept — the mission, now the driver's. 410 offer_expired, 409 mission_taken. */
    accept(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () {
                const driver = yield requireDriver(req.user.id);
                return { data: missionPayload(yield acceptOffer(idParam(req), driver.id)) };
            }));
        });
    }
    /** POST /dispatch/offers/:id/decline — the driver won't be offered this mission again. */
    decline(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () {
                const driver = yield requireDriver(req.user.id);
                const offer = yield declineOffer(idParam(req), driver.id);
                return { data: { id: offer.id, mission_id: offer.mission_id, status: offer.status } };
            }));
        });
    }
    /** GET /dispatch/missions?status=completed,cancelled&limit=20&offset=0 — the driver's missions, the latest first. */
    missions(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () { return ({ data: yield driverMissions(yield requireDriver(req.user.id), req.query) }); }));
        });
    }
    /** GET /dispatch/missions/:id — one of the driver's missions; another's is a 404. */
    mission(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () { return ({ data: missionPayload(yield driverMission(yield requireDriver(req.user.id), idParam(req))) }); }));
        });
    }
    /** POST /dispatch/missions/:id/start — a scheduled mission assigned to the driver, from `startBeforeMinutes` before its time. */
    start(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield this.step(req, res, 'start');
        });
    }
    /** POST /dispatch/missions/:id/arrived — at the pickup, or at the dropoff: from a fresh position close enough (422 too_far). */
    arrived(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield this.step(req, res, 'arrived');
        });
    }
    /** POST /dispatch/missions/:id/picked-up — the passenger on board, the order collected. */
    pickedUp(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield this.step(req, res, 'picked-up');
        });
    }
    /** POST /dispatch/missions/:id/complete — done, the cash collected: the ledger is written. */
    complete(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield this.step(req, res, 'complete');
        });
    }
    /** POST /dispatch/missions/:id/withdraw — the driver gives the mission back: searching again, or to the staff if scheduled. */
    withdraw(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield this.step(req, res, 'withdraw');
        });
    }
    /** POST /dispatch/missions/:id/cancel — `{ reason: 'no_show' }`, once the wait on the spot is over. */
    cancel(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield this.step(req, res, 'cancel');
        });
    }
    step(req, res, step) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const form = ((_a = req.form) !== null && _a !== void 0 ? _a : {});
            yield answer(res, () => __awaiter(this, void 0, void 0, function* () {
                var _a, _b;
                const driver = yield requireDriver(req.user.id);
                const mission = yield missionStep(driver, idParam(req), step, { reason: (_a = form.reason) !== null && _a !== void 0 ? _a : null, location: (_b = form.location) !== null && _b !== void 0 ? _b : null });
                return { data: missionPayload(mission) };
            }));
        });
    }
};
__decorate([
    Post('/dispatch/me'),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "become", null);
__decorate([
    Get('/dispatch/me'),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "me", null);
__decorate([
    Put('/dispatch/me/status'),
    ShouldValidateYupForm(DriverStatusForm),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "status", null);
__decorate([
    Post('/dispatch/me/location'),
    ShouldValidateYupForm(LocationForm),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "location", null);
__decorate([
    Post('/dispatch/me/vehicles'),
    ShouldValidateYupForm(VehicleForm),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "addVehicle", null);
__decorate([
    Put('/dispatch/me/vehicle'),
    ShouldValidateYupForm(ChooseVehicleForm),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "chooseVehicle", null);
__decorate([
    Post('/dispatch/me/documents'),
    ShouldValidateYupForm(DocumentForm),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "addDocument", null);
__decorate([
    Get('/dispatch/me/ledger'),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "ledger", null);
__decorate([
    Get('/dispatch/me/earnings'),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "earnings", null);
__decorate([
    Post('/dispatch/offers/:id/accept'),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "accept", null);
__decorate([
    Post('/dispatch/offers/:id/decline'),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "decline", null);
__decorate([
    Get('/dispatch/missions'),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "missions", null);
__decorate([
    Get('/dispatch/missions/:id'),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "mission", null);
__decorate([
    Post('/dispatch/missions/:id/start'),
    ShouldValidateYupForm(StepForm),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "start", null);
__decorate([
    Post('/dispatch/missions/:id/arrived'),
    ShouldValidateYupForm(StepForm),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "arrived", null);
__decorate([
    Post('/dispatch/missions/:id/picked-up'),
    ShouldValidateYupForm(StepForm),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "pickedUp", null);
__decorate([
    Post('/dispatch/missions/:id/complete'),
    ShouldValidateYupForm(StepForm),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "complete", null);
__decorate([
    Post('/dispatch/missions/:id/withdraw'),
    ShouldValidateYupForm(StepForm),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "withdraw", null);
__decorate([
    Post('/dispatch/missions/:id/cancel'),
    ShouldValidateYupForm(StepForm),
    ShouldBeAuthenticated(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], ETHDispatchDriverController.prototype, "cancel", null);
ETHDispatchDriverController = __decorate([
    Controller()
], ETHDispatchDriverController);
export default ETHDispatchDriverController;
