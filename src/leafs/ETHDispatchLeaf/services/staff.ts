import etherial from 'etherial'

import { collectionNames, DispatchCollectionNames } from './options.js'

/**
 * Tells the staff in the back-office's bell: whoever may change the
 * collection's records. Nothing without the admin leaf or its notifications;
 * a failure is logged, never thrown: the driver's request already succeeded.
 */
export function tellStaff(input: {
    collection: keyof DispatchCollectionNames
    recordId: number
    type: string
    title: string
    body?: string
    data?: Record<string, unknown>
}): void {
    const adminLeaf = (etherial as any).eth_admin_leaf
    if (!adminLeaf?.notify || adminLeaf.notificationsEnabled?.() === false) {
        return
    }
    const collection = collectionNames()[input.collection]
    Promise.resolve()
        .then(() =>
            adminLeaf.notify({
                to: { permission: { collection, permission: 'update' } },
                type: input.type,
                title: input.title,
                body: input.body,
                link: `/${collection}/${input.recordId}`,
                collection,
                recordId: input.recordId,
                data: input.data,
            })
        )
        .catch((err: any) => console.error(`[ETHDispatchLeaf] Staff notification "${input.type}" failed:`, err?.message || err))
}
