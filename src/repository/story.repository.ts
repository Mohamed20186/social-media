import mongoose, { mongo, type QueryFilter, type Types } from "mongoose";
import { ACCOUNT_STATUS_ENUM } from "../common/enum";
import type { IStory, IStoryDocument } from "../common/interface";
import { Story, StoryView, User } from "../database";
import createRepository from "./base.repository";
import {
  MENTION_POPULATE_SELECT,
  postRepository,
  type PaginatedResult,
  type ViewerRelationshipContext,
} from "./post.repository";

const storyRepositoryBase = createRepository<IStory>(Story);

export const STORY_PUBLIC_USER_SELECT = MENTION_POPULATE_SELECT;

const STORY_POPULATE_OPTIONS: mongoose.PopulateOptions[] = [
  { path: "author", select: STORY_PUBLIC_USER_SELECT },
  { path: "mentions", select: STORY_PUBLIC_USER_SELECT },
];

export interface StoryTrayVisibilityContext extends ViewerRelationshipContext {
  activeFriendIds: Types.ObjectId[];
}

const toObjectId = (id: string | Types.ObjectId): mongoose.Types.ObjectId =>
  typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

const isDuplicateKeyError = (error: unknown): error is mongo.MongoServerError =>
  error instanceof mongo.MongoServerError && error.code === 11000;

const createStory = async (data: Partial<IStory>): Promise<IStoryDocument> => {
  const created = await storyRepositoryBase.create(data);
  const populated = await findActiveStoryById(created.id);

  return populated ?? created;
};

const findActiveStoryById = async (
  storyId: string,
  now: Date = new Date(),
): Promise<IStoryDocument | null> => {
  return await Story.findOne({
    _id: toObjectId(storyId),
    deletedAt: null,
    expiresAt: { $gt: now },
  }).populate(STORY_POPULATE_OPTIONS);
};

const findRawStoryById = async (
  storyId: string,
): Promise<IStoryDocument | null> => {
  return await storyRepositoryBase.findById({ id: storyId });
};

const findActiveStories = async (
  filter: QueryFilter<IStory>,
  now: Date = new Date(),
): Promise<IStoryDocument[]> => {
  return await Story.find({
    ...filter,
    deletedAt: null,
    expiresAt: { $gt: now },
  })
    .sort({ createdAt: 1, _id: 1 })
    .populate(STORY_POPULATE_OPTIONS);
};

const softDeleteStoryOnce = async ({
  storyId,
  deletedById,
}: {
  storyId: string;
  deletedById: string;
}): Promise<IStoryDocument | null> => {
  return await Story.findOneAndUpdate(
    {
      _id: toObjectId(storyId),
      deletedAt: null,
    },
    {
      $set: {
        deletedAt: new Date(),
        deletedBy: toObjectId(deletedById),
      },
    },
    { returnDocument: "after" },
  );
};

const getSeenStoryIds = async (
  storyIds: (string | Types.ObjectId)[],
  viewerId: string,
): Promise<Set<string>> => {
  if (storyIds.length === 0) {
    return new Set<string>();
  }

  const seenDocs = await StoryView.find({
    viewer: toObjectId(viewerId),
    story: { $in: storyIds.map(toObjectId) },
  })
    .select("story")
    .lean();

  return new Set(seenDocs.map((doc) => String(doc.story)));
};

const hasViewerSeenStory = async (
  storyId: string,
  viewerId: string,
): Promise<boolean> => {
  const found = await StoryView.exists({
    story: toObjectId(storyId),
    viewer: toObjectId(viewerId),
  });

  return Boolean(found);
};

const recordStoryViewOnce = async ({
  storyId,
  viewerId,
}: {
  storyId: string;
  viewerId: string;
}): Promise<{ newlyRecorded: boolean; viewsCount: number }> => {
  const storyObjectId = toObjectId(storyId);
  const viewerObjectId = toObjectId(viewerId);
  let newlyRecorded = false;

  try {
    const result = await StoryView.updateOne(
      {
        story: storyObjectId,
        viewer: viewerObjectId,
      },
      {
        $setOnInsert: {
          story: storyObjectId,
          viewer: viewerObjectId,
          viewedAt: new Date(),
        },
      },
      { upsert: true },
    );

    newlyRecorded = result.upsertedCount === 1;
  } catch (error) {
    if (!isDuplicateKeyError(error)) {
      throw error;
    }

    newlyRecorded = false;
  }

  if (newlyRecorded) {
    const updated = await Story.findByIdAndUpdate(
      storyObjectId,
      { $inc: { viewsCount: 1 } },
      { returnDocument: "after", select: "viewsCount" },
    ).lean();

    return {
      newlyRecorded: true,
      viewsCount: updated?.viewsCount ?? 1,
    };
  }

  const current = await Story.findById(storyObjectId)
    .select("viewsCount")
    .lean();

  return {
    newlyRecorded: false,
    viewsCount: current?.viewsCount ?? 0,
  };
};

const listStoryViewers = async ({
  storyId,
  page,
  limit,
}: {
  storyId: string;
  page: number;
  limit: number;
}): Promise<PaginatedResult<Record<string, unknown>>> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;
  const storyObjectId = toObjectId(storyId);

  const [docs, total] = await Promise.all([
    StoryView.find({ story: storyObjectId })
      .sort({ viewedAt: -1, _id: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate({ path: "viewer", select: STORY_PUBLIC_USER_SELECT })
      .lean(),
    StoryView.countDocuments({ story: storyObjectId }),
  ]);

  const items = docs.map((doc) => ({
    viewer: doc.viewer,
    viewedAt: doc.viewedAt,
  }));

  const totalPages = Math.max(1, Math.ceil(total / safeLimit));

  return {
    items,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages,
      hasNextPage: safePage < totalPages,
      hasPrevPage: safePage > 1,
    },
  };
};

const findAuthorPrivacyState = async (
  userId: string,
): Promise<{ status: ACCOUNT_STATUS_ENUM; isPrivate: boolean } | null> => {
  const user = await User.findById(userId)
    .select("status isPrivate")
    .lean();

  if (!user) {
    return null;
  }

  return {
    status: user.status,
    isPrivate: Boolean(user.isPrivate),
  };
};

const getStoryVisibilityContext = async (
  viewerId: string,
): Promise<StoryTrayVisibilityContext> => {
  const baseContext =
    await postRepository.getViewerRelationshipContext(viewerId);

  if (baseContext.friendIds.length === 0) {
    return {
      ...baseContext,
      activeFriendIds: [],
    };
  }

  const activeFriends = await User.find({
    _id: { $in: baseContext.friendIds },
    status: ACCOUNT_STATUS_ENUM.ACTIVE,
  })
    .select("_id")
    .lean();

  return {
    ...baseContext,
    activeFriendIds: activeFriends.map((item) => item._id),
  };
};

export const storyRepository = {
  ...storyRepositoryBase,
  createStory,
  findActiveStoryById,
  findRawStoryById,
  findActiveStories,
  softDeleteStoryOnce,
  getSeenStoryIds,
  hasViewerSeenStory,
  recordStoryViewOnce,
  listStoryViewers,
  findAuthorPrivacyState,
  getStoryVisibilityContext,
  getPairRelationship: postRepository.getPairRelationship,
  filterValidMentionIds: postRepository.filterValidMentionIds,
};
