import * as yup from 'yup'

import {
    approveDriver,
    recordCash,
    reviewDocument,
    reviewVehicle,
    setDriverOffline,
    staffAssign,
    staffCancel,
    staffComplete,
    staffMessage,
    staffRestartSearch,
    suspendDriver,
} from '../services/backoffice.js'
import { adminText, collectionNames, settings } from '../services/options.js'
import { translated } from './words.js'

/**
 * The dispatch's actions and hooks, on the collections of `collections.ts`.
 * Registered before them: a collection resolves its hooks when registered.
 * Every action goes through the leaf's services: the same locks, the same
 * rules, the same notices as the apps.
 */

export const DISPATCH_ACTIONS = {
    approveDriver: 'dispatch:approve-driver',
    suspendDriver: 'dispatch:suspend-driver',
    setOffline: 'dispatch:set-offline',
    settlement: 'dispatch:record-settlement',
    payout: 'dispatch:record-payout',
    adjust: 'dispatch:adjust-balance',
    approveVehicle: 'dispatch:approve-vehicle',
    rejectVehicle: 'dispatch:reject-vehicle',
    approveDocument: 'dispatch:approve-document',
    rejectDocument: 'dispatch:reject-document',
    assign: 'dispatch:assign-driver',
    restart: 'dispatch:restart-search',
    complete: 'dispatch:complete-mission',
    cancel: 'dispatch:cancel-mission',
} as const

const staffId = (req: any): number | null => (Number.isInteger(req?.user?.id) ? req.user.id : null)

/** The service's answer as the back-office wants it: its refusals in words, never a 500. */
async function run(fn: () => Promise<any>): Promise<{ success: boolean; data?: any; error?: string }> {
    try {
        const data = await fn()
        return { success: true, data: data && typeof data.get === 'function' ? { id: data.id } : data }
    } catch (err) {
        return { success: false, error: staffMessage(err) }
    }
}

/** A text field of a form: its label and its refusals in the project's words. */
function words(label: string, required = false) {
    const field = adminText(label)
    const text = yup
        .string()
        .max(255, adminText('{field}: {max} characters at most.', { field, max: 255 }))
        .label(field)
    return required ? text.required(adminText('{field} is required.', { field })) : text
}

/** A whole number: an amount in the currency's smallest unit, or an id. */
function number(field: string, { positive = true, required = true } = {}) {
    let value = yup
        .number()
        .typeError(adminText('{field} must be a number.', { field }))
        .integer(adminText('{field} must be a whole number.', { field }))
        .label(field)
    if (positive) value = value.positive(adminText('{field} must be above zero.', { field }))
    return required ? value.required(adminText('{field} is required.', { field })) : value.nullable()
}

const money = (label: string, positive = true) => number(`${adminText(label)} (${settings().currency})`, { positive })

export function registerDispatchActions(adminLeaf: any): void {
    const actions = adminLeaf.actions
    const register = (name: string, definition: any) => {
        if (!actions.get?.(name)) {
            actions.register(name, { ...definition, meta: translated(definition.meta) })
        }
    }

    // ── Drivers ──────────────────────────────────────────────────────────
    register(DISPATCH_ACTIONS.approveDriver, {
        meta: {
            label: 'Approve Driver',
            description: 'Let this driver work. They go online once their vehicle and documents are approved too.',
            icon: 'user-check',
            color: 'success',
            category: 'dispatch',
        },
        form: yup.object({ note: words('Note (optional)') }),
        handler: async (record: any, data: any, req: any) => run(() => approveDriver(record.id, { by: staffId(req), note: data?.note })),
    })

    register(DISPATCH_ACTIONS.suspendDriver, {
        meta: {
            label: 'Suspend Driver',
            description: 'Stop this driver. Online, they go offline at once; on a mission, at its end.',
            icon: 'user-x',
            color: 'danger',
            category: 'dispatch',
            confirm: {
                title: 'Suspend Driver',
                message: 'The driver stops receiving missions and is told why. Continue?',
                confirmText: 'Suspend',
                cancelText: 'Keep them',
            },
        },
        form: yup.object({ note: words('Reason, read by the driver', true) }),
        handler: async (record: any, data: any, req: any) => run(() => suspendDriver(record.id, { by: staffId(req), note: data?.note })),
    })

    register(DISPATCH_ACTIONS.setOffline, {
        meta: {
            label: 'Set Offline',
            description: 'Take an available driver offline: a phone left on, a driver who went home.',
            icon: 'power',
            color: 'warning',
            category: 'dispatch',
        },
        handler: async (record: any, _data: any, req: any) => run(() => setDriverOffline(record.id, { by: staffId(req) })),
    })

    register(DISPATCH_ACTIONS.settlement, {
        meta: {
            label: 'Record Cash Received',
            description: 'The driver handed over the cash they owe: their debt goes down by this amount.',
            icon: 'banknote',
            color: 'success',
            category: 'dispatch',
        },
        form: yup.object({
            amount: money('Amount received'),
            note: words('Note (receipt number…)'),
        }),
        handler: async (record: any, data: any, req: any) =>
            run(() => recordCash(record.id, 'settlement', Number(data?.amount), { by: staffId(req), note: data?.note })),
    })

    register(DISPATCH_ACTIONS.payout, {
        meta: {
            label: 'Record Payout',
            description: 'The platform paid the driver what it owed them: their balance goes down by this amount.',
            icon: 'hand-coins',
            color: 'primary',
            category: 'dispatch',
        },
        form: yup.object({
            amount: money('Amount paid'),
            note: words('Note (transfer reference…)'),
        }),
        handler: async (record: any, data: any, req: any) =>
            run(() => recordCash(record.id, 'payout', Number(data?.amount), { by: staffId(req), note: data?.note })),
    })

    register(DISPATCH_ACTIONS.adjust, {
        meta: {
            label: 'Adjust Balance',
            description: 'A correction: positive in the driver’s favour, negative against. The note is required.',
            icon: 'scale',
            color: 'warning',
            category: 'dispatch',
            confirm: {
                title: 'Adjust Balance',
                message: 'The line stays in the ledger with your name. Continue?',
                confirmText: 'Write it',
                cancelText: 'Cancel',
            },
        },
        form: yup.object({
            amount: money('Amount, negative to take off', false),
            note: words('Why', true),
        }),
        handler: async (record: any, data: any, req: any) =>
            run(() => recordCash(record.id, 'adjustment', Number(data?.amount), { by: staffId(req), note: data?.note })),
    })

    // ── Vehicles and documents ───────────────────────────────────────────
    register(DISPATCH_ACTIONS.approveVehicle, {
        meta: { label: 'Approve Vehicle', icon: 'check', color: 'success', category: 'dispatch', description: 'The vehicle may take missions.' },
        handler: async (record: any, _data: any, req: any) => run(() => reviewVehicle(record.id, 'approve', { by: staffId(req) })),
    })
    register(DISPATCH_ACTIONS.rejectVehicle, {
        meta: {
            label: 'Reject Vehicle',
            icon: 'x',
            color: 'danger',
            category: 'dispatch',
            description: 'The driver is told why; driving it, they go offline.',
        },
        form: yup.object({ reason: words('Reason, read by the driver', true) }),
        handler: async (record: any, data: any, req: any) => run(() => reviewVehicle(record.id, 'reject', { by: staffId(req), reason: data?.reason })),
    })
    register(DISPATCH_ACTIONS.approveDocument, {
        meta: { label: 'Approve Document', icon: 'check', color: 'success', category: 'dispatch', description: 'The document counts from now on.' },
        handler: async (record: any, _data: any, req: any) => run(() => reviewDocument(record.id, 'approve', { by: staffId(req) })),
    })
    register(DISPATCH_ACTIONS.rejectDocument, {
        meta: {
            label: 'Reject Document',
            icon: 'x',
            color: 'danger',
            category: 'dispatch',
            description: 'The driver is told why and sends another one.',
        },
        form: yup.object({ reason: words('Reason, read by the driver', true) }),
        handler: async (record: any, data: any, req: any) => run(() => reviewDocument(record.id, 'reject', { by: staffId(req), reason: data?.reason })),
    })

    // ── Missions ─────────────────────────────────────────────────────────
    register(DISPATCH_ACTIONS.assign, {
        meta: {
            label: 'Assign Driver',
            description: 'Give this scheduled mission to a driver (their id, from the Drivers list). Empty: take it back.',
            icon: 'user-plus',
            color: 'primary',
            category: 'dispatch',
        },
        form: yup.object({ driver_id: number(adminText('Driver id'), { required: false }) }),
        handler: async (record: any, data: any, req: any) =>
            run(() => staffAssign(record.id, data?.driver_id ? Number(data.driver_id) : null, { by: staffId(req) })),
    })
    register(DISPATCH_ACTIONS.restart, {
        meta: {
            label: 'Restart Search',
            description: 'Offer the mission to the drivers nearby again: now for a scheduled one, without the current driver otherwise.',
            icon: 'refresh-cw',
            color: 'warning',
            category: 'dispatch',
        },
        form: yup.object({ reason: words('Reason (optional)') }),
        handler: async (record: any, data: any, req: any) => run(() => staffRestartSearch(record.id, { by: staffId(req), reason: data?.reason })),
    })
    register(DISPATCH_ACTIONS.complete, {
        meta: {
            label: 'Complete Mission',
            description: 'For a driver who could not close it (no network, a dead phone). The cash is written in their ledger.',
            icon: 'flag',
            color: 'success',
            category: 'dispatch',
            confirm: {
                title: 'Complete Mission',
                message: 'The driver is recorded as having collected the cash. Continue?',
                confirmText: 'Complete',
                cancelText: 'Cancel',
            },
        },
        form: yup.object({ reason: words('Note (optional)') }),
        handler: async (record: any, data: any, req: any) => run(() => staffComplete(record.id, { by: staffId(req), reason: data?.reason })),
    })
    register(DISPATCH_ACTIONS.cancel, {
        meta: {
            label: 'Cancel Mission',
            description: 'The customer and the driver are told, with the reason.',
            icon: 'circle-x',
            color: 'danger',
            category: 'dispatch',
            confirm: {
                title: 'Cancel Mission',
                message: 'This cannot be undone. Continue?',
                confirmText: 'Cancel it',
                cancelText: 'Keep it',
            },
        },
        form: yup.object({ reason: words('Reason, read by the customer and the driver', true) }),
        handler: async (record: any, data: any, req: any) => run(() => staffCancel(record.id, { by: staffId(req), reason: data?.reason })),
    })
}

/** What only the actions may change: never through an edit form, never deleted. */
export function registerDispatchHooks(adminLeaf: any): void {
    const hooks = adminLeaf.hooks
    const names = collectionNames()
    const register = (name: string, hook: any) => {
        if (!hooks.has?.(name)) {
            hooks.register(name, hook)
        }
    }
    // `false` stops the delete: one record answers 400 delete_prevented, a bulk delete skips it.
    const never = (_why: string) => async () => false

    register('dispatch:drivers-guard', {
        collection: names.drivers,
        description: 'A driver is suspended, never deleted',
        beforeDelete: never('A driver is never deleted: their missions and ledger refer to them. Use "Suspend Driver".'),
    })
    register('dispatch:missions-guard', {
        collection: names.missions,
        description: 'A mission is cancelled, never deleted',
        beforeDelete: never('A mission is never deleted: use "Cancel Mission".'),
    })
    register('dispatch:ledger-guard', {
        collection: names.ledger,
        description: 'A ledger line is corrected by another line, never deleted',
        beforeDelete: never('A ledger line is never deleted: use "Adjust Balance" on the driver to correct it.'),
    })
    register('dispatch:vehicles-plate', {
        collection: names.vehicles,
        description: 'Plates in capitals; the approval only through the actions',
        beforeUpdate: async (_record: any, data: any) => {
            const { approval: _approval, driver_id: _driver, ...rest } = data ?? {}
            if (typeof rest.plate === 'string') {
                rest.plate = rest.plate.trim().toUpperCase()
            }
            return rest
        },
        beforeDelete: never('A vehicle is never deleted: its missions refer to it. Untick "In use" instead.'),
    })
}
