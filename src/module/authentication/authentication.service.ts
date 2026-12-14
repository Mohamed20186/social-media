import { mongo } from "mongoose";
import { ACCOUNT_STATUS_ENUM } from "../../common/enum";
import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from "../../common/exceptions/appException";
import type { IUserDocument } from "../../common/interface";
import { comparePassword, hashPassword } from "../../common/security/hash";
import { createToken, type CreateTokenResult } from "../../common/security/jwt";
import { authenticationRepository } from "../../repository/authentication.repository";
import type { LoginBody, SignupBody } from "./authentication.validation";

export interface LoginResult extends CreateTokenResult {
  user: IUserDocument;
}

const isDuplicateKeyError = (error: unknown): error is mongo.MongoServerError =>
  error instanceof mongo.MongoServerError && error.code === 11000;


const duplicateFieldKey = (error: mongo.MongoServerError): string =>
  error.keyPattern && "username" in error.keyPattern
    ? "auth:userName_exists"
    : "auth:email_exists";

export class AuthenticationService {
  async signup(data: SignupBody): Promise<IUserDocument> {
    const { confirmPassword, phone, gender, ...rest } = data;

    const password = await hashPassword({ plainText: rest.password });

    try {
      return await authenticationRepository.createUser({
        ...rest,
        password,
        ...(phone ? { phone } : {}),
        ...(gender !== undefined ? { gender } : {}),
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException(duplicateFieldKey(error));
      }

      throw error;
    }
  }

  async login(data: LoginBody): Promise<LoginResult> {
    const user = await authenticationRepository.findUserByEmail({
      email: data.email,
      withPassword: true,
    });

    if (!user) {
      throw new UnauthorizedException("auth:invalid_credentials");
    }

    const passwordMatches = await comparePassword({
      plainText: data.password,
      hashedPassword: user.password,
    });

    if (!passwordMatches) {
      throw new UnauthorizedException("auth:invalid_credentials");
    }

    if (user.status !== ACCOUNT_STATUS_ENUM.ACTIVE) {
      throw new ForbiddenException("errors:forbidden");
    }

    const tokens = createToken({
      payload: { tokenVersion: user.tokenVersion ?? 0 },
      role: user.role,
      accessOptions: { subject: user.id },
      refreshOptions: { subject: user.id },
    });

    return { user, ...tokens };
  }
}

export const authenticationService = new AuthenticationService();