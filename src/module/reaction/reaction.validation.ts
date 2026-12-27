import { z } from "zod";
import {
  REACTION_LABEL_TO_ENUM,
  REACTION_TYPE_ENUM,
  type ReactionLabel,
} from "../../common/enum";
import type { Translator } from "../../common/utils";

const numericReactionValues: number[] = Object.values(
  REACTION_TYPE_ENUM,
).filter((value): value is number => typeof value === "number");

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

export const parseReactionTypeInput = (value: unknown): unknown => {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();

    if (!trimmed) {
      return value;
    }

    if (trimmed in REACTION_LABEL_TO_ENUM) {
      return REACTION_LABEL_TO_ENUM[trimmed as ReactionLabel];
    }

    const asNum = Number(trimmed);
    if (Number.isInteger(asNum)) {
      return asNum;
    }
  }

  return value;
};

const normalizeReactionBody = (raw: unknown): unknown => {
  if (raw === undefined || raw === null) {
    return {};
  }

  if (typeof raw === "object" && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>;

    if (record.type === undefined && record.reaction !== undefined) {
      const { reaction, ...rest } = record;
      return { ...rest, type: reaction };
    }
  }

  return raw;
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

export const reactionTypeField = (t: Translator) =>
  z.preprocess(
    parseReactionTypeInput,
    z
      .number({ error: t("post:invalid_reaction") })
      .int({ error: t("post:invalid_reaction") })
      .refine((val) => numericReactionValues.includes(val), {
        error: t("post:invalid_reaction"),
      }),
  ) as unknown as z.ZodType<REACTION_TYPE_ENUM>;

const paginationFields = (t: Translator) => ({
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
});

export const postReactionBodySchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      postId: objectIdField(t),
    }),
    body: z.preprocess(
      normalizeReactionBody,
      z.strictObject({
        type: reactionTypeField(t).optional().default(REACTION_TYPE_ENUM.LIKE),
      }),
    ),
  });

export const removePostReactionSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      postId: objectIdField(t),
    }),
  });

export const listPostReactionsSchema = (t: Translator) =>
  z.object({
    params: z.strictObject({
      postId: objectIdField(t),
    }),
    query: z.strictObject({
      ...paginationFields(t),
      type: reactionTypeField(t).optional(),
    }),
  });

export const listMyReactionsSchema = (t: Translator) =>
  z.object({
    query: z.preprocess(
      emptyToObject,
      z.strictObject({
        ...paginationFields(t),
        type: reactionTypeField(t).optional(),
      }),
    ),
  });
