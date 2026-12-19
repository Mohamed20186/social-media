
import { client } from "../../database/redis.connection";

export interface SetWithTtlParams {
  key: string;
  value: string;
  ttlSeconds: number;
}

/** نفس شكل setWithTtl، لأن العملية نفسها بس بشرط NX. */
export type SetIfNotExistsParams = SetWithTtlParams;

export interface IncrementWithExpiryParams {
  key: string;
  ttlSeconds: number;
}

export interface ScanKeysOptions {
  count?: number;
  limit?: number;
}

const assertKey = (key: string): void => {
  if (typeof key !== "string" || key.length === 0) {
    throw new TypeError("A non-empty key string is required");
  }
};

const assertTtl = (ttlSeconds: number): void => {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new TypeError("ttlSeconds must be a positive integer");
  }
};

export const setWithTtl = async ({
  key,
  value,
  ttlSeconds,
}: SetWithTtlParams): Promise<void> => {
  assertKey(key);
  assertTtl(ttlSeconds);


  await client.set(key, value, {
    expiration: { type: "EX", value: ttlSeconds },
  });
};

export const getValue = async (key: string): Promise<string | null> => {
  assertKey(key);

  return await client.get(key);
};

export const deleteKey = async (key: string): Promise<boolean> => {
  assertKey(key);

  const deleted: number = await client.del(key);

  return deleted > 0;
};

export const keyExists = async (key: string): Promise<boolean> => {
  assertKey(key);

  const found: number = await client.exists(key);

  return found > 0;
};

export const setIfNotExists = async ({
  key,
  value,
  ttlSeconds,
}: SetIfNotExistsParams): Promise<boolean> => {
  assertKey(key);
  assertTtl(ttlSeconds);

  const result: string | null = await client.set(key, value, {
    expiration: { type: "EX", value: ttlSeconds },
    condition: "NX",
  });

  return result === "OK";
};

const INCREMENT_WITH_EXPIRY_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
`;

export const incrementWithExpiry = async ({
  key,
  ttlSeconds,
}: IncrementWithExpiryParams): Promise<number> => {
  assertKey(key);
  assertTtl(ttlSeconds);

  const count = await client.eval(INCREMENT_WITH_EXPIRY_SCRIPT, {
    keys: [key],
    arguments: [String(ttlSeconds)],
  });

  return Number(count);
};

export const keyTtl = async (key: string): Promise<number> => {
  assertKey(key);

  return await client.ttl(key);
};

export const scanKeys = async (
  prefix: string,
  { count = 100, limit = 1000 }: ScanKeysOptions = {},
): Promise<string[]> => {
  assertKey(prefix);

  const keys: string[] = [];
  let cursor = "0";

  do {
    const page = await client.scan(cursor, {
      MATCH: `${prefix}*`,
      COUNT: count,
    });

    cursor = page.cursor;
    keys.push(...page.keys);

    if (keys.length >= limit) {
      break;
    }
  } while (cursor !== "0");

  return keys.slice(0, limit);
};
