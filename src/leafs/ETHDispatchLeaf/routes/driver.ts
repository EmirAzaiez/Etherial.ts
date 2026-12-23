import type { Request, Response } from 'express'
import { Controller, Get, Post, Put } from 'etherial/components/http/provider'
import { ShouldBeAuthenticated } from 'etherial/components/http.auth/provider'
import { ShouldValidateYupForm } from 'etherial/components/http/yup.validator'

import {
    ChooseVehicleForm,
    ChooseVehicleFormType,
    DocumentForm,
    DocumentFormType,
    DriverStatusForm,
    DriverStatusFormType,
    LocationForm,
    LocationFormType,
    StepForm,
    StepFormType,
    VehicleForm,
    VehicleFormType,
} from '../forms/driver.js'
import { isDispatchError } from '../services/errors.js'
import { driverPayload, recordLocation, setDriverStatus } from '../services/drivers.js'
import {
    addDocument,
    addVehicle,
    becomeDriver,
    chooseVehicle,
    documentPayload,
    driverMission,
    driverMissions,
    driverSnapshot,
    DocumentInput,
    earningsSummary,
    ledgerPage,
    MissionStep,
    missionStep,
    requireDriver,
    vehiclePayload,
} from '../services/driverApp.js'
import { actors } from '../services/machine.js'
import { acceptOffer, declineOffer, missionPayload } from '../services/missions.js'

type AuthedRequest = Request & { user: any; form: any }

/** The answer of a route: a refusal of the leaf becomes its status and key; any other error, a 500. */
export async function answer(res: Response, fn: () => Promise<{ status?: number; data: unknown }>): Promise<void> {
    try {
        const { status = 200, data } = await fn()
        ;(res as any).success({ status, data })
    } catch (err) {
        if (isDispatchError(err)) {
            ;(res as any).error(err.toResponse())
            return
        }
        throw err
    }
}

const idParam = (req: Request): number => {
    const id = Number(req.params.id)
    return Number.isInteger(id) && id > 0 ? id : 0
}

/**
 * The driver app, the same for every project: the account's driver row, its
 * status and position, its vehicles and documents, the offers and the
 * missions' steps. Every route but sign-up needs a driver row (403
 * not_a_driver). Refusals answer `api.errors.dispatch.<key>` with `details`.
 *
 * Auth is decorated nearest the method: it runs before the form's check.
 */
@Controller()
export default class ETHDispatchDriverController {
    /** POST /dispatch/me — signs the account up to drive: 201 the new pending driver, 200 if it already was one. */
    @Post('/dispatch/me')
    @ShouldBeAuthenticated()
    public async become(req: AuthedRequest, res: Response): Promise<void> {
        await answer(res, async () => {
            const { driver, created } = await becomeDriver(req.user.id)
            return { status: created ? 201 : 200, data: await driverSnapshot(driver) }
        })
    }

    /** GET /dispatch/me — what the app shows at launch and after a reconnection. */
    @Get('/dispatch/me')
    @ShouldBeAuthenticated()
    public async me(req: AuthedRequest, res: Response): Promise<void> {
        await answer(res, async () => ({ data: await driverSnapshot(await requireDriver(req.user.id)) }))
    }

    /** PUT /dispatch/me/status — `{ status: 'available' | 'offline', app_version? }`. 422 cannot_go_online with every reason. */
    @Put('/dispatch/me/status')
    @ShouldValidateYupForm(DriverStatusForm)
    @ShouldBeAuthenticated()
    public async status(req: AuthedRequest, res: Response): Promise<void> {
        const form = req.form as DriverStatusFormType
        await answer(res, async () => {
            const driver = await requireDriver(req.user.id)
            const updated = await setDriverStatus(driver.id, form.status as 'available' | 'offline', {
                appVersion: form.app_version,
                actor: actors.driver(driver.id),
            })
            return { data: driverPayload(updated) }
        })
    }

    /** POST /dispatch/me/location — one position, or `{ locations: [...] }`. An offline driver's are dropped (`recorded: 0`). */
    @Post('/dispatch/me/location')
    @ShouldValidateYupForm(LocationForm)
    @ShouldBeAuthenticated()
    public async location(req: AuthedRequest, res: Response): Promise<void> {
        const form = req.form as LocationFormType
        await answer(res, async () => {
            const driver = await requireDriver(req.user.id)
            const input = form.locations?.length ? form.locations : form
            return { data: await recordLocation(driver.id, input as any) }
        })
    }

    /** POST /dispatch/me/vehicles — offers a vehicle, pending for the staff; the first becomes the one driven. */
    @Post('/dispatch/me/vehicles')
    @ShouldValidateYupForm(VehicleForm)
    @ShouldBeAuthenticated()
    public async addVehicle(req: AuthedRequest, res: Response): Promise<void> {
        const form = req.form as VehicleFormType
        await answer(res, async () => {
            const driver = await requireDriver(req.user.id)
            const vehicle = await addVehicle(driver, form)
            return { status: 201, data: vehiclePayload(vehicle) }
        })
    }

    /** PUT /dispatch/me/vehicle — `{ vehicle_id }`: the vehicle driven from now on. Offline only (409 driver_not_offline). */
    @Put('/dispatch/me/vehicle')
    @ShouldValidateYupForm(ChooseVehicleForm)
    @ShouldBeAuthenticated()
    public async chooseVehicle(req: AuthedRequest, res: Response): Promise<void> {
        const form = req.form as ChooseVehicleFormType
        await answer(res, async () => {
            const driver = await requireDriver(req.user.id)
            return { data: driverPayload(await chooseVehicle(driver, form.vehicle_id)) }
        })
    }

    /** POST /dispatch/me/documents — `{ type, media_id, vehicle_id?, expires_at? }`: a document uploaded through ETHMediaLeaf. */
    @Post('/dispatch/me/documents')
    @ShouldValidateYupForm(DocumentForm)
    @ShouldBeAuthenticated()
    public async addDocument(req: AuthedRequest, res: Response): Promise<void> {
        const form = req.form as DocumentFormType
        await answer(res, async () => {
            const driver = await requireDriver(req.user.id)
            return { status: 201, data: documentPayload(await addDocument(driver, form as DocumentInput)) }
        })
    }

    /** GET /dispatch/me/ledger?limit=20&offset=0 — the balance and the lines, the latest first. */
    @Get('/dispatch/me/ledger')
    @ShouldBeAuthenticated()
    public async ledger(req: AuthedRequest, res: Response): Promise<void> {
        await answer(res, async () => ({ data: await ledgerPage(await requireDriver(req.user.id), req.query as any) }))
    }

    /** GET /dispatch/me/earnings?days=7&tz=Africa/Dakar — what the driver earned today, each day, this month (their days). */
    @Get('/dispatch/me/earnings')
    @ShouldBeAuthenticated()
    public async earnings(req: AuthedRequest, res: Response): Promise<void> {
        await answer(res, async () => ({ data: await earningsSummary(await requireDriver(req.user.id), req.query as any) }))
    }

    /** POST /dispatch/offers/:id/accept — the mission, now the driver's. 410 offer_expired, 409 mission_taken. */
    @Post('/dispatch/offers/:id/accept')
    @ShouldBeAuthenticated()
    public async accept(req: AuthedRequest, res: Response): Promise<void> {
        await answer(res, async () => {
            const driver = await requireDriver(req.user.id)
            return { data: missionPayload(await acceptOffer(idParam(req), driver.id)) }
        })
    }

    /** POST /dispatch/offers/:id/decline — the driver won't be offered this mission again. */
    @Post('/dispatch/offers/:id/decline')
    @ShouldBeAuthenticated()
    public async decline(req: AuthedRequest, res: Response): Promise<void> {
        await answer(res, async () => {
            const driver = await requireDriver(req.user.id)
            const offer = await declineOffer(idParam(req), driver.id)
            return { data: { id: offer.id, mission_id: offer.mission_id, status: offer.status } }
        })
    }

    /** GET /dispatch/missions?status=completed,cancelled&limit=20&offset=0 — the driver's missions, the latest first. */
    @Get('/dispatch/missions')
    @ShouldBeAuthenticated()
    public async missions(req: AuthedRequest, res: Response): Promise<void> {
        await answer(res, async () => ({ data: await driverMissions(await requireDriver(req.user.id), req.query as any) }))
    }

    /** GET /dispatch/missions/:id — one of the driver's missions; another's is a 404. */
    @Get('/dispatch/missions/:id')
    @ShouldBeAuthenticated()
    public async mission(req: AuthedRequest, res: Response): Promise<void> {
        await answer(res, async () => ({ data: missionPayload(await driverMission(await requireDriver(req.user.id), idParam(req))) }))
    }

    /** POST /dispatch/missions/:id/start — a scheduled mission assigned to the driver, from `startBeforeMinutes` before its time. */
    @Post('/dispatch/missions/:id/start')
    @ShouldValidateYupForm(StepForm)
    @ShouldBeAuthenticated()
    public async start(req: AuthedRequest, res: Response): Promise<void> {
        await this.step(req, res, 'start')
    }

    /** POST /dispatch/missions/:id/arrived — at the pickup, or at the dropoff: from a fresh position close enough (422 too_far). */
    @Post('/dispatch/missions/:id/arrived')
    @ShouldValidateYupForm(StepForm)
    @ShouldBeAuthenticated()
    public async arrived(req: AuthedRequest, res: Response): Promise<void> {
        await this.step(req, res, 'arrived')
    }

    /** POST /dispatch/missions/:id/picked-up — the passenger on board, the order collected. */
    @Post('/dispatch/missions/:id/picked-up')
    @ShouldValidateYupForm(StepForm)
    @ShouldBeAuthenticated()
    public async pickedUp(req: AuthedRequest, res: Response): Promise<void> {
        await this.step(req, res, 'picked-up')
    }

    /** POST /dispatch/missions/:id/complete — done, the cash collected: the ledger is written. */
    @Post('/dispatch/missions/:id/complete')
    @ShouldValidateYupForm(StepForm)
    @ShouldBeAuthenticated()
    public async complete(req: AuthedRequest, res: Response): Promise<void> {
        await this.step(req, res, 'complete')
    }

    /** POST /dispatch/missions/:id/withdraw — the driver gives the mission back: searching again, or to the staff if scheduled. */
    @Post('/dispatch/missions/:id/withdraw')
    @ShouldValidateYupForm(StepForm)
    @ShouldBeAuthenticated()
    public async withdraw(req: AuthedRequest, res: Response): Promise<void> {
        await this.step(req, res, 'withdraw')
    }

    /** POST /dispatch/missions/:id/cancel — `{ reason: 'no_show' }`, once the wait on the spot is over. */
    @Post('/dispatch/missions/:id/cancel')
    @ShouldValidateYupForm(StepForm)
    @ShouldBeAuthenticated()
    public async cancel(req: AuthedRequest, res: Response): Promise<void> {
        await this.step(req, res, 'cancel')
    }

    private async step(req: AuthedRequest, res: Response, step: MissionStep): Promise<void> {
        const form = (req.form ?? {}) as StepFormType
        await answer(res, async () => {
            const driver = await requireDriver(req.user.id)
            const mission = await missionStep(driver, idParam(req), step, { reason: form.reason ?? null, location: (form.location as any) ?? null })
            return { data: missionPayload(mission) }
        })
    }
}
