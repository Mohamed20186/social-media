import mongoose from "mongoose";
import type { InferSchemaType } from "mongoose";
import { POST_PRIVACY_ENUM } from "../../common/enum";
import type {
  IPost,
  IPostAttachment,
  IReactionsSummary,
} from "../../common/interface";

export const MAX_POST_CONTENT_LENGTH = 5000;
export const MAX_POST_ATTACHMENTS = 10;
export const MAX_POST_HASHTAGS = 30;
export const MAX_POST_MENTIONS = 50;

const enumValues = (source: object): number[] =>
  Object.values(source).filter((value): value is number => typeof value === "number");

const HASHTAG_PATTERN = /#([\p{L}\p{N}_]{1,50})/gu;

export const extractHashtags = (content: string): string[] => {
  const tags = new Set<string>();

  for (const match of content.matchAll(HASHTAG_PATTERN)) {
    if (match[1]) {
      tags.add(match[1].toLowerCase());
    }
  }

  return [...tags].slice(0, MAX_POST_HASHTAGS);
};

const attachmentSchema = new mongoose.Schema<IPostAttachment>(
  {
    key: {
      type: String,
      required: [true, "Attachment key is required"],
      trim: true,
    },
    url: {
      type: String,
      trim: true,
    },
    mimeType: {
      type: String,
      required: [true, "Attachment type is required"],
      trim: true,
    },
    size: {
      type: Number,
      min: 0,
    },
  },
  { _id: false },
);

const postSchema: mongoose.Schema<IPost> = new mongoose.Schema<IPost>(
  {
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Post author is required"],
    },

    content: {
      type: String,
      trim: true,
      maxlength: [
        MAX_POST_CONTENT_LENGTH,
        `Post cannot exceed ${MAX_POST_CONTENT_LENGTH} characters`,
      ],
    },

    attachments: {
      type: [attachmentSchema],
      default: [],
      validate: {
        validator: (values: IPostAttachment[]) => values.length <= MAX_POST_ATTACHMENTS,
        message: `A post can have at most ${MAX_POST_ATTACHMENTS} attachments`,
      },
    },

    privacy: {
      type: Number,
      enum: enumValues(POST_PRIVACY_ENUM),
      default: POST_PRIVACY_ENUM.PUBLIC,
    },

    hashtags: {
      type: [{ type: String, trim: true, lowercase: true }],
      default: [],
    },

    mentions: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
      validate: {
        validator: (values: unknown[]) => values.length <= MAX_POST_MENTIONS,
        message: `A post can mention at most ${MAX_POST_MENTIONS} users`,
      },
    },

    sharedPost: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Post",
    },

    likes: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
      select: false,
    },

    savedBy: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
      select: false,
    },

    allowComments: {
      type: Boolean,
      default: true,
    },

    isPinned: {
      type: Boolean,
      default: false,
    },

    likesCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    reactionsCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    reactionsSummary: {
      type: new mongoose.Schema<IReactionsSummary>(
        {
          like: { type: Number, default: 0, min: 0 },
          love: { type: Number, default: 0, min: 0 },
          care: { type: Number, default: 0, min: 0 },
          haha: { type: Number, default: 0, min: 0 },
          wow: { type: Number, default: 0, min: 0 },
          sad: { type: Number, default: 0, min: 0 },
          angry: { type: Number, default: 0, min: 0 },
        },
        { _id: false },
      ),
      default: () => ({
        like: 0,
        love: 0,
        care: 0,
        haha: 0,
        wow: 0,
        sad: 0,
        angry: 0,
      }),
    },

    commentsCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    sharesCount: {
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
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (_doc, ret) => {
        delete (ret as { likes?: unknown }).likes;
        delete (ret as { savedBy?: unknown }).savedBy;
        return ret;
      },
    },
    toObject: { virtuals: true },
  },
);

postSchema.pre("validate", function () {
  const hasContent = typeof this.content === "string" && this.content.trim().length > 0;
  const hasAttachments = this.attachments.length > 0;
  const hasSharedPost = Boolean(this.sharedPost);

  if (!hasContent && !hasAttachments && !hasSharedPost) {
    this.invalidate("content", "A post needs content, an attachment, or a shared post");
  }
});

postSchema.pre("save", function () {
  if (this.isModified("content")) {
    this.hashtags = extractHashtags(this.content ?? "");

    if (!this.isNew) {
      this.editedAt = new Date();
    }
  }
});

postSchema.virtual("isEdited").get(function () {
  return Boolean(this.editedAt);
});

postSchema.virtual("isFrozen").get(function () {
  return Boolean(this.frozenAt);
});

postSchema.virtual("isDeleted").get(function () {
  return Boolean(this.deletedAt);
});

postSchema.index({ author: 1, isPinned: -1, createdAt: -1 }, { name: "author_feed" });
postSchema.index(
  { privacy: 1, deletedAt: 1, frozenAt: 1, createdAt: -1 },
  { name: "public_feed" },
);
postSchema.index({ hashtags: 1, createdAt: -1 }, { name: "hashtag_feed" });
postSchema.index({ mentions: 1, createdAt: -1 }, { name: "mentions_feed" });
postSchema.index({ savedBy: 1, createdAt: -1 }, { name: "saved_posts" });
postSchema.index({ sharedPost: 1 }, { name: "shared_post", sparse: true });
postSchema.index({ content: "text" }, { name: "post_search" });

export type PostDocument = InferSchemaType<typeof postSchema>;

export const Post = mongoose.model<IPost>("Post", postSchema);
