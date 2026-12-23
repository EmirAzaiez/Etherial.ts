import { DispatchError } from './errors.js'

export type GeoPoint = { type: 'Point'; coordinates: [number, number] }

/** What the apps send: `{ lat, lng }`, `{ latitude, longitude }`, or GeoJSON. */
export type PointInput = { lat: number; lng: number } | { latitude: number; longitude: number } | GeoPoint

const inRange = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180

/** The point as GeoJSON (longitude first), or null when it isn't one. */
export function toPoint(input: unknown): GeoPoint | null {
    if (!input || typeof input !== 'object') {
        return null
    }
    const value = input as Record<string, any>
    let lat: number
    let lng: number
    if (value.type === 'Point' && Array.isArray(value.coordinates)) {
        lng = Number(value.coordinates[0])
        lat = Number(value.coordinates[1])
    } else if ('lat' in value || 'lng' in value) {
        lat = Number(value.lat)
        lng = Number(value.lng)
    } else {
        lat = Number(value.latitude)
        lng = Number(value.longitude)
    }
    if (!inRange(lat, lng)) {
        return null
    }
    // No crs: Sequelize then writes it with ST_GeomFromGeoJSON, read as SRID 4326 by the geography column.
    return { type: 'Point', coordinates: [lng, lat] }
}

/** `toPoint`, or a 422 naming the field. */
export function requirePoint(input: unknown, field: string): GeoPoint {
    const point = toPoint(input)
    if (!point) {
        throw new DispatchError('invalid_point', 422, { field })
    }
    return point
}

/** `{ lat, lng }` for the apps, rounded to `decimals` (4 ≈ 11 m). */
export function latLng(point: GeoPoint | null | undefined, decimals?: number): { lat: number; lng: number } | null {
    if (!point?.coordinates) {
        return null
    }
    const [lng, lat] = point.coordinates
    if (decimals === undefined) {
        return { lat, lng }
    }
    const factor = 10 ** decimals
    return { lat: Math.round(lat * factor) / factor, lng: Math.round(lng * factor) / factor }
}

/**
 * The point as an SQL geography. Built from numbers checked by `toPoint`
 * only, never from text: nothing of the request reaches the SQL as is.
 */
export function geographySql(point: GeoPoint): string {
    const [lng, lat] = point.coordinates
    if (!inRange(lat, lng)) {
        throw new Error('[ETHDispatchLeaf] geographySql: not a point')
    }
    return `ST_SetSRID(ST_MakePoint(${Number(lng)}, ${Number(lat)}), 4326)::geography`
}
