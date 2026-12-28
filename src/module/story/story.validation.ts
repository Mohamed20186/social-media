import { z } from "zod";
import { POST_PRIVACY_ENUM } from "../../common/enum";
import { generalFields, type Translator } from "../../common/utils";
import {
  HEX_COLOR_PATTERN,
  MAX_STORY_CONTENT_LENGTH,
  MAX_STORY_MENTIONS,
} from "../../database/model/story.model";

const privacyValues: number[] = Object.values(POST_PRIVACY_ENUM).filter(
  (value): value is number => typeof value === "number",
);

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

const parseStringListInput = (value: unknown): unknown => {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (Array.isArray(value)) {
    return value
      .flatMap((entry) => (typeof entry === "string" ? entry.split(",") : [entry]))
      .map((entry) => (typeof entry === "string" ? entry.trim() : entry))
      .filter((entry) => entry !== "");
  }

  if (typeof value === "string") {
    const trimmed = value.trim();

    if (!trimmed) {
      return [];
    }

    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);

        if (Array.isArray(parsed)) {
          return parsed.map((entry) =>
            typeof entry === "string" ? entry.trim() : entry,
          );
        }
      } catch {
        return [trimmed];
      }
    }

    return trimmed
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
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

const privacyField = (t: Translator) =>
  z.preprocess(
    parseNumberInput,
    z
      .number({ error: t("validation:enum_invalid") })
      .int({ error: t("validation:enum_invalid") })
      .refine((value) => privacyValues.includes(value), {
        error: t("validation:enum_invalid"),
      }),
  ) as unknown as z.ZodType<POST_PRIVACY_ENUM>;

const mentionsField = (t: Translator) =>
  z.preprocess(
    parseStringListInput,
    z
      .array(objectIdField(t), { error: t("validation:invalid_type") })
      .max(MAX_STORY_MENTIONS, {
        error: t("story:max_mentions", { max: MAX_STORY_MENTIONS }),
      }),
  );

const uploadedStoryImageSchema = (t: Translator) =>
  generalFields(t).file.loose();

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

export const createStorySchema = (t: Translator) =>
  z
    .object({
      body: z.preprocess(
        emptyToObject,
        z.strictObject({
          type: z
            .enum(["text", "image"], { error: t("validation:enum_invalid") })
            .optional(),
          content: z
            .string({ error: t("validation:string") })
            .trim()
            .max(MAX_STORY_CONTENT_LENGTH, {
              error: t("story:content_too_long", {
                max: MAX_STORY_CONTENT_LENGTH,
              }),
            })
            .optional(),
          backgroundColor: z
            .string({ error: t("validation:string") })
            .trim()
            .toLowerCase()
            .regex(HEX_COLOR_PATTERN, {
              error: t("story:invalid_background_color"),
            })
            .optional(),
          privacy: privacyField(t).optional(),
          mentions: mentionsField(t).optional(),
        }),
      ),
      file: uploadedStoryImageSchema(t).optional(),
    })
    .superRefine((data, ctx) => {
      const hasText =
        typeof data.body.content === "string" &&
        data.body.content.trim().length > 0;
      const hasFile = Boolean(data.file);

      if (!hasText && !hasFile) {
        ctx.addIssue({
          code: "custom",
          path: ["body", "content"],
          message: t("story:empty_story"),
        });
        return;
      }

      if (data.body.type === "image" && !hasFile) {
        ctx.addIssue({
          code: "custom",
          path: ["file"],
          message: t("story:media_required"),
        });
      }

      if (data.body.type === "text" && hasFile) {
        ctx.addIssue({
          code: "custom",
          path: ["body", "type"],
          message: t("story:type_mismatch"),
        });
      }
    });

export const storyIdParamSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      storyId: objectIdField(t),
    }),
  });

export const userStoriesParamSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      userId: objectIdField(t),
    }),
  });

export const storyViewersQuerySchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      storyId: objectIdField(t),
    }),
    query: z.preprocess(
      emptyToObject,
      z.strictObject({
        ...paginationFields(t),
      }),
    ),
  });
