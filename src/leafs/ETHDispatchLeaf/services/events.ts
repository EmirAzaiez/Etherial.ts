import etherial from 'etherial'
import type { Transaction } from 'sequelize'

import { DispatchNotice, sequelize, state } from './options.js'

/**
 * Runs `fn` inside `transaction` when the caller has one, in a new one
 * otherwise. The leaf's writes always run in a transaction: the after-commit
 * work (sockets, `notify`) hangs on it.
 */
export async function withTransaction<T>(transaction: Transaction | null | undefined, fn: (t: Transaction) => Promise<T>): Promise<T> {
    if (transaction) {
        return fn(transaction)
    }
    return sequelize().transaction((t: Transaction) => fn(t))
}

/** Runs `fn` once `transaction` commits, never if it rolls back. Its failure is logged, not thrown. */
export function afterCommit(transaction: Transaction, fn: () => unknown): void {
    transaction.afterCommit(async () => {
        try {
            await fn()
        } catch (err: any) {
            console.error('[ETHDispatchLeaf] After commit:', err?.message || err)
        }
    })
}

/** A socket event to an account's room (`user_<id>`). Without Reactive, nothing. */
export function emitToUser(userId: number | null | undefined, event: string, data: unknown): void {
    if (!userId) {
        return
    }
    const reactive = (etherial as any).reactive
    reactive?.emitToUser?.(userId, event, data)
}

/** The project's `notify`, in the background: once, never retried, its failure only logged. */
export function notify(notice: DispatchNotice): void {
    const send = state.config.notify
    if (!send || !notice.user_id) {
        return
    }
    Promise.resolve()
        .then(() => send(notice))
        .catch((err: any) => console.error(`[ETHDispatchLeaf] notify(${notice.kind}) failed:`, err?.message || err))
}

/** A row as the apps receive it. */
export const plain = (row: any): any => (row && typeof row.get === 'function' ? row.get({ plain: true }) : row)
