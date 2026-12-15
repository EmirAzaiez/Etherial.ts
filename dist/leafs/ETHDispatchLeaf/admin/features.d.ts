/**
 * The dispatch's actions and hooks, on the collections of `collections.ts`.
 * Registered before them: a collection resolves its hooks when registered.
 * Every action goes through the leaf's services: the same locks, the same
 * rules, the same notices as the apps.
 */
export declare const DISPATCH_ACTIONS: {
    readonly approveDriver: "dispatch:approve-driver";
    readonly suspendDriver: "dispatch:suspend-driver";
    readonly setOffline: "dispatch:set-offline";
    readonly settlement: "dispatch:record-settlement";
    readonly payout: "dispatch:record-payout";
    readonly adjust: "dispatch:adjust-balance";
    readonly approveVehicle: "dispatch:approve-vehicle";
    readonly rejectVehicle: "dispatch:reject-vehicle";
    readonly approveDocument: "dispatch:approve-document";
    readonly rejectDocument: "dispatch:reject-document";
    readonly assign: "dispatch:assign-driver";
    readonly restart: "dispatch:restart-search";
    readonly complete: "dispatch:complete-mission";
    readonly cancel: "dispatch:cancel-mission";
};
export declare function registerDispatchActions(adminLeaf: any): void;
/** What only the actions may change: never through an edit form, never deleted. */
export declare function registerDispatchHooks(adminLeaf: any): void;
