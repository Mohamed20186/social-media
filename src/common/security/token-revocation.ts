import { client } from "../../database/redis.connection";

const KEY_PREFIX = "auth:revoked:";

export type RevokeOutcome = "revoked" | "already-revoked" | "expired";

export interface TokenIdParams {
jti: string;
}

export interface RevokeTokenParams {
jti: string;
exp: number;
}

export const revokedTokenKey = (jti: string): string => `${KEY_PREFIX}${jti}`;

const assertJti = (jti: string): void => {
if (typeof jti !== "string" || jti.length === 0) {
throw new TypeError("A non-empty jti string is required");
}
};

/** هل التوكن ده ملغي؟ */
export const isTokenRevoked = async ({ jti }: TokenIdParams): Promise<boolean> => {
assertJti(jti);

const found: number = await client.exists(revokedTokenKey(jti));

return found > 0;
};

export const revokeToken = async ({ jti, exp }: RevokeTokenParams): Promise<RevokeOutcome> => {
assertJti(jti);

if (!Number.isInteger(exp) || exp <= 0) {
throw new TypeError("exp must be an integer Unix timestamp in seconds");
}

const ttl: number = exp - Math.floor(Date.now() / 1000);

if (ttl <= 0) {
return "expired";
}

const result: string | null = await client.set(revokedTokenKey(jti), "1", { EX: ttl, NX: true });

return result === "OK" ? "revoked" : "already-revoked";
};