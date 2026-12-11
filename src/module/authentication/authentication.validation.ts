import { z } from "zod";
import { generalFields, type Translator } from "../../common/utils";
import { GENDER_ENUM, LOGOUT_ENUM } from "../../common/enum";

const genderValues: number[] = Object.values(GENDER_ENUM).filter(
    (value) => typeof value === "number",
);
const logoutValues: number[] = Object.values(LOGOUT_ENUM).filter(
    (value) => typeof value === "number",
);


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
            username: z
                .string()
                .trim()
                .toLowerCase()
                .min(3, t("validation:usernameMin"))
                .max(30, t("validation:usernameMax"))
                .regex(/^[a-z0-9._]+$/, t("validation:usernameInvalid")),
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



export type LoginBody = z.infer<ReturnType<typeof loginBodySchema>>;
export type SignupBody = z.infer<ReturnType<typeof signupBodySchema>>;
export type LogoutBody = z.infer<ReturnType<typeof logoutBodySchema>>;
export type ConfirmEmailBody = z.infer<ReturnType<typeof confirmEmailBodySchema>>;
export type ResendOtpBody = z.infer<ReturnType<typeof resendOtpBodySchema>>;
export type ResetPasswordBody = z.infer<ReturnType<typeof resetPasswordBodySchema>>;
export type ChangePasswordBody = z.infer<ReturnType<typeof changePasswordBodySchema>>;
