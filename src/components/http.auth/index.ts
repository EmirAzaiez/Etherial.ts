import jwt from 'jsonwebtoken'
import { createHash, timingSafeEqual } from 'crypto'
import { Request, Response, NextFunction } from 'express'
import { IEtherialModule } from '../../index.js'

/**
 * Compares a secret in constant time. `===` stops at the first wrong
 * character, and the time it takes leaks how much of a guess was right.
 * Both sides are hashed first: `timingSafeEqual` needs equal lengths, and
 * comparing the lengths themselves would leak the secret's.
 */
function safeEqual(given: unknown, expected: unknown): boolean {
    if (typeof given !== 'string' || typeof expected !== 'string' || !expected) {
        return false
    }
    const a = createHash('sha256').update(given).digest()
    const b = createHash('sha256').update(expected).digest()
    return timingSafeEqual(a, b)
}

export interface JWTPayload {
    [key: string]: any
}

export interface AuthenticatedRequest extends Request {
    user?: any
}

export type AuthChecker = (payload: JWTPayload) => Promise<any>
export type RoleChecker = (user: any, requiredRole: any) => Promise<boolean>

export interface HttpAuthConfig {
    secret: string
    /**
     * Default expiration for tokens issued via generateToken (e.g. '15m', '1h', 3600).
     * Tokens MUST expire — leaked tokens are otherwise permanently valid.
     * Override per-call via generateToken(payload, { expiresIn }).
     */
    defaultExpiresIn?: string | number
}

export interface GenerateTokenOptions {
    expiresIn?: string | number
}

export class HttpAuth implements IEtherialModule {
    private secret: string
    private defaultExpiresIn: string | number

    private authChecker?: AuthChecker
    private roleChecker?: RoleChecker

    constructor({ secret, defaultExpiresIn }: HttpAuthConfig) {
        if (!secret) {
            throw new Error('etherial:http.auth ERROR - No secret defined in your config.')
        }

        this.secret = secret
        this.defaultExpiresIn = defaultExpiresIn ?? '15m'
    }

    /**
     * Generate a JWT token from payload data.
     * Includes an expiration by default (see defaultExpiresIn in HttpAuthConfig).
     * Embed `tv` (token version) in the payload to enable per-user revocation.
     */
    generateToken(payload: JWTPayload, options: GenerateTokenOptions = {}): string {
        const signOptions: jwt.SignOptions = {
            expiresIn: (options.expiresIn ?? this.defaultExpiresIn) as any
        }

        return jwt.sign(payload, this.secret, signOptions)
    }

    /**
     * Verify and decode a JWT token (checks signature!)
     */
    verifyToken(token: string): JWTPayload | null {
        try {
            return jwt.verify(token, this.secret) as JWTPayload
        } catch {
            return null
        }
    }

    /**
     * Decode a JWT token without verification (use only for reading claims)
     */
    decodeToken(token: string): JWTPayload | null {
        return jwt.decode(token) as JWTPayload | null
    }

    /**
     * The user a token belongs to, with the same checks as authMiddleware
     * (signature, expiry, auth checker, token version) — or null.
     * For code that holds a token outside a request: a login being journaled,
     * a socket handshake.
     */
    async userFromToken(token: string): Promise<any | null> {
        const payload = this.verifyToken(token)
        if (!payload || !this.authChecker) return null

        try {
            const user = await this.authChecker(payload)
            if (!user) return null

            const tokenVersion = (payload as any).tv
            const userVersion = (user as any).token_version
            if (tokenVersion !== undefined && userVersion !== undefined && tokenVersion !== userVersion) return null

            return user
        } catch {
            return null
        }
    }

    /**
     * Whether an auth checker is set: userFromToken can then tell a live account from a token
     * that is only well signed.
     */
    hasAuthChecker(): boolean {
        return Boolean(this.authChecker)
    }

    /**
     * Set the custom authentication checker
     */
    setAuthChecker(checker: AuthChecker): void {
        this.authChecker = checker
    }

    /**
     * Set the custom authentication checker
     * @deprecated Use setAuthChecker instead
     */
    setCustomAuthentificationChecker = this.setAuthChecker

    /**
     * Set the custom role checker
     */
    setRoleChecker(checker: RoleChecker): void {
        this.roleChecker = checker
    }

    /**
     * JWT Authentication middleware
     */
    authMiddleware = async (
        req: AuthenticatedRequest,
        res: Response,
        next: NextFunction
    ): Promise<void> => {
        // Skip if already authenticated
        if (req.user) {
            return next()
        }

        const authHeader = req.headers['authorization']

        if (!authHeader?.startsWith('Bearer ')) {
            res.status(401).json({ errors: ['unauthorized'] })
            return
        }

        const token = authHeader.slice(7)
        const payload = this.verifyToken(token)

        if (!payload) {
            res.status(401).json({ errors: ['invalid_token'] })
            return
        }

        if (!this.authChecker) {
            throw new Error('etherial:http.auth ERROR - No auth checker defined. Use setAuthChecker().')
        }

        try {
            const user = await this.authChecker(payload)

            if (!user) {
                res.status(401).json({ errors: ['unauthorized'] })
                return
            }

            // Per-user revocation: if both the token and the user carry a `tv`
            // (token_version), they must match. Bump user.token_version to
            // invalidate every outstanding token (password reset, logout-all, etc.).
            const tokenVersion = (payload as any).tv
            const userVersion = (user as any).token_version
            if (
                tokenVersion !== undefined &&
                userVersion !== undefined &&
                tokenVersion !== userVersion
            ) {
                res.status(401).json({ errors: ['token_revoked'] })
                return
            }

            req.user = user
            next()
        } catch {
            res.status(401).json({ errors: ['unauthorized'] })
        }
    }

    /**
     * Basic Auth middleware factory - creates middleware that verifies specific credentials
     */
    basicAuthMiddleware = (expectedUsername: string, expectedPassword: string) => {
        return async (
            req: AuthenticatedRequest,
            res: Response,
            next: NextFunction
        ): Promise<void> => {
            // Skip if already authenticated
            if (req.user) {
                return next()
            }

            const authHeader = req.headers['authorization']

            if (!authHeader?.startsWith('Basic ')) {
                res.status(401)
                    .setHeader('WWW-Authenticate', 'Basic realm="Protected"')
                    .json({ errors: ['unauthorized'] })
                return
            }

            try {
                const base64Credentials = authHeader.slice(6)
                const credentials = Buffer.from(base64Credentials, 'base64').toString('utf-8')
                // At the first colon only: a password may contain one.
                const separator = credentials.indexOf(':')
                const username = separator >= 0 ? credentials.slice(0, separator) : credentials
                const password = separator >= 0 ? credentials.slice(separator + 1) : ''

                if (!username || !password) {
                    res.status(401).json({ errors: ['invalid_credentials'] })
                    return
                }

                // Direct verification with provided credentials
                // Both compared, always: stopping at a wrong username would tell it apart by timing.
                const usernameMatches = safeEqual(username, expectedUsername)
                const passwordMatches = safeEqual(password, expectedPassword)
                if (usernameMatches && passwordMatches) {
                    req.user = { username }
                    return next()
                }

                res.status(401).json({ errors: ['unauthorized'] })
            } catch {
                res.status(401).json({ errors: ['unauthorized'] })
            }
        }
    }

    /**
     * API Key middleware factory - creates middleware that verifies a specific API key
     */
    apiKeyMiddleware = (expectedApiKey: string, headerKey: string = 'x-api-key') => {
        return async (
            req: AuthenticatedRequest,
            res: Response,
            next: NextFunction
        ): Promise<void> => {
            // Skip if already authenticated
            if (req.user) {
                return next()
            }

            // Check for API key in header
            const apiKey = req.headers[headerKey] as string

            if (!apiKey) {
                res.status(401).json({ errors: ['unauthorized'] })
                return
            }

            // Direct verification with provided API key
            if (safeEqual(apiKey, expectedApiKey)) {
                req.user = { apiKey }
                return next()
            }

            res.status(401).json({ errors: ['unauthorized'] })
        }
    }

    /**
     * Role checker middleware (must be used after authMiddleware)
     */
    roleMiddleware = (requiredRole: any) => {
        return async (
            req: AuthenticatedRequest,
            res: Response,
            next: NextFunction
        ): Promise<void> => {
            if (!req.user) {
                res.status(401).json({ errors: ['unauthorized'] })
                return
            }

            if (!this.roleChecker) {
                throw new Error('etherial:http.auth ERROR - No role checker defined. Use setRoleChecker().')
            }

            try {
                const hasRole = await this.roleChecker(req.user, requiredRole)

                if (!hasRole) {
                    res.status(403).json({ errors: ['forbidden'] })
                    return
                }

                next()
            } catch {
                res.status(403).json({ errors: ['forbidden'] })
            }
        }
    }

    /**
     * CLI commands
     */
    commands() {
        return [
            {
                command: 'generate:token <user_id>',
                description: 'Generate a JWT token for a user_id.',
                action: async (_etherial: any, user_id: string) => {
                    const token = this.generateToken({ user_id })
                    return { success: true, message: token }
                },
            },
        ]
    }
}

