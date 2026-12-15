var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import { canAccessPage, resolveAccess, rolesConfig } from '../../ETHAdminLeaf/features/access.js';
import { LedgerEntryType } from '../models/DriverLedgerEntry.js';
import { VehicleApproval } from '../models/DriverVehicle.js';
import { liveMap } from '../services/driverApp.js';
import { DriverApproval, DriverStatus, MissionStatus, OfferStatus } from '../services/machine.js';
import { LIVE_MAP_PAGE, collectionNames, dispatchModels, sequelize, settings, state } from '../services/options.js';
import { said, translated } from './words.js';
import { DISPATCH_ACTIONS } from './features.js';
/**
 * The dispatch's back-office, in one sidebar group ("Dispatch"): the drivers
 * with their vehicles, documents and ledger, the missions with their offers
 * and history, and the Live Map. Nothing that moves a mission or a driver is
 * an edit: the actions do it, through the leaf's services. A collection the
 * project already registered is left alone; `admin.extend` changes one before
 * it is registered.
 */
const MISSION_STATUS_OPTIONS = [
    { value: MissionStatus.SCHEDULED, label: 'Scheduled', color: 'purple' },
    { value: MissionStatus.SEARCHING, label: 'Searching', color: 'yellow' },
    { value: MissionStatus.EN_ROUTE_TO_PICKUP, label: 'Driver on the way', color: 'blue' },
    { value: MissionStatus.AT_PICKUP, label: 'At pickup', color: 'blue' },
    { value: MissionStatus.EN_ROUTE_TO_DROPOFF, label: 'On board', color: 'cyan' },
    { value: MissionStatus.AT_DROPOFF, label: 'At drop-off', color: 'cyan' },
    { value: MissionStatus.COMPLETED, label: 'Completed', color: 'green' },
    { value: MissionStatus.CANCELLED, label: 'Cancelled', color: 'gray' },
    { value: MissionStatus.NO_DRIVER, label: 'No driver', color: 'red' },
];
const DRIVER_STATUS_OPTIONS = [
    { value: DriverStatus.AVAILABLE, label: 'Available', color: 'green' },
    { value: DriverStatus.ON_MISSION, label: 'On a mission', color: 'blue' },
    { value: DriverStatus.OFFLINE, label: 'Offline', color: 'gray' },
];
const DRIVER_APPROVAL_OPTIONS = [
    { value: DriverApproval.PENDING, label: 'To review', color: 'orange' },
    { value: DriverApproval.APPROVED, label: 'Approved', color: 'green' },
    { value: DriverApproval.SUSPENDED, label: 'Suspended', color: 'red' },
];
/** A vehicle's or a document's review: the same three words. */
const REVIEW_OPTIONS = [
    { value: VehicleApproval.PENDING, label: 'To review', color: 'orange' },
    { value: VehicleApproval.APPROVED, label: 'Approved', color: 'green' },
    { value: VehicleApproval.REJECTED, label: 'Rejected', color: 'red' },
];
const OFFER_STATUS_OPTIONS = [
    { value: OfferStatus.PENDING, label: 'Waiting', color: 'yellow' },
    { value: OfferStatus.ACCEPTED, label: 'Accepted', color: 'green' },
    { value: OfferStatus.DECLINED, label: 'Declined', color: 'red' },
    { value: OfferStatus.EXPIRED, label: 'No answer', color: 'gray' },
    { value: OfferStatus.CLOSED, label: 'Closed', color: 'gray' },
];
const LEDGER_TYPE_OPTIONS = [
    { value: LedgerEntryType.CASH_COLLECTED, label: 'Cash collected', color: 'orange' },
    { value: LedgerEntryType.CASH_PAID_OUT, label: 'Cash advanced', color: 'blue' },
    { value: LedgerEntryType.EARNING, label: 'Earning', color: 'green' },
    { value: LedgerEntryType.SETTLEMENT, label: 'Paid to the platform', color: 'green' },
    { value: LedgerEntryType.PAYOUT, label: 'Paid to the driver', color: 'purple' },
    { value: LedgerEntryType.ADJUSTMENT, label: 'Adjustment', color: 'gray' },
];
const ACTOR_OPTIONS = [
    { value: 'client', label: 'Customer', color: 'blue' },
    { value: 'driver', label: 'Driver', color: 'cyan' },
    { value: 'support', label: 'Staff', color: 'purple' },
    { value: 'system', label: 'System', color: 'gray' },
];
const usersOptions = () => {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
    return ({
        model: (_c = (_b = (_a = state.config.admin) === null || _a === void 0 ? void 0 : _a.users) === null || _b === void 0 ? void 0 : _b.model) !== null && _c !== void 0 ? _c : 'User',
        collection: (_f = (_e = (_d = state.config.admin) === null || _d === void 0 ? void 0 : _d.users) === null || _e === void 0 ? void 0 : _e.collection) !== null && _f !== void 0 ? _f : 'users',
        displayField: (_j = (_h = (_g = state.config.admin) === null || _g === void 0 ? void 0 : _g.users) === null || _h === void 0 ? void 0 : _h.displayField) !== null && _j !== void 0 ? _j : 'email',
        secondaryField: (_l = (_k = state.config.admin) === null || _k === void 0 ? void 0 : _k.users) === null || _l === void 0 ? void 0 : _l.secondaryField,
    });
};
/** A select from the config's list when there is one, free text otherwise. */
function chosenFrom(name, label, list, extra = {}) {
    return (list === null || list === void 0 ? void 0 : list.length)
        ? Object.assign({ name, type: 'select', label, filterable: true, options: list.map((o) => ({ value: o.key, label: o.label })) }, extra) : Object.assign({ name, type: 'string', label, filterable: true }, extra);
}
/** An amount in the smallest unit of the currency: 2500 is 2 500 XOF, or 25,00 EUR. */
const amount = (name, label, helpText) => (Object.assign({ name, type: 'integer', label: `${label} (${settings().currency})`, readonly: true, sortable: true }, (helpText ? { helpText } : {})));
const stamp = (name, label) => ({ name, type: 'datetime', label, readonly: true, sortable: true });
const ownCollections = new Set();
/** Registers what the project hasn't, each passed through `admin.extend`. */
export function registerDispatchCollections(adminLeaf) {
    var _a, _b, _c, _d, _e;
    const config = state.config;
    const group = (_b = (_a = config.admin) === null || _a === void 0 ? void 0 : _a.group) !== null && _b !== void 0 ? _b : 'Dispatch';
    const models = dispatchModels();
    const names = collectionNames();
    const register = (collection) => {
        var _a, _b, _c, _d;
        if ((_a = adminLeaf.getCollection) === null || _a === void 0 ? void 0 : _a.call(adminLeaf, collection.name))
            return;
        // In the project's words first: what `admin.extend` changes stays as it wrote it.
        const words = translated(collection);
        adminLeaf.registerCollection((_d = (_c = (_b = config.admin) === null || _b === void 0 ? void 0 : _b.extend) === null || _c === void 0 ? void 0 : _c.call(_b, collection.name, words)) !== null && _d !== void 0 ? _d : words);
        ownCollections.add(collection.name);
    };
    const vehicleType = (extra = {}) => chosenFrom('vehicle_type', 'Vehicle type', config.vehicleTypes, extra);
    const hasMedia = !!((_d = (_c = sequelize()) === null || _c === void 0 ? void 0 : _c.models) === null || _d === void 0 ? void 0 : _d.Media) && !!((_e = models.DriverDocument.associations) === null || _e === void 0 ? void 0 : _e.media);
    const driverRelation = (extra = {}) => (Object.assign({ name: 'driver_id', type: 'relation', label: 'Driver', filterable: true, relation: { collection: names.drivers, displayField: 'id' } }, extra));
    const missionRelation = (extra = {}) => (Object.assign({ name: 'mission_id', type: 'relation', label: 'Mission', filterable: true, relation: { collection: names.missions, displayField: 'id' } }, extra));
    const driverInclude = { association: 'driver', attributes: ['id'] };
    // ============================================
    // Drivers: who drives, approved or not, online or not.
    // ============================================
    register({
        name: names.drivers,
        model: models.Driver,
        crud: ['list', 'show'],
        actions: [
            DISPATCH_ACTIONS.approveDriver,
            DISPATCH_ACTIONS.suspendDriver,
            DISPATCH_ACTIONS.setOffline,
            DISPATCH_ACTIONS.settlement,
            DISPATCH_ACTIONS.payout,
            DISPATCH_ACTIONS.adjust,
        ],
        exportable: true,
        meta: {
            label: 'Driver',
            labelPlural: 'Drivers',
            icon: 'users',
            description: 'The drivers, their approval and their cash',
            group,
            order: 2,
            showInDashboard: true,
        },
        fields: [
            { name: 'id', type: 'integer', label: 'Driver #', readonly: true, sortable: true },
            { name: 'user_id', type: 'integer', label: 'Account', readonly: true, filterable: true },
            {
                name: 'approval',
                type: 'select',
                label: 'Approval',
                filterable: true,
                options: DRIVER_APPROVAL_OPTIONS,
                helpText: 'Changed by the actions only. Approved, the driver goes online once their vehicle and documents are approved too.',
            },
            { name: 'approval_note', type: 'string', label: 'Note', readonly: true, helpText: 'The reason of a suspension, read by the driver.' },
            stamp('approved_at', 'Approved at'),
            {
                name: 'status',
                type: 'select',
                label: 'Status',
                filterable: true,
                options: DRIVER_STATUS_OPTIONS,
                helpText: 'Set by the driver’s app and the missions. "Set Offline" takes an available driver off.',
            },
            stamp('status_changed_at', 'Status since'),
            {
                name: 'active_vehicle_id',
                type: 'relation',
                label: 'Driving',
                readonly: true,
                relation: { collection: names.vehicles, displayField: 'plate' },
            },
            { name: 'app_version', type: 'string', label: 'App version', readonly: true },
            stamp('created_at', 'Signed up'),
        ],
        views: {
            list: {
                fields: ['id', 'user_id', 'approval', 'status', 'active_vehicle_id', 'status_changed_at', 'created_at'],
                sort: { field: 'id', direction: 'desc' },
                search: ['approval_note'],
                filters: ['approval', 'status', 'user_id'],
                include: [{ association: 'active_vehicle', attributes: ['id', 'plate'] }],
            },
            show: {
                layout: 'sections',
                sections: [
                    { title: 'Driver', fields: ['user_id', 'approval', 'approval_note', 'approved_at', 'created_at'] },
                    { title: 'Now', fields: ['status', 'status_changed_at', 'active_vehicle_id', 'app_version'] },
                ],
                collections: [
                    {
                        name: names.vehicles,
                        title: 'Vehicles',
                        model: models.DriverVehicle,
                        foreignKey: 'driver_id',
                        fields: ['id', 'plate', 'make', 'model', 'vehicle_type', 'approval', 'active'],
                        sort: { field: 'id', direction: 'desc' },
                        limit: 10,
                    },
                    {
                        name: names.documents,
                        title: 'Documents',
                        model: models.DriverDocument,
                        foreignKey: 'driver_id',
                        fields: ['id', 'type', 'vehicle_id', 'expires_at', 'approval', 'created_at'],
                        sort: { field: 'created_at', direction: 'desc' },
                        limit: 20,
                    },
                    {
                        name: names.ledger,
                        title: 'Ledger',
                        model: models.DriverLedgerEntry,
                        foreignKey: 'driver_id',
                        fields: ['id', 'created_at', 'type', 'amount', 'mission_id', 'note'],
                        sort: { field: 'id', direction: 'desc' },
                        limit: 25,
                    },
                    {
                        name: names.missions,
                        title: 'Missions',
                        model: models.Mission,
                        foreignKey: 'driver_id',
                        fields: ['id', 'created_at', 'status', 'pickup_address', 'dropoff_address', 'cash_to_collect'],
                        sort: { field: 'id', direction: 'desc' },
                        limit: 20,
                    },
                ],
                include: [{ association: 'active_vehicle', attributes: ['id', 'plate'] }],
            },
        },
    });
    // ============================================
    // Vehicles: what the drivers drive. The staff checks and types them.
    // ============================================
    register({
        name: names.vehicles,
        model: models.DriverVehicle,
        crud: ['list', 'show', 'update'],
        actions: [DISPATCH_ACTIONS.approveVehicle, DISPATCH_ACTIONS.rejectVehicle],
        exportable: true,
        meta: {
            label: 'Vehicle',
            labelPlural: 'Vehicles',
            icon: 'car',
            description: 'The drivers’ vehicles, to check',
            group,
            order: 3,
        },
        fields: [
            { name: 'id', type: 'integer', readonly: true, sortable: true },
            driverRelation({ readonly: true }),
            { name: 'plate', type: 'string', label: 'Plate', required: true, searchable: true, sortable: true, col: 6 },
            vehicleType({ col: 6, helpText: 'Decides which missions it is offered: set it when you approve the vehicle.' }),
            { name: 'make', type: 'string', label: 'Make', searchable: true, col: 6 },
            { name: 'model', type: 'string', label: 'Model', searchable: true, col: 6 },
            { name: 'color', type: 'string', label: 'Colour', col: 6 },
            { name: 'year', type: 'integer', label: 'Year', col: 6 },
            { name: 'approval', type: 'select', label: 'Approval', filterable: true, readonly: true, options: REVIEW_OPTIONS },
            { name: 'rejection_reason', type: 'string', label: 'Why rejected', readonly: true },
            {
                name: 'active',
                type: 'boolean',
                label: 'In use',
                filterable: true,
                helpText: 'Untick it for a vehicle sold or broken: it stays for the missions it drove.',
            },
            stamp('created_at', 'Added'),
        ],
        views: {
            list: {
                fields: ['id', 'plate', 'make', 'model', 'vehicle_type', 'driver_id', 'approval', 'active'],
                sort: { field: 'id', direction: 'desc' },
                search: ['plate', 'make', 'model'],
                filters: ['approval', 'vehicle_type', 'active', 'driver_id'],
                include: [driverInclude],
            },
            show: {
                layout: 'sections',
                sections: [
                    { title: 'Vehicle', fields: ['plate', 'vehicle_type', 'make', 'model', 'color', 'year'] },
                    { title: 'Review', fields: ['driver_id', 'approval', 'rejection_reason', 'active', 'created_at'] },
                ],
                collections: [
                    {
                        name: names.documents,
                        title: 'Documents',
                        model: models.DriverDocument,
                        foreignKey: 'vehicle_id',
                        fields: ['id', 'type', 'expires_at', 'approval', 'created_at'],
                        sort: { field: 'created_at', direction: 'desc' },
                        limit: 20,
                    },
                ],
                include: [driverInclude],
            },
            edit: { fields: ['plate', 'vehicle_type', 'make', 'model', 'color', 'year', 'active'] },
        },
    });
    // ============================================
    // Documents: licences, insurance… sent from the app, checked here.
    // ============================================
    const documentInclude = [
        driverInclude,
        { association: 'vehicle', attributes: ['id', 'plate'] },
        ...(hasMedia ? [{ association: 'media' }] : []),
    ];
    register({
        name: names.documents,
        model: models.DriverDocument,
        crud: ['list', 'show'],
        actions: [DISPATCH_ACTIONS.approveDocument, DISPATCH_ACTIONS.rejectDocument],
        meta: {
            label: 'Document',
            labelPlural: 'Documents',
            icon: 'file-check',
            description: 'The drivers’ papers, to check',
            group,
            order: 4,
        },
        fields: [
            { name: 'id', type: 'integer', readonly: true, sortable: true },
            driverRelation({ readonly: true }),
            {
                name: 'vehicle_id',
                type: 'relation',
                label: 'Vehicle',
                readonly: true,
                relation: { collection: names.vehicles, displayField: 'plate' },
            },
            chosenFrom('type', 'Document', config.documents, { readonly: true }),
            hasMedia
                ? { name: 'media_id', type: 'file', label: 'File', readonly: true }
                : { name: 'media_id', type: 'integer', label: 'File #', readonly: true },
            { name: 'expires_at', type: 'date', label: 'Expires', readonly: true, sortable: true },
            { name: 'approval', type: 'select', label: 'Approval', filterable: true, readonly: true, options: REVIEW_OPTIONS },
            { name: 'rejection_reason', type: 'string', label: 'Why rejected', readonly: true },
            stamp('expiry_notified_at', 'Expiry warned at'),
            stamp('created_at', 'Sent'),
        ],
        views: {
            list: {
                fields: ['id', 'type', 'driver_id', 'vehicle_id', 'expires_at', 'approval', 'created_at'],
                sort: { field: 'created_at', direction: 'desc' },
                search: ['rejection_reason'],
                filters: ['approval', 'type', 'driver_id'],
                include: documentInclude.filter((i) => i.association !== 'media'),
            },
            show: {
                layout: 'sections',
                sections: [
                    { title: 'Document', fields: ['type', 'media_id', 'expires_at'] },
                    { title: 'Review', fields: ['driver_id', 'vehicle_id', 'approval', 'rejection_reason', 'expiry_notified_at', 'created_at'] },
                ],
                include: documentInclude,
            },
        },
    });
    // ============================================
    // Missions: every request, from the search to the end.
    // ============================================
    const missionInclude = [driverInclude];
    register({
        name: names.missions,
        model: models.Mission,
        crud: ['list', 'show'],
        actions: [DISPATCH_ACTIONS.assign, DISPATCH_ACTIONS.restart, DISPATCH_ACTIONS.complete, DISPATCH_ACTIONS.cancel],
        exportable: true,
        meta: {
            label: 'Mission',
            labelPlural: 'Missions',
            icon: 'route',
            description: 'Every ride or delivery, live and past',
            group,
            order: 1,
            showInDashboard: true,
        },
        fields: [
            { name: 'id', type: 'integer', label: 'Mission #', readonly: true, sortable: true },
            { name: 'status', type: 'select', label: 'Status', filterable: true, readonly: true, options: MISSION_STATUS_OPTIONS },
            { name: 'user_id', type: 'integer', label: 'Customer', readonly: true, filterable: true },
            driverRelation({ readonly: true }),
            vehicleType({ readonly: true }),
            stamp('scheduled_at', 'Booked for'),
            { name: 'pickup_address', type: 'string', label: 'Pickup', readonly: true, searchable: true },
            { name: 'pickup_note', type: 'text', label: 'Pickup note', readonly: true },
            { name: 'dropoff_address', type: 'string', label: 'Drop-off', readonly: true, searchable: true },
            { name: 'dropoff_note', type: 'text', label: 'Drop-off note', readonly: true },
            amount('cash_to_collect', 'Cash to collect', 'What the driver takes from the customer.'),
            amount('cash_to_pay', 'Cash to advance', 'What the driver pays on the way (a meal at the restaurant).'),
            amount('driver_earning', 'Driver’s share'),
            { name: 'cancelled_by', type: 'select', label: 'Cancelled by', readonly: true, filterable: true, options: ACTOR_OPTIONS },
            { name: 'cancel_reason', type: 'string', label: 'Why cancelled', readonly: true },
            stamp('search_started_at', 'Search started'),
            stamp('accepted_at', 'Accepted'),
            stamp('arrived_at_pickup_at', 'At pickup'),
            stamp('picked_up_at', 'Picked up'),
            stamp('arrived_at_dropoff_at', 'At drop-off'),
            stamp('completed_at', 'Completed'),
            stamp('cancelled_at', 'Cancelled'),
            stamp('created_at', 'Requested'),
        ],
        views: {
            list: {
                fields: ['id', 'created_at', 'status', 'vehicle_type', 'user_id', 'driver_id', 'pickup_address', 'dropoff_address', 'cash_to_collect', 'scheduled_at'],
                sort: { field: 'id', direction: 'desc' },
                search: ['pickup_address', 'dropoff_address', 'cancel_reason'],
                filters: ['status', 'vehicle_type', 'user_id', 'driver_id', 'cancelled_by'],
                include: missionInclude,
            },
            show: {
                layout: 'sections',
                sections: [
                    { title: 'Mission', fields: ['status', 'vehicle_type', 'scheduled_at', 'user_id', 'driver_id'] },
                    { title: 'Route', fields: ['pickup_address', 'pickup_note', 'dropoff_address', 'dropoff_note'] },
                    { title: 'Cash', fields: ['cash_to_collect', 'cash_to_pay', 'driver_earning'] },
                    {
                        title: 'Timeline',
                        fields: ['created_at', 'search_started_at', 'accepted_at', 'arrived_at_pickup_at', 'picked_up_at', 'arrived_at_dropoff_at', 'completed_at', 'cancelled_at', 'cancelled_by', 'cancel_reason'],
                    },
                ],
                collections: [
                    {
                        name: 'dispatch-mission-history',
                        title: 'History',
                        model: models.MissionStatusHistory,
                        foreignKey: 'mission_id',
                        fields: ['created_at', 'from_status', 'to_status', 'actor', 'actor_id', 'driver_id', 'reason'],
                        sort: { field: 'id', direction: 'asc' },
                        limit: 50,
                    },
                    {
                        name: names.offers,
                        title: 'Offers',
                        model: models.MissionOffer,
                        foreignKey: 'mission_id',
                        fields: ['id', 'driver_id', 'status', 'distance_meters', 'created_at', 'responded_at'],
                        sort: { field: 'id', direction: 'desc' },
                        limit: 25,
                    },
                    {
                        name: names.ledger,
                        title: 'Ledger',
                        model: models.DriverLedgerEntry,
                        foreignKey: 'mission_id',
                        fields: ['id', 'driver_id', 'type', 'amount', 'created_at'],
                        sort: { field: 'id', direction: 'asc' },
                        limit: 10,
                    },
                ],
                include: missionInclude,
            },
        },
    });
    // ============================================
    // Offers: who was asked, who answered.
    // ============================================
    register({
        name: names.offers,
        model: models.MissionOffer,
        crud: ['list', 'show'],
        meta: {
            label: 'Offer',
            labelPlural: 'Offers',
            icon: 'send',
            description: 'Each mission offered to a driver, and the answer',
            group,
            order: 6,
        },
        fields: [
            { name: 'id', type: 'integer', readonly: true, sortable: true },
            missionRelation({ readonly: true }),
            driverRelation({ readonly: true }),
            { name: 'status', type: 'select', label: 'Answer', filterable: true, readonly: true, options: OFFER_STATUS_OPTIONS },
            { name: 'distance_meters', type: 'integer', label: 'Distance (m)', readonly: true, sortable: true },
            stamp('created_at', 'Offered'),
            stamp('expires_at', 'Expires'),
            stamp('responded_at', 'Answered'),
        ],
        views: {
            list: {
                fields: ['id', 'mission_id', 'driver_id', 'status', 'distance_meters', 'created_at', 'responded_at'],
                sort: { field: 'id', direction: 'desc' },
                filters: ['status', 'mission_id', 'driver_id'],
                include: [driverInclude, { association: 'mission', attributes: ['id'] }],
            },
            show: {
                layout: 'sections',
                sections: [{ title: 'Offer', fields: ['mission_id', 'driver_id', 'status', 'distance_meters', 'created_at', 'expires_at', 'responded_at'] }],
                include: [driverInclude, { association: 'mission', attributes: ['id'] }],
            },
        },
    });
    // ============================================
    // The ledger: every franc between the platform and a driver.
    // ============================================
    register({
        name: names.ledger,
        model: models.DriverLedgerEntry,
        crud: ['list', 'show'],
        exportable: true,
        meta: {
            label: 'Ledger Entry',
            labelPlural: 'Ledger',
            icon: 'wallet',
            description: 'The cash between the platform and the drivers. Positive: owed to the driver; negative: owed by them',
            group,
            order: 5,
        },
        fields: [
            { name: 'id', type: 'integer', readonly: true, sortable: true },
            driverRelation({ readonly: true }),
            missionRelation({ readonly: true }),
            { name: 'type', type: 'select', label: 'Type', filterable: true, readonly: true, options: LEDGER_TYPE_OPTIONS },
            {
                name: 'amount',
                type: 'integer',
                label: 'Amount',
                readonly: true,
                sortable: true,
                helpText: 'In the smallest unit of the currency. Positive, in the driver’s favour; negative, what they owe.',
            },
            { name: 'currency', type: 'string', label: 'Currency', readonly: true },
            { name: 'note', type: 'string', label: 'Note', readonly: true, searchable: true },
            { name: 'created_by', type: 'integer', label: 'Written by', readonly: true, helpText: 'The staff member, for a line written from here.' },
            stamp('created_at', 'Date'),
        ],
        views: {
            list: {
                fields: ['id', 'created_at', 'driver_id', 'type', 'amount', 'mission_id', 'note', 'created_by'],
                sort: { field: 'id', direction: 'desc' },
                search: ['note'],
                filters: ['type', 'driver_id', 'mission_id', 'created_by'],
                include: [driverInclude, { association: 'mission', attributes: ['id'] }],
            },
            show: {
                layout: 'sections',
                sections: [{ title: 'Line', fields: ['driver_id', 'type', 'amount', 'currency', 'mission_id', 'note', 'created_by', 'created_at'] }],
                include: [driverInclude, { association: 'mission', attributes: ['id'] }],
            },
        },
    });
}
/**
 * The Live Map: the drivers online and the missions under way, on one map.
 * The page's component (`dispatch-live-map`) lives in the shared back-office;
 * it reads the data through the admin's page endpoint
 * (`POST /admin/pages/dispatch-live-map/submit`), access checked there.
 */
export function registerLiveMapPage(adminLeaf) {
    var _a, _b, _c;
    if ((_a = adminLeaf.getPage) === null || _a === void 0 ? void 0 : _a.call(adminLeaf, LIVE_MAP_PAGE))
        return;
    adminLeaf.registerPage({
        name: LIVE_MAP_PAGE,
        title: said('Live Map'),
        icon: 'map',
        group: (_c = (_b = state.config.admin) === null || _b === void 0 ? void 0 : _b.group) !== null && _c !== void 0 ? _c : 'Dispatch',
        order: 0,
        component: LIVE_MAP_PAGE,
        showInMenu: true,
        canAccess: (user) => __awaiter(this, void 0, void 0, function* () { return rolesConfig() ? canAccessPage(yield resolveAccess(user), LIVE_MAP_PAGE) : !!(yield adminLeaf.canAccessAdmin(user)); }),
    });
    adminLeaf.registerPageFormHandler(LIVE_MAP_PAGE, () => __awaiter(this, void 0, void 0, function* () { return liveMap(); }));
}
/**
 * Once every collection exists: the customers and the drivers' accounts
 * become links to the accounts' collection, when the back-office lists them
 * and the models are linked. What `admin.extend` changed on a field stays.
 */
export function linkDispatchUsers(adminLeaf) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const users = usersOptions();
    if (!((_a = adminLeaf.getCollection) === null || _a === void 0 ? void 0 : _a.call(adminLeaf, users.collection)))
        return;
    const models = dispatchModels();
    const names = collectionNames();
    for (const [name, model, label] of [
        [names.drivers, models.Driver, 'Account'],
        [names.missions, models.Mission, 'Customer'],
    ]) {
        if (!ownCollections.has(name) || !((_b = model.associations) === null || _b === void 0 ? void 0 : _b.user))
            continue;
        const collection = adminLeaf.getCollection(name);
        const at = (_d = (_c = collection === null || collection === void 0 ? void 0 : collection.fields) === null || _c === void 0 ? void 0 : _c.findIndex((f) => f.name === 'user_id' && f.type === 'integer')) !== null && _d !== void 0 ? _d : -1;
        if (at < 0)
            continue;
        collection.fields[at] = Object.assign(Object.assign({ label: said(label) }, collection.fields[at]), { type: 'relation', relation: { collection: users.collection, displayField: users.displayField, secondaryField: users.secondaryField, searchable: true } });
        // The relation shows the account's name: the list and the page load it.
        const include = { association: 'user', attributes: ['id', users.displayField, ...(users.secondaryField ? [users.secondaryField] : [])] };
        for (const view of [(_e = collection.views) === null || _e === void 0 ? void 0 : _e.list, (_f = collection.views) === null || _f === void 0 ? void 0 : _f.show]) {
            if (view && !((_g = view.include) !== null && _g !== void 0 ? _g : []).some((i) => i.association === 'user')) {
                view.include = [...((_h = view.include) !== null && _h !== void 0 ? _h : []), include];
            }
        }
    }
}
/** For the tests: forget what was registered. */
export function resetDispatchCollections() {
    ownCollections.clear();
}
