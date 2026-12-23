/**
 * A text through `admin.translate`; one with a unit in brackets the
 * project hasn't translated whole (`Cash to collect (XOF)`) keeps its unit:
 * `Montant à encaisser (XOF)`.
 */
export declare function said(text: string): string;
/**
 * A copy of a collection, a meta or a page, its words translated: plain
 * objects and arrays only. The models, the functions and the values pass as
 * they are.
 */
export declare function translated<T>(value: T): T;
