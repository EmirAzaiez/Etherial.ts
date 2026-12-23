var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import etherial from 'etherial';
import { sequelize, state } from './options.js';
/**
 * Runs `fn` inside `transaction` when the caller has one, in a new one
 * otherwise. The leaf's writes always run in a transaction: the after-commit
 * work (sockets, `notify`) hangs on it.
 */
export function withTransaction(transaction, fn) {
    return __awaiter(this, void 0, void 0, function* () {
        if (transaction) {
            return fn(transaction);
        }
        return sequelize().transaction((t) => fn(t));
    });
}
/** Runs `fn` once `transaction` commits, never if it rolls back. Its failure is logged, not thrown. */
export function afterCommit(transaction, fn) {
    transaction.afterCommit(() => __awaiter(this, void 0, void 0, function* () {
        try {
            yield fn();
        }
        catch (err) {
            console.error('[ETHDispatchLeaf] After commit:', (err === null || err === void 0 ? void 0 : err.message) || err);
        }
    }));
}
/** A socket event to an account's room (`user_<id>`). Without Reactive, nothing. */
export function emitToUser(userId, event, data) {
    var _a;
    if (!userId) {
        return;
    }
    const reactive = etherial.reactive;
    (_a = reactive === null || reactive === void 0 ? void 0 : reactive.emitToUser) === null || _a === void 0 ? void 0 : _a.call(reactive, userId, event, data);
}
/** The project's `notify`, in the background: once, never retried, its failure only logged. */
export function notify(notice) {
    const send = state.config.notify;
    if (!send || !notice.user_id) {
        return;
    }
    Promise.resolve()
        .then(() => send(notice))
        .catch((err) => console.error(`[ETHDispatchLeaf] notify(${notice.kind}) failed:`, (err === null || err === void 0 ? void 0 : err.message) || err));
}
/** A row as the apps receive it. */
export const plain = (row) => (row && typeof row.get === 'function' ? row.get({ plain: true }) : row);
