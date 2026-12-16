import type { NextFunction, Request, RequestHandler, Response } from "express";
import { TokenExpiredError } from "jsonwebtoken";
import mongoose from "mongoose";
import { User } from "../../database";
import { ACCOUNT_STATUS_ENUM, AUTH_ENUM, TOKEN_TYPE_ENUM } from "../enum";
import {
    ForbiddenException,
    UnauthorizedException,
} from "../exceptions/appException";
import type { IUserDocument } from "../interface";
import { verifyToken, type VerifiedToken } from "../security/jwt";
import { isTokenRevoked } from "../security/token-revocation";
import { authenticationRepository } from "../../repository/authentication.repository";

declare global {
    namespace Express {
        interface Request {
            auth?: VerifiedToken;
            token?: string;
            user?: IUserDocument;
        }
    }
}

export interface AuthenticateParams {
    tokenType?: TOKEN_TYPE_ENUM;
    allowedSchemes?: string[];
}


const readToken = (
    authorization: string | undefined,
    allowedSchemes: string[],
): string | null => {
    if (!authorization) return null;

    const [scheme, ...credentialsParts] = authorization.trim().split(/\s+/);
    const credentials = credentialsParts.join(" ");

    if (!scheme || !credentials) return null;

    if (!allowedSchemes.includes(scheme.toLowerCase())) return null;

    return credentials;
};


const verifyOrThrow = (
    token: string,
    tokenType: TOKEN_TYPE_ENUM,
): VerifiedToken => {
    try {
        return verifyToken({ token, tokenType });
    } catch (error) {
        if (error instanceof TokenExpiredError) {
            throw new UnauthorizedException("errors:token_expired");
        }

        throw new UnauthorizedException("errors:invalid_token");
    }
};


const loadUser = async (id: string): Promise<IUserDocument> => {
    if (!mongoose.isValidObjectId(id)) {
        throw new UnauthorizedException("errors:invalid_token");
    }

    const user = await User.findById(id);

    if (!user) {
        throw new UnauthorizedException("errors:invalid_token");
    }

    return user;
};


export const authenticate = ({
    tokenType = TOKEN_TYPE_ENUM.accessTokenType,
    allowedSchemes = [AUTH_ENUM.BEARER],
}: AuthenticateParams = {}): RequestHandler => {
    return async (
        req: Request,
        res: Response,
        next: NextFunction,
    ): Promise<void> => {
        try {
            const token = readToken(req.headers.authorization, allowedSchemes);

            if (!token) {
                throw new UnauthorizedException("errors:unauthorized");
            }

            const decoded = verifyOrThrow(token, tokenType);

            if (!decoded.sub || !decoded.jti) {
                throw new UnauthorizedException("errors:invalid_token");
            }

            if (await isTokenRevoked({ jti: decoded.jti })) {
                // A revoked refresh token can only mean it was already used.
                // Kill the whole family so a stolen token cannot outlive the rotation.
                if (tokenType === TOKEN_TYPE_ENUM.refreshTokenType) {
                    await authenticationRepository.incrementTokenVersion({
                        userId: decoded.sub,
                    });
                }

                throw new UnauthorizedException("errors:invalid_token");
            }

            const user = await loadUser(decoded.sub);


            if (Number(user.tokenVersion ?? 0) !== Number(decoded.tokenVersion ?? 0)) {
                throw new UnauthorizedException("errors:token_expired");
            }

            if (user.status !== ACCOUNT_STATUS_ENUM.ACTIVE) {
                throw new ForbiddenException("errors:forbidden");
            }

            if (!user.isVerified) {
                throw new ForbiddenException("auth:account_not_verified");
            }

            req.auth = decoded;
            req.token = token;
            req.user = user;

            next();
        } catch (error) {
            next(error);
        }
    };
};

export const authenticationMiddleware: RequestHandler = authenticate({
    tokenType: TOKEN_TYPE_ENUM.accessTokenType,
});
