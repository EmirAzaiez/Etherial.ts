import type { Transaction } from 'sequelize';
import { Actor, ActorKind, DispatchNoticeKind, MachineSettings, Recipient } from './machine.js';
/** The project's model names, as registered in Sequelize. */
export interface DispatchModelNames {
    Driver: string;
    DriverVehicle: string;
    DriverDocument: string;
    DriverLocation: string;
    Mission: string;
    MissionStatusHistory: string;
    MissionOffer: string;
    MissionRoutePoint: string;
    DriverLedgerEntry: string;
}
/** The back-office names the leaf registers, each renamable through `admin.collections`. */
export interface DispatchCollectionNames {
    drivers: string;
    vehicles: string;
    documents: string;
    missions: string;
    offers: string;
    ledger: string;
}
export declare const LIVE_MAP_PAGE = "dispatch-live-map";
export interface VehicleTypeOption {
    key: string;
    label: string;
}
export interface DocumentOption {
    /** Stored in `driver_documents.type`: 'license'. */
    key: string;
    label: string;
    /** An expiry date is required, and past it the document no longer counts. */
    expires?: boolean;
    /** Asked for the active vehicle (registration, insurance), not for the driver. */
    perVehicle?: boolean;
}
/** A move of a mission, as `onTransition` receives it: inside the move's transaction. */
export interface TransitionChange {
    mission: any;
    from: string | null;
    to: string;
    actor: Actor;
    reason?: string | null;
    transaction: Transaction;
    /**
     * What `notify` will receive after the commit for this move, built in the
     * transaction: a project with an outbox writes them here, in the same
     * commit, and skips them in `notify` (they carry `transition`).
     */
    notices: DispatchNotice[];
}
/** What `notify` receives: after the commit, once, never retried. */
export interface DispatchNotice {
    kind: DispatchNoticeKind;
    /** Who it is for: the mission's customer or its driver. */
    to: Recipient;
    /** The account to reach: the customer's user id, or the driver's. */
    user_id: number | null;
    mission?: any;
    driver?: any;
    offer?: any;
    /** What else the kind needs: the balance and the limit for debt_limit_reached, the document… */
    data?: Record<string, unknown>;
    /** Set when a move of the mission sent it: the same notice reached `onTransition` first. */
    transition?: {
        from: string | null;
        to: string;
        actor: ActorKind;
    };
}
export interface ETHDispatchLeafConfig {
    /** The currency of the ledger and the missions' amounts: 'XOF', 'EUR'. Amounts are integers in its smallest unit. */
    currency: string;
    /** The project's model names, when they differ from the defaults: `{ Mission: 'Ride' }`. */
    models?: Partial<DispatchModelNames>;
    /** The vehicle types staff pick for a vehicle and a project asks for on a mission. Empty: no sorting by type. */
    vehicleTypes?: VehicleTypeOption[];
    /** The documents a driver needs, approved and valid, to go available. */
    documents?: DocumentOption[];
    /** The search for a driver. */
    search?: {
        /** Default 6000. */
        radiusMeters?: number;
        /** How many of the nearest drivers are read, before `canReceive` and `rank`. Default 5. */
        candidates?: number;
        /** An offer's life. Default 12. */
        offerSeconds?: number;
        /** A search with no driver after this goes no_driver. Default 60. */
        timeoutSeconds?: number;
        /** Drivers offered the mission at once. Default 1. */
        parallel?: number;
    };
    scheduled?: {
        /** An unassigned scheduled mission starts searching this long before its time. Default 20. */
        searchBeforeMinutes?: number;
        /** Its assigned driver may start it this long before. Default 45. */
        startBeforeMinutes?: number;
    };
    arrival?: {
        /** The driver declares arrival only this close to the point. Default 150. */
        pickupMeters?: number;
        dropoffMeters?: number;
        /** false: no at_dropoff, a passenger gets out without anyone waiting. Default true. */
        dropoff?: boolean;
        /** The wait on the spot before a no-show. Default 5. */
        waitMinutes?: number;
    };
    location?: {
        /** An older position doesn't count. Default 30. */
        freshSeconds?: number;
        /** An available driver silent this long goes offline. Default 5. */
        offlineAfterMinutes?: number;
    };
    ledger?: {
        /**
         * Past this debt the driver may no longer go available. None (or null): no limit.
         * A function is read at each check, so the limit can live in a back-office setting.
         */
        debtLimit?: number | null | (() => number | null | undefined | Promise<number | null | undefined>);
    };
    /** Why this driver may not go available, as a sentence for them, or null. Adds to the leaf's checks. */
    canGoOnline?: (driver: any, context: {
        appVersion?: string | null;
    }) => string | null | undefined | Promise<string | null | undefined>;
    /** Keeps a candidate out after the query. */
    canReceive?: (driver: any, mission: any) => boolean | Promise<boolean>;
    /** Orders the candidates. Default: the nearest first, as the crow flies. */
    rank?: (candidates: DispatchCandidate[], mission: any) => DispatchCandidate[] | Promise<DispatchCandidate[]>;
    /** false: this process doesn't run the dispatch task (a script, a test, a worker that runs it elsewhere). Default true. */
    task?: boolean;
    /** false: the driver app's routes are not mounted (the project writes its own on the services). Default true. */
    routes?: boolean;
    /**
     * Columns of the mission some apps must not receive (sockets and the driver routes send
     * every column of the project's mission otherwise):
     *  - client: the customer's live updates, `dispatch:mission` (Faster's share, the driver's earning);
     *  - driver: the driver's app, once the mission is theirs;
     *  - offer: also kept from an offered driver until they accept (the passenger's phone).
     */
    hiddenFields?: {
        client?: string[];
        driver?: string[];
        offer?: string[];
    };
    /** Runs inside the move's transaction, with the move's notices: an error cancels the move. */
    onTransition?: (change: TransitionChange) => unknown;
    /** Tells the customer or the driver. Runs after the commit; its failure never fails the write. */
    notify?: (notice: DispatchNotice) => unknown;
    admin?: {
        /** The sidebar group. Default 'Dispatch'. */
        group?: string;
        /** Changes a collection before it is registered; returns it, changed or replaced. */
        extend?: (name: string, collection: any) => any;
        /** The back-office names, when the project's differ. */
        collections?: Partial<DispatchCollectionNames>;
        /** The accounts: their model ('User'), their collection ('users') and what names one ('email'). */
        users?: {
            model?: string;
            collection?: string;
            displayField?: string;
            secondaryField?: string;
        };
        /**
         * Says the leaf's back-office words in the project's language: every
         * label, title, help text, action, form, refusal and staff alert. Given
         * the English text (`{name}` marks what is filled in after), returns
         * the translation, or nothing to keep the English.
         */
        translate?: (text: string) => string | null | undefined;
    };
}
/** A driver the search found: the row, and how far it is from the pickup. */
export interface DispatchCandidate {
    driver: any;
    distance_meters: number;
}
/** Every setting, with its default: what the services read. */
export interface DispatchSettings extends MachineSettings {
    currency: string;
    radiusMeters: number;
    candidates: number;
    offerSeconds: number;
    timeoutSeconds: number;
    parallel: number;
    pickupMeters: number;
    dropoffMeters: number;
    freshSeconds: number;
    offlineAfterMinutes: number;
}
/** The running leaf's config, for its controllers, hooks and services. */
export declare const state: {
    config: ETHDispatchLeafConfig;
};
export declare function settings(config?: ETHDispatchLeafConfig): DispatchSettings;
/**
 * The debt limit now, in the smallest unit of the currency; null: no limit. Read at each check
 * when the project gives a function. A function that fails or answers anything but a
 * non-negative integer means no limit, and says so in the log: a broken setting must not take
 * every driver offline.
 */
export declare function debtLimit(config?: ETHDispatchLeafConfig): Promise<number | null>;
/** Refuses a config the leaf can't run with, at boot rather than on the first mission. */
export declare function validateConfig(config: ETHDispatchLeafConfig): void;
/**
 * A back-office text through `admin.translate`, then its `{name}` filled from
 * `vars`: `adminText('Mission #{id}', { id: 4 })`.
 */
export declare function adminText(text: string, vars?: Record<string, unknown>): string;
/** The back-office names in use: the defaults, renamed by `admin.collections`. */
export declare function collectionNames(): DispatchCollectionNames;
export declare const sequelize: () => any;
/** The project's models, resolved by name: they exist once the database ran. */
export declare function dispatchModels(): Record<keyof DispatchModelNames, any>;
/** A model's table, quoted for a raw query. */
export declare function tableOf(model: any): string;
