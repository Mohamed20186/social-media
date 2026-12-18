import { mongo } from "mongoose";
import { ACCOUNT_STATUS_ENUM, LOGOUT_ENUM, type ROLE_ENUM } from "../../common/enum";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "../../common/exceptions/appException";
import type { IUserDocument } from "../../common/interface";
import { comparePassword, hashPassword } from "../../common/security/hash";
import { createToken, type CreateTokenResult } from "../../common/security/jwt";
import { generateOtp } from "../../common/security/random";
import { revokeToken } from "../../common/security/token-revocation";
import {
  sendPasswordResetMail,
  sendVerificationMail,
} from "../../common/service/mail.service";
import {
  acquireOtpCooldown,
  clearOtp,
  hashOtp,
  releaseOtpCooldown,
  storeOtp,
  verifyOtp,
  type OtpPurpose,
} from "../../common/service/otp.service";
import { authenticationRepository } from "../../repository/authentication.repository";
import type {
  ChangePasswordBody,
  ConfirmEmailBody,
  LoginBody,
  ResendOtpBody,
  ResetPasswordBody,
  SignupBody,
} from "./authentication.validation";

export interface LoginResult extends CreateTokenResult {
  user: IUserDocument;
}

export interface RefreshTokenParams {
  userId: string;
  role: ROLE_ENUM;
  tokenVersion: number;
  jti: string;
  exp: number;
}

export interface LogoutParams {
  userId: string;
  logoutType: number;
  jti: string;
  exp: number;
}

export interface ChangePasswordParams {
  userId: string;
  oldPassword: string;
  password: string;
}

const VERIFY_PURPOSE: OtpPurpose = "verify";
const RESET_PURPOSE: OtpPurpose = "reset";

const isDuplicateKeyError = (error: unknown): error is mongo.MongoServerError =>
  error instanceof mongo.MongoServerError && error.code === 11000;


const duplicateFieldKey = (error: mongo.MongoServerError): string =>
  error.keyPattern && "username" in error.keyPattern
    ? "auth:userName_exists"
    : "auth:email_exists";

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const sendVerificationCode = async (user: IUserDocument): Promise<void> => {
  const email = normalizeEmail(user.email);

  if (!(await acquireOtpCooldown({ email, purpose: VERIFY_PURPOSE }))) {
    return;
  }

  const code = generateOtp();
  const otpHash = hashOtp(code);

  await storeOtp({ email, purpose: VERIFY_PURPOSE, otpHash });

  try {
    await sendVerificationMail({ to: email, code, firstName: user.firstName });
  } catch {
    await clearOtp({ email, purpose: VERIFY_PURPOSE });
    await releaseOtpCooldown({ email, purpose: VERIFY_PURPOSE });
    console.error("auth: could not send the verification email");
  }
};

const sendResetCode = async (user: IUserDocument): Promise<void> => {
  const email = normalizeEmail(user.email);

  if (!(await acquireOtpCooldown({ email, purpose: RESET_PURPOSE }))) {
    return;
  }

  const code = generateOtp();
  const otpHash = hashOtp(code);

  await storeOtp({ email, purpose: RESET_PURPOSE, otpHash });

  try {
    await sendPasswordResetMail({ to: email, code, firstName: user.firstName });
  } catch {
    await clearOtp({ email, purpose: RESET_PURPOSE });
    await releaseOtpCooldown({ email, purpose: RESET_PURPOSE });
    console.error("auth: could not send the password reset email");
  }
};

export class AuthenticationService {
  async signup(data: SignupBody): Promise<IUserDocument> {
    const { confirmPassword, phone, gender, ...rest } = data;

    let user: IUserDocument;

    try {
      // The password reaches the model in plain text: the pre save hook on the user schema
      // hashes it, so this is the only place a new password gets hashed on create.
      user = await authenticationRepository.createUser({
        ...rest,
        ...(phone ? { phone } : {}),
        ...(gender !== undefined ? { gender } : {}),
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException(duplicateFieldKey(error));
      }

      throw error;
    }

    await sendVerificationCode(user);

    return user;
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

    if (!user.isVerified) {
      throw new ForbiddenException("auth:account_not_verified");
    }

    const tokens = createToken({
      payload: { tokenVersion: user.tokenVersion ?? 0 },
      role: user.role,
      accessOptions: { subject: user.id },
      refreshOptions: { subject: user.id },
    });

    return { user, ...tokens };
  }

  async refreshToken({
    userId,
    role,
    tokenVersion,
    jti,
    exp,
  }: RefreshTokenParams): Promise<CreateTokenResult> {
    const outcome = await revokeToken({ jti, exp });

    if (outcome !== "revoked") {
      throw new UnauthorizedException("errors:invalid_token");
    }

    return createToken({
      payload: { tokenVersion },
      role,
      accessOptions: { subject: userId },
      refreshOptions: { subject: userId },
    });
  }

  async logout({ userId, logoutType, jti, exp }: LogoutParams): Promise<void> {
    switch (logoutType) {
      case LOGOUT_ENUM.ALL: {
        await authenticationRepository.incrementTokenVersion({ userId });
        return;
      }

      case LOGOUT_ENUM.DEVICE: {
        await revokeToken({ jti, exp });
        return;
      }

      default:
        throw new BadRequestException("validation:invalidLogoutType");
    }
  }

  async confirmEmail({ email, otp }: ConfirmEmailBody): Promise<void> {
    const normalizedEmail = normalizeEmail(email);

    const user = await authenticationRepository.findUserByEmail({
      email: normalizedEmail,
    });

    if (!user) {
      throw new BadRequestException("auth:invalid_otp");
    }

    if (user.isVerified) {
      return;
    }

    const outcome = await verifyOtp({
      email: normalizedEmail,
      purpose: VERIFY_PURPOSE,
      code: otp,
    });

    if (outcome === "locked") {
      throw new BadRequestException("errors:too_many_requests");
    }

    if (outcome !== "consumed") {
      throw new BadRequestException("auth:invalid_otp");
    }

    await authenticationRepository.markEmailVerified({ userId: user.id });
  }

  async resendOtp({ email }: ResendOtpBody): Promise<void> {
    const user = await authenticationRepository.findUserByEmail({
      email: normalizeEmail(email),
    });

    if (!user || user.isVerified) {
      return;
    }

    await sendVerificationCode(user);
  }

  async forgotPassword({ email }: ResendOtpBody): Promise<void> {
    const user = await authenticationRepository.findUserByEmail({
      email: normalizeEmail(email),
    });

    if (!user) {
      return;
    }

    await sendResetCode(user);
  }

  async resetPassword({
    email,
    otp,
    password,
  }: ResetPasswordBody): Promise<void> {
    const normalizedEmail = normalizeEmail(email);

    const user = await authenticationRepository.findUserByEmail({
      email: normalizedEmail,
    });

    if (!user) {
      throw new BadRequestException("auth:invalid_reset_code");
    }

    const outcome = await verifyOtp({
      email: normalizedEmail,
      purpose: RESET_PURPOSE,
      code: otp,
    });

    if (outcome === "locked") {
      throw new BadRequestException("errors:too_many_requests");
    }

    if (outcome !== "consumed") {
      throw new BadRequestException("auth:invalid_reset_code");
    }

    const passwordHash = await hashPassword({ plainText: password });

    // updatePassword bumps tokenVersion, so every old access and refresh token dies.
    await authenticationRepository.updatePassword({
      userId: user.id,
      password: passwordHash,
    });
  }

  async changePassword({
    userId,
    oldPassword,
    password,
  }: ChangePasswordParams): Promise<CreateTokenResult> {
    const user = await authenticationRepository.findUserById({
      userId,
      withPassword: true,
    });

    if (!user) {
      throw new NotFoundException("errors:not_found");
    }

    const oldMatches = await comparePassword({
      plainText: oldPassword,
      hashedPassword: user.password,
    });

    if (!oldMatches) {
      throw new BadRequestException("auth:current_password_incorrect");
    }

    if (oldPassword === password) {
      throw new BadRequestException("auth:same_password");
    }

    const passwordHash = await hashPassword({ plainText: password });

    const updated = await authenticationRepository.updatePassword({
      userId,
      password: passwordHash,
    });

    if (!updated) {
      throw new NotFoundException("errors:not_found");
    }

    // A fresh pair for this device; the tokenVersion bump logged out every other one.
    return createToken({
      payload: { tokenVersion: updated.tokenVersion ?? 0 },
      role: updated.role,
      accessOptions: { subject: updated.id },
      refreshOptions: { subject: updated.id },
    });
  }
}

export const authenticationService = new AuthenticationService();
