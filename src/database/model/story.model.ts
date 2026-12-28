import mongoose from "mongoose";
import type { InferSchemaType } from "mongoose";
import { POST_PRIVACY_ENUM } from "../../common/enum";
import type { IStory, IStoryMedia } from "../../common/interface/story.interface";

export const MAX_STORY_CONTENT_LENGTH = 500;
export const MAX_STORY_MENTIONS = 20;
export const STORY_TTL_MS = 24 * 60 * 60 * 1000;
export const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const enumValues = (source: object): number[] =>
  Object.values(source).filter((value): value is number => typeof value === "number");

const storyMediaSchema = new mongoose.Schema<IStoryMedia>(
  {
    key: {
      type: String,
      required: [true, "Media key is required"],
      trim: true,
    },
    url: {
      type: String,
      trim: true,
    },
    mimeType: {
      type: String,
      required: [true, "Media MIME type is required"],
      trim: true,
    },
    size: {
      type: Number,
      min: 0,
    },
  },
  { _id: false },
);

const storySchema: mongoose.Schema<IStory> = new mongoose.Schema<IStory>(
  {
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Story author is required"],
      index: true,
    },

    type: {
      type: String,
      required: true,
      enum: ["text", "image"],
    },

    content: {
      type: String,
      trim: true,
      maxlength: [
        MAX_STORY_CONTENT_LENGTH,
        `Story text cannot exceed ${MAX_STORY_CONTENT_LENGTH} characters`,
      ],
    },

    media: {
      type: storyMediaSchema,
    },

    backgroundColor: {
      type: String,
      trim: true,
      lowercase: true,
      match: [HEX_COLOR_PATTERN, "Background color must be a valid hex color"],
    },

    privacy: {
      type: Number,
      enum: enumValues(POST_PRIVACY_ENUM),
      default: POST_PRIVACY_ENUM.PUBLIC,
    },

    mentions: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
      validate: {
        validator: (values: unknown[]) => values.length <= MAX_STORY_MENTIONS,
        message: `A story can mention at most ${MAX_STORY_MENTIONS} users`,
      },
    },

    viewsCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    reactionsCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    repliesCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    expiresAt: {
      type: Date,
      required: [true, "Story expiration timestamp is required"],
      index: true,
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

storySchema.pre("validate", function () {
  if (this.isNew) {
    const createdAt = this.createdAt ?? new Date();
    this.createdAt = createdAt;
    this.expiresAt = new Date(createdAt.getTime() + STORY_TTL_MS);
  }

  const hasContent =
    typeof this.content === "string" && this.content.trim().length > 0;
  const hasMedia = Boolean(this.media?.key);

  if (!hasContent && !hasMedia) {
    this.invalidate("content", "A story must contain text, an image, or both");
    return;
  }

  if (this.type === "image" && !hasMedia) {
    this.invalidate("media", "An image story requires uploaded media");
    return;
  }

  if (this.type === "text" && hasMedia) {
    this.invalidate("type", "A story with media must use type 'image'");
  }
});

storySchema.virtual("isExpired").get(function () {
  return this.expiresAt.getTime() <= Date.now();
});

storySchema.virtual("isDeleted").get(function () {
  return Boolean(this.deletedAt);
});

storySchema.index(
  { author: 1, deletedAt: 1, expiresAt: 1, createdAt: 1 },
  { name: "author_active_stories" },
);
storySchema.index(
  { privacy: 1, deletedAt: 1, expiresAt: 1, createdAt: 1 },
  { name: "tray_active_stories" },
);

export type StoryDocument = InferSchemaType<typeof storySchema>;

export const Story = mongoose.model<IStory>("Story", storySchema);
