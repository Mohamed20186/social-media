// @ts-ignore bcrypt does not provide declarations in this project.
import { genSalt, hash as bcryptHash, compare as bcryptCompare } from "bcrypt";
import { argon2id, hash as argon2Hash, verify as argon2Verify } from "argon2";
import { HASH_ENUM } from "../enum";
import { BCRYPT_SALT_ROUNDS } from "../../config";



export interface HashPasswordParams {
plainText: string;
lib?: HASH_ENUM;
}

export interface ComparePasswordParams {
plainText: string;
hashedPassword: string;
lib?: HASH_ENUM;
}

export const hashPassword = async ({
plainText,
lib = HASH_ENUM.argon,
}: HashPasswordParams): Promise<string> => {
if (typeof plainText !== "string" || plainText.length === 0) {
throw new TypeError("Password must be a non-empty string");
}

switch (lib) {
case HASH_ENUM.bcrypt: {

const salt: string = await genSalt(BCRYPT_SALT_ROUNDS);
return await bcryptHash(plainText, salt);
}

case HASH_ENUM.argon: {

return await argon2Hash(plainText, { type: argon2id });
}

default: {
const unreachable: never = lib;
throw new Error(`Unsupported hash lib: ${String(unreachable)}`);
}
}
};

export const comparePassword = async ({
plainText,
hashedPassword,
lib = HASH_ENUM.argon,
}: ComparePasswordParams): Promise<boolean> => {
if (
typeof plainText !== "string" ||
typeof hashedPassword !== "string" ||
plainText.length === 0 ||
hashedPassword.length === 0
) {
throw new TypeError("Invalid password data");
}

switch (lib) {
case HASH_ENUM.bcrypt:
return await bcryptCompare(plainText, hashedPassword);

case HASH_ENUM.argon:
return await argon2Verify(hashedPassword, plainText);
default: {
const unreachable: never = lib;
throw new Error(`Unsupported hash lib: ${String(unreachable)}`);
}
}
};