import { z } from "zod";
import { POST_PRIVACY_ENUM } from "../../common/enum";
import { generalFields, type Translator } from "../../common/utils";
import {
  MAX_POST_ATTACHMENTS,
  MAX_POST_CONTENT_LENGTH,
  MAX_POST_MENTIONS,
} from "../../database/model/post.model";

const privacyValues: number[] = Object.values(POST_PRIVACY_ENUM).filter(
  (value): value is number => typeof value === "number",
);

const emptyToObject = (value: unknown): unknown =>
  value === undefined || value === null ? {} : value;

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

export const objectIdField = (t: Translator) =>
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

export const privacyField = (t: Translator) =>
  z.preprocess(
    parseNumberInput,
    z
      .number({ error: t("validation:enum_invalid") })
      .int({ error: t("validation:enum_invalid") })
      .refine((value) => privacyValues.includes(value), {
        error: t("validation:enum_invalid"),
      }),
  ) as unknown as z.ZodType<POST_PRIVACY_ENUM>;

const booleanField = (t: Translator) =>
  z.preprocess(
    parseBooleanInput,
    z.boolean({ error: t("validation:invalid_type") }),
  );

const mentionsField = (t: Translator) =>
  z.preprocess(
    parseStringListInput,
    z
      .array(objectIdField(t), { error: t("validation:invalid_type") })
      .max(MAX_POST_MENTIONS, {
        error: t("post:max_mentions", { max: MAX_POST_MENTIONS }),
      }),
  );

const uploadedPostFileSchema = (t: Translator) =>
  generalFields(t).file.loose();

const paginationFields = (t: Translator) => ({
  page: z.preprocess(
    parseNumberInput,
    z
      .number({ error: t("validation:number_invalid") })
      .int({ error: t("validation:number_invalid") })
      .min(1, { error: t("validation:invalid_type") }),
  )
    .optional()
    .default(1),
  limit: z.preprocess(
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

export const createPostSchema = (t: Translator) =>
  z
    .object({
      body: z.preprocess(
        emptyToObject,
        z.strictObject({
          content: z
            .string({ error: t("validation:string") })
            .trim()
            .max(MAX_POST_CONTENT_LENGTH, {
              error: t("post:content_too_long", { max: MAX_POST_CONTENT_LENGTH }),
            })
            .optional(),
          privacy: privacyField(t).optional(),
          mentions: mentionsField(t).optional(),
          allowComments: booleanField(t).optional(),
        }),
      ),
      files: z
        .array(uploadedPostFileSchema(t))
        .max(MAX_POST_ATTACHMENTS, {
          error: t("post:max_attachments", { max: MAX_POST_ATTACHMENTS }),
        })
        .optional(),
    })
    .superRefine((data, ctx) => {
      const hasText =
        typeof data.body.content === "string" &&
        data.body.content.trim().length > 0;
      const hasFiles = Array.isArray(data.files) && data.files.length > 0;

      if (!hasText && !hasFiles) {
        ctx.addIssue({
          code: "custom",
          path: ["body", "content"],
          message: t("post:empty_post"),
        });
      }
    });

export const sharePostSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      postId: objectIdField(t),
    }),
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        content: z
          .string({ error: t("validation:string") })
          .trim()
          .max(MAX_POST_CONTENT_LENGTH, {
            error: t("post:content_too_long", { max: MAX_POST_CONTENT_LENGTH }),
          })
          .optional(),
        privacy: privacyField(t).optional(),
        mentions: mentionsField(t).optional(),
        allowComments: booleanField(t).optional(),
      }),
    ),
  });

export const updatePostSchema = (t: Translator) =>
  z
    .object({
      params: z.strictObject({
        postId: objectIdField(t),
      }),
      body: z.preprocess(
        emptyToObject,
        z.strictObject({
          content: z
            .string({ error: t("validation:string") })
            .trim()
            .max(MAX_POST_CONTENT_LENGTH, {
              error: t("post:content_too_long", { max: MAX_POST_CONTENT_LENGTH }),
            })
            .optional(),
          privacy: privacyField(t).optional(),
          mentions: mentionsField(t).optional(),
          allowComments: booleanField(t).optional(),
          removeAttachmentKeys: z
            .preprocess(
              parseStringListInput,
              z.array(z.string().trim().min(1)).max(MAX_POST_ATTACHMENTS),
            )
            .optional(),
        }),
      ),
      files: z
        .array(uploadedPostFileSchema(t))
        .max(MAX_POST_ATTACHMENTS, {
          error: t("post:max_attachments", { max: MAX_POST_ATTACHMENTS }),
        })
        .optional(),
    })
    .superRefine((data, ctx) => {
      const hasBodyChange =
        data.body.content !== undefined ||
        data.body.privacy !== undefined ||
        data.body.mentions !== undefined ||
        data.body.allowComments !== undefined ||
        (data.body.removeAttachmentKeys !== undefined &&
          data.body.removeAttachmentKeys.length > 0);
      const hasNewFiles = Array.isArray(data.files) && data.files.length > 0;

      if (!hasBodyChange && !hasNewFiles) {
        ctx.addIssue({
          code: "custom",
          path: ["body"],
          message: t("validation:required"),
        });
      }
    });

export const postIdParamSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      postId: objectIdField(t),
    }),
  });

export const updatePostPrivacySchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      postId: objectIdField(t),
    }),
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        privacy: privacyField(t),
      }),
    ),
  });

export const togglePostCommentsSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      postId: objectIdField(t),
    }),
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        allowComments: booleanField(t).optional(),
      }),
    ),
  });

export const togglePostPinSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      postId: objectIdField(t),
    }),
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        isPinned: booleanField(t).optional(),
      }),
    ),
  });

export const feedQuerySchema = (t: Translator) =>
  z.object({
    query: z.strictObject({
      ...paginationFields(t),
    }),
  });

export const exploreQuerySchema = (t: Translator) =>
  z.object({
    query: z.strictObject({
      ...paginationFields(t),
      sort: z
        .enum(["latest", "popular"], { error: t("validation:enum_invalid") })
        .optional()
        .default("latest"),
      hashtag: z
        .string({ error: t("validation:string") })
        .trim()
        .min(1)
        .max(50)
        .transform((val) => val.replace(/^#+/, ""))
        .optional(),
    }),
  });

export const searchPostsSchema = (t: Translator) =>
  z
    .object({
      query: z.strictObject({
        ...paginationFields(t),
        q: z
          .string({ error: t("validation:string") })
          .trim()
          .min(1)
          .max(200)
          .optional(),
        hashtag: z
          .string({ error: t("validation:string") })
          .trim()
          .min(1)
          .max(50)
          .optional(),
        authorId: objectIdField(t).optional(),
      }),
    })
    .superRefine((data, ctx) => {
      if (!data.query.q && !data.query.hashtag && !data.query.authorId) {
        ctx.addIssue({
          code: "custom",
          path: ["query", "q"],
          message: t("validation:required"),
        });
      }
    });

export const hashtagPostsSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      tag: z
        .string({ error: t("validation:string") })
        .trim()
        .min(1, { error: t("validation:required") })
        .max(50, { error: t("validation:invalid_type") }),
    }),
    query: z.strictObject({
      ...paginationFields(t),
    }),
  });

export const userPostsSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      userId: objectIdField(t),
    }),
    query: z.strictObject({
      ...paginationFields(t),
    }),
  });

export const postLikesListSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      postId: objectIdField(t),
    }),
    query: z.strictObject({
      ...paginationFields(t),
    }),
  });

export const archivedPostsQuerySchema = (t: Translator) =>
  z.object({
    query: z.strictObject({
      ...paginationFields(t),
      state: z
        .enum(["all", "frozen", "deleted"], {
          error: t("validation:enum_invalid"),
        })
        .optional()
        .default("all"),
    }),
  });
