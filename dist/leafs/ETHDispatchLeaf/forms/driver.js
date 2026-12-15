import { EtherialYup } from 'etherial/components/http/yup.validator';
const y = EtherialYup;
/** A position, as the driver app sends it. `recorded_at`: ISO 8601, the phone's time of the fix. */
const Position = y
    .object({
    lat: y.number().min(-90).max(90).required(),
    lng: y.number().min(-180).max(180).required(),
    heading: y.number().min(0).max(360).nullable().optional(),
    speed: y.number().min(0).nullable().optional(),
    accuracy: y.number().min(0).nullable().optional(),
    recorded_at: y.string().max(40).nullable().optional(),
})
    .noUnknown();
export const DriverStatusForm = y
    .object({
    status: y.string().oneOf(['available', 'offline']).required(),
    app_version: y.string().max(40).nullable().optional(),
})
    .required();
/** One position, or `locations`: a batch the app kept in the background (200 at most). */
export const LocationForm = y
    .object({
    lat: y.number().min(-90).max(90).optional(),
    lng: y.number().min(-180).max(180).optional(),
    heading: y.number().min(0).max(360).nullable().optional(),
    speed: y.number().min(0).nullable().optional(),
    accuracy: y.number().min(0).nullable().optional(),
    recorded_at: y.string().max(40).nullable().optional(),
    locations: y.array().of(Position).min(1).max(200).optional().default(undefined),
})
    .test('position', 'lat and lng, or locations', (value) => { var _a; return Boolean((_a = value === null || value === void 0 ? void 0 : value.locations) === null || _a === void 0 ? void 0 : _a.length) || (typeof (value === null || value === void 0 ? void 0 : value.lat) === 'number' && typeof (value === null || value === void 0 ? void 0 : value.lng) === 'number'); })
    .required();
export const VehicleForm = y
    .object({
    vehicle_type: y.string().max(40).nullable().optional(),
    make: y.string().max(60).required(),
    model: y.string().max(60).required(),
    color: y.string().max(40).nullable().optional(),
    plate: y.string().max(20).required(),
    year: y.number().integer().nullable().optional(),
})
    .required();
export const ChooseVehicleForm = y
    .object({
    vehicle_id: y.number().integer().positive().required(),
})
    .required();
/** `media_id`: a file uploaded through ETHMediaLeaf. `expires_at`: ISO 8601, for the documents that expire. */
export const DocumentForm = y
    .object({
    type: y.string().max(60).required(),
    media_id: y.number().integer().positive().required(),
    vehicle_id: y.number().integer().positive().nullable().optional(),
    expires_at: y.string().max(40).nullable().optional(),
})
    .required();
/** A mission's step: a reason (`no_show` to cancel), and the position at that moment. */
export const StepForm = y
    .object({
    reason: y.string().max(200).nullable().optional(),
    location: Position.nullable().optional().default(undefined),
})
    .required();
