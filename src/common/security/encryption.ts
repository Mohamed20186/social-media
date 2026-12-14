import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { ENC_KEY } from "../../config";

const ALGORITHM = "aes-256-gcm" as const; 
const IV_LENGTH = 12; 
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;
const VERSION = "v1";
const SEPARATOR = "::";
const HEX_PATTERN = /^(?:[0-9a-f]{2})*$/i;

export interface EncryptParams {
plainText: string;
}

export interface DecryptParams {
encryptedText: string;
}

const getEncryptionKey = (): Buffer => {
const key: Buffer = Buffer.from(ENC_KEY ?? "", "base64");

if (key.length !== KEY_LENGTH) {
throw new Error(`ENC_KEY must be ${KEY_LENGTH} bytes of base64 (got ${key.length})`);
}

return key;
};

export const encryptData = ({ plainText }: EncryptParams): string => {
if (typeof plainText !== "string") {
throw new TypeError("Data must be a string");
}

const key: Buffer = getEncryptionKey();
const iv: Buffer = randomBytes(IV_LENGTH); 
const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });

let encrypted: string = cipher.update(plainText, "utf-8", "hex");
encrypted += cipher.final("hex");

const authTag: Buffer = cipher.getAuthTag();

return [VERSION, iv.toString("hex"), authTag.toString("hex"), encrypted].join(SEPARATOR);
};




export const decryptData = ({ encryptedText }: DecryptParams): string => {
if (typeof encryptedText !== "string") {
throw new TypeError("Encrypted data must be a string");
}

const parts: string[] = encryptedText.split(SEPARATOR);
const [version, ivHex, authTagHex, encrypted] = parts;

if (
parts.length !== 4 ||
version !== VERSION ||
!ivHex ||
!authTagHex ||
encrypted === undefined
) {
throw new Error("Invalid encrypted data format");
}

const iv: Buffer = Buffer.from(ivHex, "hex");
const authTag: Buffer = Buffer.from(authTagHex, "hex");

if (
iv.length !== IV_LENGTH ||
authTag.length !== AUTH_TAG_LENGTH ||
!HEX_PATTERN.test(encrypted)
) {
throw new Error("Invalid encrypted data format");
}

const key: Buffer = getEncryptionKey();

const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
decipher.setAuthTag(authTag);

let plainText: string = decipher.update(encrypted, "hex", "utf-8");
plainText += decipher.final("utf-8");

return plainText;
};