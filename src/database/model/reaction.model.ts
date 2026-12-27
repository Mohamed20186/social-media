import mongoose from "mongoose";
import type { InferSchemaType } from "mongoose";
import {
  REACTION_META,
  REACTION_TARGET_ENUM,
  REACTION_TYPE_ENUM,
} from "../../common/enum";
import type { IReaction } from "../../common/interface/reaction.interface";

const numericValues = (source: object): number[] =>
  Object.values(source).filter((value): value is number => typeof value === "number");

const stringValues = (source: object): string[] =>
  Object.values(source).filter((value): value is string => typeof value === "string");

const reactionSchema: mongoose.Schema<IReaction> = new mongoose.Schema<IReaction>(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Reaction author is required"],
    },

    targetType: {
      type: String,
      required: true,
      enum: stringValues(REACTION_TARGET_ENUM),
      default: REACTION_TARGET_ENUM.POST,
    },

    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: "targetType",
      required: [true, "Reaction target is required"],
    },

    type: {
      type: Number,
      required: [true, "Reaction type is required"],
      enum: numericValues(REACTION_TYPE_ENUM),
    },
  },
  {
    timestamps: true,
    strict: true,
    strictQuery: true,
    toJSON: { virtuals: true, versionKey: false },
    toObject: { virtuals: true },
  },
);

reactionSchema.virtual("label").get(function () {
  return REACTION_META[this.type]?.label ?? "like";
});

reactionSchema.virtual("emoji").get(function () {
  return REACTION_META[this.type]?.emoji ?? "👍";
});

reactionSchema.index(
  { targetType: 1, targetId: 1, user: 1 },
  { unique: true, name: "unique_user_target_reaction" },
);
reactionSchema.index(
  { targetType: 1, targetId: 1, type: 1, createdAt: -1 },
  { name: "target_reactions_by_type" },
);
reactionSchema.index(
  { user: 1, targetType: 1, createdAt: -1 },
  { name: "user_reactions" },
);

export type ReactionDocument = InferSchemaType<typeof reactionSchema>;

export const Reaction = mongoose.model<IReaction>("Reaction", reactionSchema);
