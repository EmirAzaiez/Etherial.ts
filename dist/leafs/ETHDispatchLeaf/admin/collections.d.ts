/** Registers what the project hasn't, each passed through `admin.extend`. */
export declare function registerDispatchCollections(adminLeaf: any): void;
/**
 * The Live Map: the drivers online and the missions under way, on one map.
 * The page's component (`dispatch-live-map`) lives in the shared back-office;
 * it reads the data through the admin's page endpoint
 * (`POST /admin/pages/dispatch-live-map/submit`), access checked there.
 */
export declare function registerLiveMapPage(adminLeaf: any): void;
/**
 * Once every collection exists: the customers and the drivers' accounts
 * become links to the accounts' collection, when the back-office lists them
 * and the models are linked. What `admin.extend` changed on a field stays.
 */
export declare function linkDispatchUsers(adminLeaf: any): void;
/** For the tests: forget what was registered. */
export declare function resetDispatchCollections(): void;
