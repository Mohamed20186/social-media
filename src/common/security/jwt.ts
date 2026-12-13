import { decode, sign, verify, type JwtPayload, type SignOptions } from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { ROLE_ENUM, TOKEN_TYPE_ENUM } from "../enum";
import {
ACCESS_EXPIRES_IN,
JWT_ACCESS_ADMIN_SECRET,
JWT_ACCESS_USER_SECRET,
JWT_REFRESH_ADMIN_SECRET,
JWT_REFRESH_USER_SECRET,
REFRESH_EXPIRES_IN,
} from "../../config";



const ALGORITHM = "HS256" as const; 
export interface CreateTokenParams {
payload?: Record<string, unknown>;
accessOptions?: SignOptions;
refreshOptions?: SignOptions;
role?: ROLE_ENUM;
}

export interface CreateTokenResult {
accessToken: string;
refreshToken: string;
}

export interface VerifyTokenParams {
token: string;
tokenType?: TOKEN_TYPE_ENUM;
}

export interface VerifiedToken extends JwtPayload {
role: ROLE_ENUM;
tokenVersion?: number;
}

interface RoleSecrets {
access: string;
refresh: string;
}

const requireSecret = (name: string, value: string | undefined): string => {
if (!value) {
throw new Error(`${name} is missing from the environment`);
}
return value;
};

const isRole = (value: unknown): value is ROLE_ENUM =>
value === ROLE_ENUM.USER || value === ROLE_ENUM.ADMIN;

const getRoleSecrets = (role: ROLE_ENUM): RoleSecrets => {
switch (role) {
case ROLE_ENUM.ADMIN:
return {
access: requireSecret("JWT_ACCESS_ADMIN_SECRET", JWT_ACCESS_ADMIN_SECRET),
refresh: requireSecret("JWT_REFRESH_ADMIN_SECRET", JWT_REFRESH_ADMIN_SECRET),
};

case ROLE_ENUM.USER:
return {
access: requireSecret("JWT_ACCESS_USER_SECRET", JWT_ACCESS_USER_SECRET),
refresh: requireSecret("JWT_REFRESH_USER_SECRET", JWT_REFRESH_USER_SECRET),
};

default: {
const unreachable: never = role;
throw new Error(`Invalid user role: ${String(unreachable)}`);
}
}
};

const getSecret = ({ tokenType, role }: { tokenType: TOKEN_TYPE_ENUM; role: ROLE_ENUM }): string => {
const secrets: RoleSecrets = getRoleSecrets(role);

switch (tokenType) {
case TOKEN_TYPE_ENUM.accessTokenType:
return secrets.access;

case TOKEN_TYPE_ENUM.refreshTokenType:
return secrets.refresh;

default: {
const unreachable: never = tokenType;
throw new Error(`Invalid token type: ${String(unreachable)}`);
}
}
};

export const createToken = ({
payload = {},
accessOptions = {},
refreshOptions = {},
role = ROLE_ENUM.USER,
}: CreateTokenParams): CreateTokenResult => {
const secrets: RoleSecrets = getRoleSecrets(role);
const tokenPayload = { ...payload, role };

// الـ options الثابتة بعد الـ spread عشان المستدعي ما يقدرش يغيّر algorithm ولا expiresIn.
const accessToken: string = sign(
{ ...tokenPayload, jti: randomUUID() },
secrets.access,
{ ...accessOptions, expiresIn: ACCESS_EXPIRES_IN, algorithm: ALGORITHM },
);

const refreshToken: string = sign(
{ ...tokenPayload, jti: randomUUID() },
secrets.refresh,
{ ...refreshOptions, expiresIn: REFRESH_EXPIRES_IN, algorithm: ALGORITHM },
);

return { accessToken, refreshToken };
};

export const verifyToken = ({
token,
tokenType = TOKEN_TYPE_ENUM.accessTokenType,
}: VerifyTokenParams): VerifiedToken => {
// بنفك من غير تحقق الأول عشان نعرف الـ role، وبعدها نختار السر ونتحقق فعليًا.
const decoded: string | JwtPayload | null = decode(token);

if (!decoded || typeof decoded === "string" || !isRole(decoded.role)) {
throw new Error("Invalid token payload");
}

const secret: string = getSecret({ tokenType, role: decoded.role });

const verified: string | JwtPayload = verify(token, secret, { algorithms: [ALGORITHM] });

if (typeof verified === "string" || !isRole(verified.role)) {
throw new Error("Invalid token payload");
}

return verified as VerifiedToken;
};