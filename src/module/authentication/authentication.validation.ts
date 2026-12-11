import { z } from "zod";
import { generalFields, type Translator } from "../../common/utils";
import { GENDER_ENUM, LOGOUT_ENUM } from "../../enum";

// GENDER_ENUM and LOGOUT_ENUM are plain frozen objects, so Object.values()
// already gives numbers only (no reverse mapping like a TS enum).
const genderValues: number[] = Object.values(GENDER_ENUM);
const logoutValues: number[] = Object.values(LOGOUT_ENUM);

// ---------------------------------------------------------------- bodies

export const loginBodySchema = (t: Translator) => {
  const fields = generalFields(t);

  return z.strictObject({
    email: fields.email,
    password: fields.password,
  });
};

export const signupBodySchema = (t: Translator) => {
  const fields = generalFields(t);

  return loginBodySchema(t)
    .safeExtend({
      password: fields.strongPassword,

      firstName: fields.firstName,

      lastName: fields.lastName,

      phone: fields.egyptianPhone.optional(),

      gender: z
        .number()
        .int()
        .refine((value) => genderValues.includes(value), {
          error: t("validation:invalidGender"),
        })
        .optional(),

      confirmPassword: fields.password,
    })
    .superRefine((data, ctx) => {
      if (data.password !== data.confirmPassword) {
        ctx.addIssue({
          code: "custom",
          message: t("validation:passwordMismatch"),
          path: ["confirmPassword"],
        });
      }

      const normalizedPassword = data.password.toLowerCase();

      if (
        normalizedPassword.includes(data.firstName.toLowerCase()) ||
        normalizedPassword.includes(data.lastName.toLowerCase())
      ) {
        ctx.addIssue({
          code: "custom",
          message: t("validation:passwordContainsName"),
          path: ["password"],
        });
      }
    });
};

export const logoutBodySchema = (t: Translator) => {
  return z.strictObject({
    logoutType: z
      .number()
      .int()
      .refine((value) => logoutValues.includes(value), {
        error: t("validation:invalidLogoutType"),
      }),
  });
};

export const confirmEmailBodySchema = (t: Translator) => {
  const fields = generalFields(t);

  return z.strictObject({
    email: fields.email,
    otp: z
      .string({
        error: (issue) =>
          issue.input === undefined
            ? t("validation:required")
            : t("validation:string"),
      })
      .trim()
      .regex(/^\d{6}$/, {
        error: t("validation:invalidOtp"),
      }),
  });
};

export const resendOtpBodySchema = (t: Translator) => {
  const fields = generalFields(t);

  return z.strictObject({
    email: fields.email,
  });
};

export const resetPasswordBodySchema = (t: Translator) => {
  const fields = generalFields(t);

  return confirmEmailBodySchema(t)
    .safeExtend({
      password: fields.strongPassword,
      confirmPassword: fields.password,
    })
    .superRefine((data, ctx) => {
      if (data.password !== data.confirmPassword) {
        ctx.addIssue({
          code: "custom",
          message: t("validation:passwordMismatch"),
          path: ["confirmPassword"],
        });
      }
    });
};

export const changePasswordBodySchema = (t: Translator) => {
  const fields = generalFields(t);

  return z
    .strictObject({
      oldPassword: fields.password,
      password: fields.strongPassword,
      confirmPassword: fields.password,
    })
    .superRefine((data, ctx) => {
      if (data.password !== data.confirmPassword) {
        ctx.addIssue({
          code: "custom",
          message: t("validation:passwordMismatch"),
          path: ["confirmPassword"],
        });
      }
    });
};

// ------------------------------------------------------ full request schemas
// These are the ones the validation middleware takes: (t) => z.object({ body }).

export const loginSchema = (t: Translator) =>
  z.object({
    body: loginBodySchema(t),
  });

export const signupSchema = (t: Translator) =>
  z.object({
    body: signupBodySchema(t),
  });

export const logoutSchema = (t: Translator) =>
  z.object({
    body: logoutBodySchema(t),
  });

export const confirmEmailSchema = (t: Translator) =>
  z.object({
    body: confirmEmailBodySchema(t),
  });

export const resendOtpSchema = (t: Translator) =>
  z.object({
    body: resendOtpBodySchema(t),
  });

export const forgotPasswordSchema = (t: Translator) =>
  z.object({
    body: resendOtpBodySchema(t),
  });

export const resetPasswordSchema = (t: Translator) =>
  z.object({
    body: resetPasswordBodySchema(t),
  });

export const changePasswordSchema = (t: Translator) =>
  z.object({
    body: changePasswordBodySchema(t),
  });

// ---------------------------------------------------------------- types
// Inferred straight from the schemas, so the service methods can be typed
// from the same source of truth instead of a hand-written interface.

export type LoginBody = z.infer<ReturnType<typeof loginBodySchema>>;
export type SignupBody = z.infer<ReturnType<typeof signupBodySchema>>;
export type LogoutBody = z.infer<ReturnType<typeof logoutBodySchema>>;
export type ConfirmEmailBody = z.infer<ReturnType<typeof confirmEmailBodySchema>>;
export type ResendOtpBody = z.infer<ReturnType<typeof resendOtpBodySchema>>;
export type ResetPasswordBody = z.infer<ReturnType<typeof resetPasswordBodySchema>>;
export type ChangePasswordBody = z.infer<ReturnType<typeof changePasswordBodySchema>>;
