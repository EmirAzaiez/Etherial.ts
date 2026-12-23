import { DispatchCollectionNames } from './options.js';
/**
 * Tells the staff in the back-office's bell: whoever may change the
 * collection's records. Nothing without the admin leaf or its notifications;
 * a failure is logged, never thrown: the driver's request already succeeded.
 */
export declare function tellStaff(input: {
    collection: keyof DispatchCollectionNames;
    recordId: number;
    type: string;
    title: string;
    body?: string;
    data?: Record<string, unknown>;
}): void;
