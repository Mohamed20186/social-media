import { z } from "zod";
import type { Translator } from "../../common/utils";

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

export const registerDeviceTokenSchema = (t: Translator) =>
  z.object({
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        fcmToken: z
          .string({
            error: (issue) =>
              issue.input === undefined
                ? t("validation:required")
                : t("validation:string"),
          })
          .trim()
          .min(20, { error: t("validation:invalid_type") })
          .max(4096, { error: t("validation:invalid_type") }),
        platform: z
          .enum(["web", "android", "ios"], {
            error: t("validation:enum_invalid"),
          })
          .optional()
          .default("web"),
      }),
    ),
  });

export const unregisterDeviceTokenSchema = (t: Translator) =>
  z
    .object({
      body: z.preprocess(
        emptyToObject,
        z.strictObject({
          fcmToken: z
            .string({ error: t("validation:string") })
            .trim()
            .min(1)
            .max(4096)
            .optional(),
          allDevices: z
            .preprocess(
              parseBooleanInput,
              z.boolean({ error: t("validation:invalid_type") }),
            )
            .optional()
            .default(false),
        }),
      ),
    })
    .superRefine((data, ctx) => {
      if (!data.body.allDevices && !data.body.fcmToken) {
        ctx.addIssue({
          code: "custom",
          path: ["body", "fcmToken"],
          message: t("validation:required"),
        });
      }
    });

export const sendTestNotificationSchema = (t: Translator) =>
  z.object({
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        title: z
          .string({ error: t("validation:string") })
          .trim()
          .min(1)
          .max(140)
          .optional(),
        body: z
          .string({ error: t("validation:string") })
          .trim()
          .min(1)
          .max(500)
          .optional(),
        fcmToken: z
          .string({ error: t("validation:string") })
          .trim()
          .min(20)
          .max(4096)
          .optional(),
      }),
    ),
  });

export const listNotificationsSchema = (t: Translator) =>
  z.object({
    query: z.strictObject({
      page: z
        .preprocess(
          parseNumberInput,
          z
            .number({ error: t("validation:number_invalid") })
            .int({ error: t("validation:number_invalid") })
            .min(1),
        )
        .optional()
        .default(1),
      limit: z
        .preprocess(
          parseNumberInput,
          z
            .number({ error: t("validation:number_invalid") })
            .int({ error: t("validation:number_invalid") })
            .min(1)
            .max(50),
        )
        .optional()
        .default(10),
      unreadOnly: z
        .preprocess(
          parseBooleanInput,
          z.boolean({ error: t("validation:invalid_type") }),
        )
        .optional()
        .default(false),
    }),
  });

export const notificationIdParamSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      notificationId: objectIdField(t),
    }),
  });
