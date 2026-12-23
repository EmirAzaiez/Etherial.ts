import { Server, Socket } from 'socket.io';
import { IEtherialModule } from '../../index.js';
interface ReactiveListener {
    event: string;
    callback: (data: any, socket: Socket) => void | Promise<void>;
}
interface SocketMiddleware {
    (socket: Socket, next: (err?: Error) => void): void;
}
export interface ReactiveConfig {
    cors?: {
        origin: string | string[];
        methods?: string[];
        credentials?: boolean;
    };
    pingInterval?: number;
    pingTimeout?: number;
    maxHttpBufferSize?: number;
}
interface ConnectedUser {
    socketId: string;
    deviceId?: string;
    userId?: string | number;
    rooms: Set<string>;
    connectedAt: Date;
    lastActivity: Date;
}
export declare class Reactive implements IEtherialModule {
    io: Server | null;
    private config;
    private connectedSockets;
    private deviceToSocket;
    private expiryTimers;
    private middlewares;
    private globalListeners;
    constructor(config?: ReactiveConfig);
    /**
     * Add middleware to be executed on each socket connection
     */
    useMiddleware(middleware: SocketMiddleware): this;
    /**
     * Add global listener for all sockets
     */
    on(event: string, callback: (data: any, socket: Socket) => void | Promise<void>): this;
    /**
     * Start listening for socket connections
     */
    listen(listeners?: ReactiveListener[]): Promise<boolean>;
    /**
     * Handle new socket connection
     */
    private handleConnection;
    /**
     * The account a token opens, or null. With an auth checker (setAuthChecker), the same checks
     * as an HTTP request: the signature and the expiry, the account still there and allowed, and
     * the token version (a token revoked by bumping token_version is refused). Without one, the
     * signature and the expiry only, as before.
     */
    private userIdFromToken;
    /**
     * Ends the socket's session when its token expires (`exp`, in seconds): it leaves the
     * account's rooms and gets `deauthenticated` with `{ reason: 'expired' }`, and authenticates
     * again with a fresh token. Without `exp` the session lasts as long as the socket.
     */
    private scheduleExpiry;
    private clearExpiry;
    /**
     * Setup authentication handlers
     */
    private setupAuthHandlers;
    /**
     * Deauthenticate a socket: back to a guest, out of every account room. `notify` false when
     * it authenticates as someone else right after.
     */
    private deauthenticateSocket;
    /**
     * Ends the socket sessions of an account, the sockets staying connected as guests: after a
     * password change, a "log out everywhere" (token_version bumped) or a blocked account, so
     * its open sockets stop receiving its events. They get `deauthenticated` with
     * `{ reason: 'revoked' }`; a socket with a token still valid can authenticate again.
     */
    deauthUser(userId: string | number): Promise<number>;
    /**
     * Setup custom event listeners
     */
    private setupListeners;
    /**
     * Setup disconnect handler
     */
    private setupDisconnectHandler;
    /**
     * Track socket activity for potential idle detection
     */
    private setupActivityTracking;
    /**
     * Emit to specific rooms
     */
    emit(rooms: string | string[], event: string, data: any): void;
    /**
     * Emit to all connected sockets
     */
    emitToAll(event: string, data: any): void;
    /**
     * Emit to all authenticated users
     */
    emitToUsers(event: string, data: any): void;
    /**
     * Emit to all guests (non-authenticated)
     */
    emitToGuests(event: string, data: any): void;
    /**
     * Emit to a specific user by ID
     */
    emitToUser(userId: string | number, event: string, data: any): void;
    /**
     * Emit to multiple users by IDs
     */
    emitToUsers_ids(userIds: (string | number)[], event: string, data: any): void;
    /**
     * Get all sockets for a specific user
     */
    getUserSockets(userId: string | number): Promise<Socket[]>;
    /**
     * Make a user join a room
     */
    userJoinRoom(userId: string | number, room: string): Promise<number>;
    /**
     * Make a user leave a room
     */
    userLeaveRoom(userId: string | number, room: string): Promise<number>;
    /**
     * Check if a user is online
     */
    isUserOnline(userId: string | number): boolean;
    /**
     * Get count of online users in a room
     */
    getRoomSize(room: string): number;
    /**
     * Get all connected socket info
     */
    getConnectedSockets(): Map<string, ConnectedUser>;
    /**
     * Get count of all connected sockets
     */
    getConnectionCount(): number;
    /**
     * Get count of authenticated users (unique)
     */
    getAuthenticatedUserCount(): number;
    /**
     * Disconnect a specific user from all their sockets
     */
    disconnectUser(userId: string | number, reason?: string): Promise<number>;
    /**
     * Broadcast to a room except sender
     */
    broadcastToRoom(socket: Socket, room: string, event: string, data: any): void;
    /**
     * Emit to a specific device
     */
    emitToDevice(deviceId: string, event: string, data: any): void;
    /**
     * Emit to a specific device of a user
     * Useful when user has multiple devices and you want to target one
     */
    emitToUserDevice(userId: string | number, deviceId: string, event: string, data: any): void;
    /**
     * Get all devices for a user
     */
    getUserDevices(userId: string | number): {
        deviceId: string;
        socketId: string;
        connectedAt: Date;
    }[];
    /**
     * Get socket info for a device
     */
    getDeviceInfo(deviceId: string): ConnectedUser | undefined;
    /**
     * Check if a device is online
     */
    isDeviceOnline(deviceId: string): boolean;
    /**
     * Disconnect a specific device
     */
    disconnectDevice(deviceId: string, reason?: string): Promise<number>;
    /**
     * Get all connected devices count
     */
    getDeviceCount(): number;
    /**
     * Get devices for all online users
     * Returns a map of userId -> deviceIds[]
     */
    getOnlineUsersDevices(): Map<string | number, string[]>;
    beforeRun(): Promise<void>;
    run(): Promise<void>;
    afterRun(): Promise<void>;
}
export {};
