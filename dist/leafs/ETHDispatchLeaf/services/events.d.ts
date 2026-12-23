import type { Transaction } from 'sequelize';
import { DispatchNotice } from './options.js';
/**
 * Runs `fn` inside `transaction` when the caller has one, in a new one
 * otherwise. The leaf's writes always run in a transaction: the after-commit
 * work (sockets, `notify`) hangs on it.
 */
export declare function withTransaction<T>(transaction: Transaction | null | undefined, fn: (t: Transaction) => Promise<T>): Promise<T>;
/** Runs `fn` once `transaction` commits, never if it rolls back. Its failure is logged, not thrown. */
export declare function afterCommit(transaction: Transaction, fn: () => unknown): void;
/** A socket event to an account's room (`user_<id>`). Without Reactive, nothing. */
export declare function emitToUser(userId: number | null | undefined, event: string, data: unknown): void;
/** The project's `notify`, in the background: once, never retried, its failure only logged. */
export declare function notify(notice: DispatchNotice): void;
/** A row as the apps receive it. */
export declare const plain: (row: any) => any;
