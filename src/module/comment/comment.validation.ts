import { z } from "zod";
import type { Translator } from "../../common/utils";
import {
  MAX_COMMENT_CONTENT_LENGTH,
  MAX_COMMENT_MENTIONS,
} from "../../database/model/comment.model";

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

const commentContentField = (t: Translator) =>
  z
    .string({
      error: (issue) =>
        issue.input === undefined
          ? t("comment:content_required")
          : t("validation:string"),
    })
    .trim()
    .min(1, { error: t("comment:content_required") })
    .max(MAX_COMMENT_CONTENT_LENGTH, {
      error: t("comment:comment_too_long", { max: MAX_COMMENT_CONTENT_LENGTH }),
    });

const commentMentionsField = (t: Translator) =>
  z.preprocess(
    parseStringListInput,
    z
      .array(objectIdField(t), { error: t("validation:invalid_type") })
      .max(MAX_COMMENT_MENTIONS, {
        error: t("comment:max_mentions", { max: MAX_COMMENT_MENTIONS }),
      }),
  );

const listQueryFields = (
  t: Translator,
  defaultSort: "oldest" | "newest",
) => ({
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
  sort: z
    .enum(["oldest", "newest"], { error: t("validation:enum_invalid") })
    .optional()
    .default(defaultSort),
});

export const createPostCommentSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      postId: objectIdField(t),
    }),
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        content: commentContentField(t),
        mentions: commentMentionsField(t).optional(),
      }),
    ),
  });

export const listPostCommentsSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      postId: objectIdField(t),
    }),
    query: z.preprocess(
      emptyToObject,
      z.strictObject({
        ...listQueryFields(t, "newest"),
      }),
    ),
  });

export const createCommentReplySchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      commentId: objectIdField(t),
    }),
    body: z.preprocess(
      emptyToObject,
      z.strictObject({
        content: commentContentField(t),
        mentions: commentMentionsField(t).optional(),
      }),
    ),
  });

export const listCommentRepliesSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      commentId: objectIdField(t),
    }),
    query: z.preprocess(
      emptyToObject,
      z.strictObject({
        ...listQueryFields(t, "oldest"),
      }),
    ),
  });

export const updateCommentSchema = (t: Translator) =>
  z
    .object({
      params: z.strictObject({
        commentId: objectIdField(t),
      }),
      body: z.preprocess(
        emptyToObject,
        z.strictObject({
          content: commentContentField(t).optional(),
          mentions: commentMentionsField(t).optional(),
        }),
      ),
    })
    .superRefine((data, ctx) => {
      if (
        data.body.content === undefined &&
        data.body.mentions === undefined
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["body", "content"],
          message: t("validation:required"),
        });
      }
    });

export const deleteCommentSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      commentId: objectIdField(t),
    }),
  });
