export type GeoPoint = {
    type: 'Point';
    coordinates: [number, number];
};
/** What the apps send: `{ lat, lng }`, `{ latitude, longitude }`, or GeoJSON. */
export type PointInput = {
    lat: number;
    lng: number;
} | {
    latitude: number;
    longitude: number;
} | GeoPoint;
/** The point as GeoJSON (longitude first), or null when it isn't one. */
export declare function toPoint(input: unknown): GeoPoint | null;
/** `toPoint`, or a 422 naming the field. */
export declare function requirePoint(input: unknown, field: string): GeoPoint;
/** `{ lat, lng }` for the apps, rounded to `decimals` (4 ≈ 11 m). */
export declare function latLng(point: GeoPoint | null | undefined, decimals?: number): {
    lat: number;
    lng: number;
} | null;
/**
 * The point as an SQL geography. Built from numbers checked by `toPoint`
 * only, never from text: nothing of the request reaches the SQL as is.
 */
export declare function geographySql(point: GeoPoint): string;
