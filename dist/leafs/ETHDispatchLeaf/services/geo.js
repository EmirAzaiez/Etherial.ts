import { DispatchError } from './errors.js';
const inRange = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
/** The point as GeoJSON (longitude first), or null when it isn't one. */
export function toPoint(input) {
    if (!input || typeof input !== 'object') {
        return null;
    }
    const value = input;
    let lat;
    let lng;
    if (value.type === 'Point' && Array.isArray(value.coordinates)) {
        lng = Number(value.coordinates[0]);
        lat = Number(value.coordinates[1]);
    }
    else if ('lat' in value || 'lng' in value) {
        lat = Number(value.lat);
        lng = Number(value.lng);
    }
    else {
        lat = Number(value.latitude);
        lng = Number(value.longitude);
    }
    if (!inRange(lat, lng)) {
        return null;
    }
    // No crs: Sequelize then writes it with ST_GeomFromGeoJSON, read as SRID 4326 by the geography column.
    return { type: 'Point', coordinates: [lng, lat] };
}
/** `toPoint`, or a 422 naming the field. */
export function requirePoint(input, field) {
    const point = toPoint(input);
    if (!point) {
        throw new DispatchError('invalid_point', 422, { field });
    }
    return point;
}
/** `{ lat, lng }` for the apps, rounded to `decimals` (4 ≈ 11 m). */
export function latLng(point, decimals) {
    if (!(point === null || point === void 0 ? void 0 : point.coordinates)) {
        return null;
    }
    const [lng, lat] = point.coordinates;
    if (decimals === undefined) {
        return { lat, lng };
    }
    const factor = Math.pow(10, decimals);
    return { lat: Math.round(lat * factor) / factor, lng: Math.round(lng * factor) / factor };
}
/**
 * The point as an SQL geography. Built from numbers checked by `toPoint`
 * only, never from text: nothing of the request reaches the SQL as is.
 */
export function geographySql(point) {
    const [lng, lat] = point.coordinates;
    if (!inRange(lat, lng)) {
        throw new Error('[ETHDispatchLeaf] geographySql: not a point');
    }
    return `ST_SetSRID(ST_MakePoint(${Number(lng)}, ${Number(lat)}), 4326)::geography`;
}
