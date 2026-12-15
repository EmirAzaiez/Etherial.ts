import { InferType } from 'yup';
export declare const DriverStatusForm: import("yup").ObjectSchema<{
    status: "available" | "offline";
    app_version: string;
}, import("yup").AnyObject, {
    status: undefined;
    app_version: undefined;
}, "">;
export type DriverStatusFormType = InferType<typeof DriverStatusForm>;
/** One position, or `locations`: a batch the app kept in the background (200 at most). */
export declare const LocationForm: import("yup").ObjectSchema<{
    lat: number;
    lng: number;
    heading: number;
    speed: number;
    accuracy: number;
    recorded_at: string;
    locations: {
        heading?: number;
        lat?: number;
        lng?: number;
        recorded_at?: string;
        speed?: number;
        accuracy?: number;
    }[];
}, import("yup").AnyObject, {
    lat: undefined;
    lng: undefined;
    heading: undefined;
    speed: undefined;
    accuracy: undefined;
    recorded_at: undefined;
    locations: any;
}, "">;
export type LocationFormType = InferType<typeof LocationForm>;
export declare const VehicleForm: import("yup").ObjectSchema<{
    vehicle_type: string;
    make: string;
    model: string;
    color: string;
    plate: string;
    year: number;
}, import("yup").AnyObject, {
    vehicle_type: undefined;
    make: undefined;
    model: undefined;
    color: undefined;
    plate: undefined;
    year: undefined;
}, "">;
export type VehicleFormType = InferType<typeof VehicleForm>;
export declare const ChooseVehicleForm: import("yup").ObjectSchema<{
    vehicle_id: number;
}, import("yup").AnyObject, {
    vehicle_id: undefined;
}, "">;
export type ChooseVehicleFormType = InferType<typeof ChooseVehicleForm>;
/** `media_id`: a file uploaded through ETHMediaLeaf. `expires_at`: ISO 8601, for the documents that expire. */
export declare const DocumentForm: import("yup").ObjectSchema<{
    type: string;
    media_id: number;
    vehicle_id: number;
    expires_at: string;
}, import("yup").AnyObject, {
    type: undefined;
    media_id: undefined;
    vehicle_id: undefined;
    expires_at: undefined;
}, "">;
export type DocumentFormType = InferType<typeof DocumentForm>;
/** A mission's step: a reason (`no_show` to cancel), and the position at that moment. */
export declare const StepForm: import("yup").ObjectSchema<{
    reason: string;
    location: {
        heading?: number;
        lat?: number;
        lng?: number;
        recorded_at?: string;
        speed?: number;
        accuracy?: number;
    };
}, import("yup").AnyObject, {
    reason: undefined;
    location: any;
}, "">;
export type StepFormType = InferType<typeof StepForm>;
