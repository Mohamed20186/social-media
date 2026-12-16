import { createHash } from "node:crypto";
import { client } from "../../database/redis.connection";

export type OtpPurpose = "verify" | "reset";

export const OTP_TTL_SECONDS = 600;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_ATTEMPTS = 5;

export interface OtpKeyParams {
  email: string;
  purpose: OtpPurpose;
}

export interface StoreOtpParams extends OtpKeyParams {
  otpHash: string;
}

export interface VerifyOtpParams extends OtpKeyParams {
  code: string;
  maxAttempts?: number;
}

export type VerifyOtpOutcome = "consumed" | "mismatch" | "missing" | "locked";

export const hashOtp = (code: string): string =>
  createHash("sha256").update(code).digest("hex");

export const otpKey = ({ email, purpose }: OtpKeyParams): string =>
  `auth:otp:${purpose}:${email}`;

export const otpAttemptsKey = ({ email, purpose }: OtpKeyParams): string =>
  `auth:otp_attempts:${purpose}:${email}`;

export const otpCooldownKey = ({ email, purpose }: OtpKeyParams): string =>
  `auth:otp_cooldown:${purpose}:${email}`;

// Holds the resend cooldown for one window, so two sends cannot both mail a code.
export const acquireOtpCooldown = async ({
  email,
  purpose,
}: OtpKeyParams): Promise<boolean> => {
  const result: string | null = await client.set(
    otpCooldownKey({ email, purpose }),
    "1",
    { EX: OTP_RESEND_COOLDOWN_SECONDS, NX: true },
  );

  return result === "OK";
};

export const releaseOtpCooldown = async ({
  email,
  purpose,
}: OtpKeyParams): Promise<void> => {
  await client.del(otpCooldownKey({ email, purpose }));
};

export const storeOtp = async ({
  email,
  purpose,
  otpHash,
}: StoreOtpParams): Promise<void> => {
  await client.set(otpKey({ email, purpose }), otpHash, {
    EX: OTP_TTL_SECONDS,
  });
  await client.del(otpAttemptsKey({ email, purpose }));
};

export const clearOtp = async ({
  email,
  purpose,
}: OtpKeyParams): Promise<void> => {
  await client.del(otpKey({ email, purpose }));
  await client.del(otpAttemptsKey({ email, purpose }));
};

// A match consumes the code inside the script, so two concurrent confirmations
// cannot both use it. A mismatch counts an attempt, and reaching maxAttempts
// destroys the code.
const VERIFY_SCRIPT = `
local stored = redis.call('GET', KEYS[1])
if not stored then
  return -1
end
if stored == ARGV[1] then
  redis.call('DEL', KEYS[1])
  redis.call('DEL', KEYS[2])
  return 1
end
local attempts = redis.call('INCR', KEYS[2])
if attempts == 1 then
  local ttl = redis.call('TTL', KEYS[1])
  if ttl > 0 then
    redis.call('EXPIRE', KEYS[2], ttl)
  end
end
if attempts >= tonumber(ARGV[2]) then
  redis.call('DEL', KEYS[1])
  redis.call('DEL', KEYS[2])
  return 2
end
return 0
`;

export const verifyOtp = async ({
  email,
  purpose,
  code,
  maxAttempts = OTP_MAX_ATTEMPTS,
}: VerifyOtpParams): Promise<VerifyOtpOutcome> => {
  const result = Number(
    await client.eval(VERIFY_SCRIPT, {
      keys: [otpKey({ email, purpose }), otpAttemptsKey({ email, purpose })],
      arguments: [hashOtp(code), String(maxAttempts)],
    }),
  );

  switch (result) {
    case 1:
      return "consumed";

    case 0:
      return "mismatch";

    case -1:
      return "missing";

    default:
      return "locked";
  }
};
