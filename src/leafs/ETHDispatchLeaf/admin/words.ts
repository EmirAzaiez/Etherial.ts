import { adminText } from '../services/options.js'

/** The keys whose text the staff reads: a field's label, a section's title, a confirmation's buttons. */
const SAID = new Set(['label', 'labelPlural', 'description', 'title', 'helpText', 'placeholder', 'message', 'confirmText', 'cancelText'])

/**
 * A text through `admin.translate`; one with a unit in brackets the
 * project hasn't translated whole (`Cash to collect (XOF)`) keeps its unit:
 * `Montant à encaisser (XOF)`.
 */
export function said(text: string): string {
    const whole = adminText(text)
    if (whole !== text) return whole
    const unit = /^(.*) \(([^()]+)\)$/.exec(text)
    return unit ? `${adminText(unit[1])} (${unit[2]})` : text
}

/**
 * A copy of a collection, a meta or a page, its words translated: plain
 * objects and arrays only. The models, the functions and the values pass as
 * they are.
 */
export function translated<T>(value: T): T {
    if (Array.isArray(value)) {
        return value.map((item) => translated(item)) as T
    }
    if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
        return value
    }
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
        out[key] = typeof item === 'string' && SAID.has(key) ? said(item) : translated(item)
    }
    return out as T
}
