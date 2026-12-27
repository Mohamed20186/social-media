import mongoose from "mongoose";
import type { InferSchemaType } from "mongoose";
import type { IComment } from "../../common/interface/comment.interface";

export const MAX_COMMENT_CONTENT_LENGTH = 2000;
export const MAX_COMMENT_MENTIONS = 20;

const commentSchema: mongoose.Schema<IComment> = new mongoose.Schema<IComment>(
  {
    post: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Post",
      required: [true, "Comment post is required"],
      index: true,
    },

    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Comment author is required"],
      index: true,
    },

    parentComment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Comment",
      index: true,
    },

    content: {
      type: String,
      required: [true, "Comment content is required"],
      trim: true,
      minlength: [1, "Comment content is required"],
      maxlength: [
        MAX_COMMENT_CONTENT_LENGTH,
        `Comment cannot exceed ${MAX_COMMENT_CONTENT_LENGTH} characters`,
      ],
    },

    mentions: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
      validate: {
        validator: (values: unknown[]) => values.length <= MAX_COMMENT_MENTIONS,
        message: `A comment can mention at most ${MAX_COMMENT_MENTIONS} users`,
      },
    },

    repliesCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    editedAt: {
      type: Date,
    },

    frozenAt: {
      type: Date,
    },

    frozenBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    deletedAt: {
      type: Date,
    },

    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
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

commentSchema.pre("save", function () {
  if (!this.isNew && this.isModified("content")) {
    this.editedAt = new Date();
  }
});

commentSchema.virtual("isEdited").get(function () {
  return Boolean(this.editedAt);
});

commentSchema.virtual("isFrozen").get(function () {
  return Boolean(this.frozenAt);
});

commentSchema.virtual("isDeleted").get(function () {
  return Boolean(this.deletedAt);
});

commentSchema.virtual("isReply").get(function () {
  return Boolean(this.parentComment);
});

commentSchema.index(
  { post: 1, parentComment: 1, deletedAt: 1, createdAt: -1 },
  { name: "post_top_level_comments" },
);
commentSchema.index(
  { parentComment: 1, deletedAt: 1, createdAt: 1 },
  { name: "comment_replies" },
);
commentSchema.index(
  { author: 1, createdAt: -1 },
  { name: "author_comments" },
);

export type CommentDocument = InferSchemaType<typeof commentSchema>;

export const Comment = mongoose.model<IComment>("Comment", commentSchema);
