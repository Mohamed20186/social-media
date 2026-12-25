import dotenv from "dotenv";
import { resolve } from "path";


const nodeEnv = process.env.NODE_ENV ?? "development";
const envFilePath = resolve(process.cwd(), `.env.${process.env.NODE_ENV}`)

dotenv.config({
    path: envFilePath
})

export const PORT: number = Number(process.env.PORT || 3000);
export const DB_URL: string | undefined = process.env.DB_URL;
export const BCRYPT_SALT_ROUNDS: number = Number(process.env.BCRYPT_SALT_ROUNDS || 10);
export const ENC_KEY: string | undefined = process.env.ENC_KEY;
export const ALGORITHM: string | undefined = process.env.ALGORITHM;
export const JWT_ACCESS_ADMIN_SECRET: string | undefined = process.env.JWT_ACCESS_ADMIN_SECRET;
export const JWT_REFRESH_ADMIN_SECRET: string | undefined = process.env.JWT_REFRESH_ADMIN_SECRET;
export const JWT_ACCESS_USER_SECRET: string | undefined = process.env.JWT_ACCESS_USER_SECRET;
export const JWT_REFRESH_USER_SECRET: string | undefined = process.env.JWT_REFRESH_USER_SECRET;
export const TOKEN_ALGORITHM: string | undefined = process.env.TOKEN_ALGORITHM;
export const ACCESS_EXPIRES_IN: number = Number(process.env.ACCESS_EXPIRES_IN);
export const REFRESH_EXPIRES_IN: number = Number(process.env.REFRESH_EXPIRES_IN);
export const REDIS_URI: string | undefined = process.env.REDIS_URI;
export const EMAIL_PASS: string | undefined = process.env.EMAIL_PASS;
export const EMAIL_USER: string | undefined = process.env.EMAIL_USER;
export const UPLOAD_DIR: string = resolve(process.cwd(), process.env.UPLOAD_DIR || "uploads");
const parsedMaxFileSize: number = Number(process.env.MAX_FILE_SIZE_MB || 5);
export const MAX_FILE_SIZE_MB: number =
  Number.isFinite(parsedMaxFileSize) && parsedMaxFileSize > 0 ? parsedMaxFileSize : 5;
export const AWS_REGION: string | undefined = process.env.AWS_REGION;
export const AWS_ACCESS_KEY_ID: string | undefined = process.env.AWS_ACCESS_KEY_ID;
export const AWS_SECRET_ACCESS_KEY: string | undefined = process.env.AWS_SECRET_ACCESS_KEY;
export const AWS_S3_BUCKET_NAME: string | undefined = process.env.AWS_S3_BUCKET_NAME;
export const AWS_S3_KEY_PREFIX: string = (process.env.AWS_S3_KEY_PREFIX || "")
  .trim()
  .replace(/^\/+|\/+$/g, "");
export const AWS_S3_PUBLIC_BASE_URL: string | undefined = process.env.AWS_S3_PUBLIC_BASE_URL;
const parsedS3ExpiresIn: number = Number(process.env.AWS_S3_PRESIGNED_EXPIRES_IN || 3600);
export const AWS_S3_PRESIGNED_EXPIRES_IN: number =
  Number.isFinite(parsedS3ExpiresIn) && parsedS3ExpiresIn > 0 ? parsedS3ExpiresIn : 3600;
export const FIREBASE_SERVICE_ACCOUNT_PATH: string | undefined =
  process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
export const FIREBASE_PROJECT_ID: string | undefined =
  process.env.FIREBASE_PROJECT_ID;
export const FIREBASE_CLIENT_EMAIL: string | undefined =
  process.env.FIREBASE_CLIENT_EMAIL;
export const FIREBASE_PRIVATE_KEY: string | undefined =
  process.env.FIREBASE_PRIVATE_KEY;
export const ORIGIN: string[] = (process.env.ORIGIN || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const assertDistinctJwtSecrets = (): void => {
  const secrets: [string, string | undefined][] = [
    ["JWT_ACCESS_USER_SECRET", JWT_ACCESS_USER_SECRET],
    ["JWT_ACCESS_ADMIN_SECRET", JWT_ACCESS_ADMIN_SECRET],
    ["JWT_REFRESH_USER_SECRET", JWT_REFRESH_USER_SECRET],
    ["JWT_REFRESH_ADMIN_SECRET", JWT_REFRESH_ADMIN_SECRET],
  ];

  const provided = secrets.filter(([, value]) => Boolean(value));

  for (const [name, value] of provided) {
    const duplicate = provided.find(
      ([otherName, otherValue]) => otherName !== name && otherValue === value,
    );

    if (duplicate) {
      throw new Error(`${name} and ${duplicate[0]} must not share the same value`);
    }
  }
};

assertDistinctJwtSecrets();
