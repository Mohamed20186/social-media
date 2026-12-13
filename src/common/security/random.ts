import { randomBytes, randomInt } from "node:crypto";

const OTP_MIN_LENGTH = 4;
const OTP_MAX_LENGTH = 12;
const TOKEN_MIN_BYTES = 16;
const TOKEN_MAX_BYTES = 64;

const assertIntegerInRange = (value: number, min: number, max: number, name: string): void => {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer between ${min} and ${max}`);
  }
};

export const generateOtp = (length: number = 6): string => {
  assertIntegerInRange(length, OTP_MIN_LENGTH, OTP_MAX_LENGTH, "OTP length");

  let otp = "";

  for (let i = 0; i < length; i += 1) {
    otp += String(randomInt(0, 10));
  }

  return otp;
};

export const generateUrlSafeToken = (byteLength: number = 32): string => {
  assertIntegerInRange(byteLength, TOKEN_MIN_BYTES, TOKEN_MAX_BYTES, "Token byte length");

  return randomBytes(byteLength).toString("base64url");
};

export const generateHex = (byteLength: number = 16): string => {
  assertIntegerInRange(byteLength, TOKEN_MIN_BYTES, TOKEN_MAX_BYTES, "Hex byte length");

  return randomBytes(byteLength).toString("hex");
};