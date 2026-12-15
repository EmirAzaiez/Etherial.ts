import etherial from 'etherial';
import { collectionNames } from './options.js';
/**
 * Tells the staff in the back-office's bell: whoever may change the
 * collection's records. Nothing without the admin leaf or its notifications;
 * a failure is logged, never thrown: the driver's request already succeeded.
 */
export function tellStaff(input) {
    var _a;
    const adminLeaf = etherial.eth_admin_leaf;
    if (!(adminLeaf === null || adminLeaf === void 0 ? void 0 : adminLeaf.notify) || ((_a = adminLeaf.notificationsEnabled) === null || _a === void 0 ? void 0 : _a.call(adminLeaf)) === false) {
        return;
    }
    const collection = collectionNames()[input.collection];
    Promise.resolve()
        .then(() => adminLeaf.notify({
        to: { permission: { collection, permission: 'update' } },
        type: input.type,
        title: input.title,
        body: input.body,
        link: `/${collection}/${input.recordId}`,
        collection,
        recordId: input.recordId,
        data: input.data,
    }))
        .catch((err) => console.error(`[ETHDispatchLeaf] Staff notification "${input.type}" failed:`, (err === null || err === void 0 ? void 0 : err.message) || err));
}
