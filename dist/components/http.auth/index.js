var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import jwt from 'jsonwebtoken';
import { createHash, timingSafeEqual } from 'crypto';
/**
 * Compares a secret in constant time. `===` stops at the first wrong
 * character, and the time it takes leaks how much of a guess was right.
 * Both sides are hashed first: `timingSafeEqual` needs equal lengths, and
 * comparing the lengths themselves would leak the secret's.
 */
function safeEqual(given, expected) {
    if (typeof given !== 'string' || typeof expected !== 'string' || !expected) {
        return false;
    }
    const a = createHash('sha256').update(given).digest();
    const b = createHash('sha256').update(expected).digest();
    return timingSafeEqual(a, b);
}
export class HttpAuth {
    constructor({ secret, defaultExpiresIn }) {
        /**
         * Set the custom authentication checker
         * @deprecated Use setAuthChecker instead
         */
        this.setCustomAuthentificationChecker = this.setAuthChecker;
        /**
         * JWT Authentication middleware
         */
        this.authMiddleware = (req, res, next) => __awaiter(this, void 0, void 0, function* () {
            // Skip if already authenticated
            if (req.user) {
                return next();
            }
            const authHeader = req.headers['authorization'];
            if (!(authHeader === null || authHeader === void 0 ? void 0 : authHeader.startsWith('Bearer '))) {
                res.status(401).json({ errors: ['unauthorized'] });
                return;
            }
            const token = authHeader.slice(7);
            const payload = this.verifyToken(token);
            if (!payload) {
                res.status(401).json({ errors: ['invalid_token'] });
                return;
            }
            if (!this.authChecker) {
                throw new Error('etherial:http.auth ERROR - No auth checker defined. Use setAuthChecker().');
            }
            try {
                const user = yield this.authChecker(payload);
                if (!user) {
                    res.status(401).json({ errors: ['unauthorized'] });
                    return;
                }
                // Per-user revocation: if both the token and the user carry a `tv`
                // (token_version), they must match. Bump user.token_version to
                // invalidate every outstanding token (password reset, logout-all, etc.).
                const tokenVersion = payload.tv;
                const userVersion = user.token_version;
                if (tokenVersion !== undefined &&
                    userVersion !== undefined &&
                    tokenVersion !== userVersion) {
                    res.status(401).json({ errors: ['token_revoked'] });
                    return;
                }
                req.user = user;
                next();
            }
            catch (_a) {
                res.status(401).json({ errors: ['unauthorized'] });
            }
        });
        /**
         * Basic Auth middleware factory - creates middleware that verifies specific credentials
         */
        this.basicAuthMiddleware = (expectedUsername, expectedPassword) => {
            return (req, res, next) => __awaiter(this, void 0, void 0, function* () {
                // Skip if already authenticated
                if (req.user) {
                    return next();
                }
                const authHeader = req.headers['authorization'];
                if (!(authHeader === null || authHeader === void 0 ? void 0 : authHeader.startsWith('Basic '))) {
                    res.status(401)
                        .setHeader('WWW-Authenticate', 'Basic realm="Protected"')
                        .json({ errors: ['unauthorized'] });
                    return;
                }
                try {
                    const base64Credentials = authHeader.slice(6);
                    const credentials = Buffer.from(base64Credentials, 'base64').toString('utf-8');
                    // At the first colon only: a password may contain one.
                    const separator = credentials.indexOf(':');
                    const username = separator >= 0 ? credentials.slice(0, separator) : credentials;
                    const password = separator >= 0 ? credentials.slice(separator + 1) : '';
                    if (!username || !password) {
                        res.status(401).json({ errors: ['invalid_credentials'] });
                        return;
                    }
                    // Direct verification with provided credentials
                    // Both compared, always: stopping at a wrong username would tell it apart by timing.
                    const usernameMatches = safeEqual(username, expectedUsername);
                    const passwordMatches = safeEqual(password, expectedPassword);
                    if (usernameMatches && passwordMatches) {
                        req.user = { username };
                        return next();
                    }
                    res.status(401).json({ errors: ['unauthorized'] });
                }
                catch (_a) {
                    res.status(401).json({ errors: ['unauthorized'] });
                }
            });
        };
        /**
         * API Key middleware factory - creates middleware that verifies a specific API key
         */
        this.apiKeyMiddleware = (expectedApiKey, headerKey = 'x-api-key') => {
            return (req, res, next) => __awaiter(this, void 0, void 0, function* () {
                // Skip if already authenticated
                if (req.user) {
                    return next();
                }
                // Check for API key in header
                const apiKey = req.headers[headerKey];
                if (!apiKey) {
                    res.status(401).json({ errors: ['unauthorized'] });
                    return;
                }
                // Direct verification with provided API key
                if (safeEqual(apiKey, expectedApiKey)) {
                    req.user = { apiKey };
                    return next();
                }
                res.status(401).json({ errors: ['unauthorized'] });
            });
        };
        /**
         * Role checker middleware (must be used after authMiddleware)
         */
        this.roleMiddleware = (requiredRole) => {
            return (req, res, next) => __awaiter(this, void 0, void 0, function* () {
                if (!req.user) {
                    res.status(401).json({ errors: ['unauthorized'] });
                    return;
                }
                if (!this.roleChecker) {
                    throw new Error('etherial:http.auth ERROR - No role checker defined. Use setRoleChecker().');
                }
                try {
                    const hasRole = yield this.roleChecker(req.user, requiredRole);
                    if (!hasRole) {
                        res.status(403).json({ errors: ['forbidden'] });
                        return;
                    }
                    next();
                }
                catch (_a) {
                    res.status(403).json({ errors: ['forbidden'] });
                }
            });
        };
        if (!secret) {
            throw new Error('etherial:http.auth ERROR - No secret defined in your config.');
        }
        this.secret = secret;
        this.defaultExpiresIn = defaultExpiresIn !== null && defaultExpiresIn !== void 0 ? defaultExpiresIn : '15m';
    }
    /**
     * Generate a JWT token from payload data.
     * Includes an expiration by default (see defaultExpiresIn in HttpAuthConfig).
     * Embed `tv` (token version) in the payload to enable per-user revocation.
     */
    generateToken(payload, options = {}) {
        var _a;
        const signOptions = {
            expiresIn: ((_a = options.expiresIn) !== null && _a !== void 0 ? _a : this.defaultExpiresIn)
        };
        return jwt.sign(payload, this.secret, signOptions);
    }
    /**
     * Verify and decode a JWT token (checks signature!)
     */
    verifyToken(token) {
        try {
            return jwt.verify(token, this.secret);
        }
        catch (_a) {
            return null;
        }
    }
    /**
     * Decode a JWT token without verification (use only for reading claims)
     */
    decodeToken(token) {
        return jwt.decode(token);
    }
    /**
     * The user a token belongs to, with the same checks as authMiddleware
     * (signature, expiry, auth checker, token version) — or null.
     * For code that holds a token outside a request: a login being journaled,
     * a socket handshake.
     */
    userFromToken(token) {
        return __awaiter(this, void 0, void 0, function* () {
            const payload = this.verifyToken(token);
            if (!payload || !this.authChecker)
                return null;
            try {
                const user = yield this.authChecker(payload);
                if (!user)
                    return null;
                const tokenVersion = payload.tv;
                const userVersion = user.token_version;
                if (tokenVersion !== undefined && userVersion !== undefined && tokenVersion !== userVersion)
                    return null;
                return user;
            }
            catch (_a) {
                return null;
            }
        });
    }
    /**
     * Whether an auth checker is set: userFromToken can then tell a live account from a token
     * that is only well signed.
     */
    hasAuthChecker() {
        return Boolean(this.authChecker);
    }
    /**
     * Set the custom authentication checker
     */
    setAuthChecker(checker) {
        this.authChecker = checker;
    }
    /**
     * Set the custom role checker
     */
    setRoleChecker(checker) {
        this.roleChecker = checker;
    }
    /**
     * CLI commands
     */
    commands() {
        return [
            {
                command: 'generate:token <user_id>',
                description: 'Generate a JWT token for a user_id.',
                action: (_etherial, user_id) => __awaiter(this, void 0, void 0, function* () {
                    const token = this.generateToken({ user_id });
                    return { success: true, message: token };
                }),
            },
        ];
    }
}
