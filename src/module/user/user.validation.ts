import { z } from "zod";
import {
  ACCOUNT_STATUS_ENUM,
  GENDER_ENUM,
  LANG_ENUM,
  ROLE_ENUM,
} from "../../common/enum";
import { generalFields, type Translator } from "../../common/utils";

const genderValues: number[] = Object.values(GENDER_ENUM).filter(
  (value): value is number => typeof value === "number",
);
const langValues: number[] = Object.values(LANG_ENUM).filter(
  (value): value is number => typeof value === "number",
);
const roleValues: number[] = Object.values(ROLE_ENUM).filter(
  (value): value is number => typeof value === "number",
);
const adminAllowedStatuses: number[] = [
  ACCOUNT_STATUS_ENUM.ACTIVE,
  ACCOUNT_STATUS_ENUM.SUSPENDED,
];

const emptyToObject = (value: unknown): unknown =>
  value === undefined || value === null ? {} : value;

const parseNumberInput = (value: unknown): unknown => {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value.trim());

    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }

  return value;
};

const parseBooleanInput = (value: unknown): unknown => {
  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();

    if (normalized === "true" || normalized === "1") {
      return true;
    }

    if (normalized === "false" || normalized === "0") {
      return false;
    }
  }

  return value;
};

const objectIdField = (t: Translator) =>
  z
    .string({
      error: (issue) =>
        issue.input === undefined
          ? t("validation:required")
          : t("validation:string"),
    })
    .trim()
    .regex(/^[0-9a-fA-F]{24}$/, {
      error: t("validation:invalid_object_id"),
    });

const paginationFields = (t: Translator) => ({
  page: z
    .preprocess(
      parseNumberInput,
      z
        .number({ error: t("validation:number_invalid") })
        .int({ error: t("validation:number_invalid") })
        .min(1, { error: t("validation:invalid_type") }),
    )
    .optional()
    .default(1),
  limit: z
    .preprocess(
      parseNumberInput,
      z
        .number({ error: t("validation:number_invalid") })
        .int({ error: t("validation:number_invalid") })
        .min(1, { error: t("validation:invalid_type") })
        .max(50, { error: t("validation:invalid_type") }),
    )
    .optional()
    .default(10),
});

export const uploadedImageSchema = (t: Translator) =>
  generalFields(t).file.loose();

export const uploadImageSchema = (t: Translator) =>
  z.object({
    file: uploadedImageSchema(t),
  });

export type UploadImageBody = z.infer<ReturnType<typeof uploadImageSchema>>;

export const updateProfileSchema = (t: Translator) => {
  const fields = generalFields(t);

  return z
    .object({
      body: z.preprocess(
        emptyToObject,
        z.strictObject({
          firstName: fields.firstName.optional(),
          lastName: fields.lastName.optional(),
          username: z
            .string({ error: t("validation:string") })
            .trim()
            .toLowerCase()
            .min(3, { error: t("validation:usernameMin") })
            .max(30, { error: t("validation:usernameMax") })
            .regex(/^[a-z0-9._]+$/, { error: t("validation:usernameInvalid") })
            .optional(),
          phone: z
            .union([fields.egyptianPhone, z.literal(""), z.null()])
            .optional(),
          gender: (z.preprocess(
            parseNumberInput,
            z
              .number({ error: t("validation:invalidGender") })
              .int({ error: t("validation:invalidGender") })
              .refine((val) => genderValues.includes(val), {
                error: t("validation:invalidGender"),
              }),
          ) as unknown as z.ZodType<GENDER_ENUM>).optional(),
          preferredLanguage: (z.preprocess(
            parseNumberInput,
            z
              .number({ error: t("validation:enum_invalid") })
              .int({ error: t("validation:enum_invalid") })
              .refine((val) => langValues.includes(val), {
                error: t("validation:enum_invalid"),
              }),
          ) as unknown as z.ZodType<LANG_ENUM>).optional(),
          bio: z
            .string({ error: t("validation:string") })
            .trim()
            .max(160, { error: t("user:bio_too_long", { max: 160 }) })
            .optional(),
          location: z
            .union([
              z
                .string({ error: t("validation:string") })
                .trim()
                .max(100, { error: t("user:location_too_long", { max: 100 }) }),
              z.null(),
            ])
            .optional(),
          website: z
            .union([
              z
                .string({ error: t("validation:string") })
                .trim()
                .max(200, { error: t("user:website_too_long", { max: 200 }) })
                .regex(/^https?:\/\/\S+\.\S+$/, {
                  error: t("validation:url_invalid"),
                }),
              z.literal(""),
              z.null(),
            ])
            .optional(),
          dateOfBirth: z
            .union([
              z
                .string({ error: t("validation:invalid_date") })
                .trim()
                .refine(
                  (val) => {
                    if (!val) {
                      return true;
                    }

                    const parsed = new Date(val);
                    return (
                      !Number.isNaN(parsed.getTime()) &&
                      parsed.getTime() < Date.now()
                    );
                  },
                  { error: t("user:dob_in_past") },
                ),
              z.null(),
            ])
            .optional(),
          interests: z
            .array(
              z
                .string({ error: t("validation:string") })
                .trim()
                .toLowerCase()
                .min(1, { error: t("validation:required") })
                .max(40, { error: t("validation:invalid_type") }),
            )
            .max(10, { error: t("user:max_interests", { max: 10 }) })
            .optional(),
          isPrivate: z
            .preprocess(
              parseBooleanInput,
              z.boolean({ error: t("validation:invalid_type") }),
            )
            .optional(),
        }),
      ),
    })
    .superRefine((data, ctx) => {
      if (Object.keys(data.body).length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["body"],
          message: t("validation:required"),
        });
      }
    });
};

export const updateUserPrivacySchema = (t: Translator) =>
  z.object({
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        isPrivate: z
          .preprocess(
            parseBooleanInput,
            z.boolean({ error: t("validation:invalid_type") }),
          )
          .optional(),
        autoAcceptPending: z
          .preprocess(
            parseBooleanInput,
            z.boolean({ error: t("validation:invalid_type") }),
          )
          .optional()
          .default(true),
      }),
    ),
  });

export const updateUserLanguageSchema = (t: Translator) =>
  z.object({
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        preferredLanguage: z.preprocess(
          parseNumberInput,
          z
            .number({ error: t("validation:enum_invalid") })
            .int({ error: t("validation:enum_invalid") })
            .refine((val) => langValues.includes(val), {
              error: t("validation:enum_invalid"),
            }),
        ) as unknown as z.ZodType<LANG_ENUM>,
      }),
    ),
  });

export const deleteAccountSchema = (t: Translator) =>
  z.object({
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        password: z
          .string({ error: t("validation:string") })
          .min(1, { error: t("validation:required") })
          .optional(),
      }),
    ),
  });

export const searchUsersSchema = (t: Translator) =>
  z.object({
    query: z.strictObject({
      ...paginationFields(t),
      q: z
        .string({
          error: (issue) =>
            issue.input === undefined
              ? t("validation:required")
              : t("validation:string"),
        })
        .trim()
        .min(1, { error: t("validation:required") })
        .max(100, { error: t("validation:invalid_type") }),
    }),
  });

export const suggestionsQuerySchema = (t: Translator) =>
  z.object({
    query: z.strictObject({
      limit: z
        .preprocess(
          parseNumberInput,
          z
            .number({ error: t("validation:number_invalid") })
            .int({ error: t("validation:number_invalid") })
            .min(1)
            .max(30),
        )
        .optional()
        .default(10),
    }),
  });

export const userPaginationQuerySchema = (t: Translator) =>
  z.object({
    query: z.strictObject({
      ...paginationFields(t),
    }),
  });

export const userIdParamSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      userId: objectIdField(t),
    }),
  });

export const userIdWithPaginationSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      userId: objectIdField(t),
    }),
    query: z.strictObject({
      ...paginationFields(t),
    }),
  });

export const usernameParamSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      username: z
        .string({ error: t("validation:string") })
        .trim()
        .toLowerCase()
        .min(3, { error: t("validation:usernameMin") })
        .max(30, { error: t("validation:usernameMax") })
        .regex(/^[a-z0-9._]+$/, { error: t("validation:usernameInvalid") }),
    }),
  });

export const adminUpdateStatusSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      userId: objectIdField(t),
    }),
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        status: z.preprocess(
          parseNumberInput,
          z
            .number({ error: t("validation:enum_invalid") })
            .int({ error: t("validation:enum_invalid") })
            .refine((val) => adminAllowedStatuses.includes(val), {
              error: t("validation:enum_invalid"),
            }),
        ) as unknown as z.ZodType<ACCOUNT_STATUS_ENUM>,
      }),
    ),
  });

export const adminUpdateRoleSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      userId: objectIdField(t),
    }),
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        role: z.preprocess(
          parseNumberInput,
          z
            .number({ error: t("validation:enum_invalid") })
            .int({ error: t("validation:enum_invalid") })
            .refine((val) => roleValues.includes(val), {
              error: t("validation:enum_invalid"),
            }),
        ) as unknown as z.ZodType<ROLE_ENUM>,
      }),
    ),
  });

export const adminBlueVerifySchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      userId: objectIdField(t),
    }),
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        isBlueVerified: z.preprocess(
          parseBooleanInput,
          z.boolean({ error: t("validation:invalid_type") }),
        ),
      }),
    ),
  });
