import mongoose from "mongoose";
import type { InferSchemaType } from "mongoose";
import type { IStoryView } from "../../common/interface/story.interface";

const storyViewSchema: mongoose.Schema<IStoryView> =
  new mongoose.Schema<IStoryView>(
    {
      story: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Story",
        required: [true, "Story reference is required"],
      },

      viewer: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: [true, "Story viewer is required"],
      },

      viewedAt: {
        type: Date,
        required: true,
        default: Date.now,
      },
    },
    {
      timestamps: false,
      strict: true,
      strictQuery: true,
      toJSON: { virtuals: true, versionKey: false },
      toObject: { virtuals: true },
    },
  );

storyViewSchema.index(
  { story: 1, viewer: 1 },
  { unique: true, name: "unique_story_viewer" },
);
storyViewSchema.index(
  { story: 1, viewedAt: -1 },
  { name: "story_viewers_feed" },
);
storyViewSchema.index(
  { viewer: 1, story: 1 },
  { name: "viewer_seen_stories" },
);

export type StoryViewDocument = InferSchemaType<typeof storyViewSchema>;

export const StoryView = mongoose.model<IStoryView>(
  "StoryView",
  storyViewSchema,
);
