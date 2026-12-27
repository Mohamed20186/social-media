import mongoose, { type QueryFilter, type Types } from "mongoose";
import {
  REACTION_META,
  REACTION_TARGET_ENUM,
  REACTION_TYPE_ENUM,
  type ReactionLabel,
} from "../common/enum";
import type {
  IReaction,
  IReactionsSummary,
} from "../common/interface";
import { Post, Reaction } from "../database";
import type { PaginatedResult } from "./post.repository";

export type ReactionMutationAction =
  | "added"
  | "updated"
  | "removed"
  | "unchanged";

export interface PostReactionMutationResult {
  action: ReactionMutationAction;
  reaction: {
    type: REACTION_TYPE_ENUM;
    label: ReactionLabel;
    emoji: string;
  } | null;
  previousType: REACTION_TYPE_ENUM | null;
  reactionsCount: number;
  reactionsSummary: IReactionsSummary;
}

const EMPTY_SUMMARY: IReactionsSummary = {
  like: 0,
  love: 0,
  care: 0,
  haha: 0,
  wow: 0,
  sad: 0,
  angry: 0,
};

const toObjectId = (id: string | Types.ObjectId): mongoose.Types.ObjectId =>
  typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

const normalizeSummary = (
  raw?: Partial<IReactionsSummary> | null,
): IReactionsSummary => ({
  like: Math.max(0, Number(raw?.like ?? 0)),
  love: Math.max(0, Number(raw?.love ?? 0)),
  care: Math.max(0, Number(raw?.care ?? 0)),
  haha: Math.max(0, Number(raw?.haha ?? 0)),
  wow: Math.max(0, Number(raw?.wow ?? 0)),
  sad: Math.max(0, Number(raw?.sad ?? 0)),
  angry: Math.max(0, Number(raw?.angry ?? 0)),
});

const readPostReactionStats = async (
  postId: string,
): Promise<{
  reactionsCount: number;
  reactionsSummary: IReactionsSummary;
}> => {
  const doc = await Post.findById(postId)
    .select("reactionsCount likesCount reactionsSummary")
    .lean();

  const summary = normalizeSummary(doc?.reactionsSummary);
  const sumFromBreakdown =
    summary.like +
    summary.love +
    summary.care +
    summary.haha +
    summary.wow +
    summary.sad +
    summary.angry;

  return {
    reactionsCount: Math.max(
      sumFromBreakdown,
      Number(doc?.reactionsCount ?? doc?.likesCount ?? 0),
    ),
    reactionsSummary: summary,
  };
};

const syncPostReactionCounters = async (
  postId: string,
  userId: string,
): Promise<{
  reactionsCount: number;
  reactionsSummary: IReactionsSummary;
}> => {
  const postObjectId = toObjectId(postId);
  const userObjectId = toObjectId(userId);

  const grouped = await Reaction.aggregate<{
    _id: REACTION_TYPE_ENUM;
    count: number;
  }>([
    {
      $match: {
        targetType: REACTION_TARGET_ENUM.POST,
        targetId: postObjectId,
      },
    },
    {
      $group: {
        _id: "$type",
        count: { $sum: 1 },
      },
    },
  ]);

  const summary: IReactionsSummary = { ...EMPTY_SUMMARY };
  let total = 0;

  for (const row of grouped) {
    const meta = REACTION_META[row._id];

    if (meta) {
      summary[meta.label] = row.count;
      total += row.count;
    }
  }

  const userStillHasReaction = await Reaction.exists({
    targetType: REACTION_TARGET_ENUM.POST,
    targetId: postObjectId,
    user: userObjectId,
  });

  await Post.updateOne(
    { _id: postObjectId },
    {
      $set: {
        reactionsCount: total,
        likesCount: total,
        reactionsSummary: summary,
      },
      ...(userStillHasReaction
        ? { $addToSet: { likes: userObjectId } }
        : { $pull: { likes: userObjectId } }),
    },
  );

  return {
    reactionsCount: total,
    reactionsSummary: summary,
  };
};

const formatReactionMeta = (type: REACTION_TYPE_ENUM) => {
  const meta = REACTION_META[type];

  return {
    type,
    label: meta.label,
    emoji: meta.emoji,
  };
};

const mutatePostReaction = async ({
  postId,
  userId,
  type,
  toggleIfSame,
}: {
  postId: string;
  userId: string;
  type: REACTION_TYPE_ENUM;
  toggleIfSame: boolean;
}): Promise<PostReactionMutationResult> => {
  const postObjectId = toObjectId(postId);
  const userObjectId = toObjectId(userId);

  const existing = await Reaction.findOne({
    targetType: REACTION_TARGET_ENUM.POST,
    targetId: postObjectId,
    user: userObjectId,
  });

  if (!existing) {
    await Reaction.findOneAndUpdate(
      {
        targetType: REACTION_TARGET_ENUM.POST,
        targetId: postObjectId,
        user: userObjectId,
      },
      {
        $set: { type },
      },
      {
        upsert: true,
        returnDocument: "after",
      },
    );

    const stats = await syncPostReactionCounters(postId, userId);

    return {
      action: "added",
      reaction: formatReactionMeta(type),
      previousType: null,
      ...stats,
    };
  }

  const previousType = existing.type;

  if (previousType === type) {
    if (!toggleIfSame) {
      const stats = await readPostReactionStats(postId);

      return {
        action: "unchanged",
        reaction: formatReactionMeta(type),
        previousType,
        ...stats,
      };
    }

    await Reaction.deleteOne({ _id: existing._id });
    const stats = await syncPostReactionCounters(postId, userId);

    return {
      action: "removed",
      reaction: null,
      previousType,
      ...stats,
    };
  }

  existing.type = type;
  await existing.save();

  const stats = await syncPostReactionCounters(postId, userId);

  return {
    action: "updated",
    reaction: formatReactionMeta(type),
    previousType,
    ...stats,
  };
};

const removePostReaction = async ({
  postId,
  userId,
}: {
  postId: string;
  userId: string;
}): Promise<PostReactionMutationResult> => {
  const postObjectId = toObjectId(postId);
  const userObjectId = toObjectId(userId);

  const deleted = await Reaction.findOneAndDelete({
    targetType: REACTION_TARGET_ENUM.POST,
    targetId: postObjectId,
    user: userObjectId,
  });

  const stats = await syncPostReactionCounters(postId, userId);

  return {
    action: deleted ? "removed" : "unchanged",
    reaction: null,
    previousType: deleted ? deleted.type : null,
    ...stats,
  };
};

const getViewerPostReactionsMap = async (
  postIds: (string | Types.ObjectId)[],
  viewerId: string,
): Promise<Map<string, REACTION_TYPE_ENUM>> => {
  const map = new Map<string, REACTION_TYPE_ENUM>();

  if (postIds.length === 0) {
    return map;
  }

  const docs = await Reaction.find({
    targetType: REACTION_TARGET_ENUM.POST,
    targetId: { $in: postIds.map(toObjectId) },
    user: toObjectId(viewerId),
  })
    .select("targetId type")
    .lean();

  for (const doc of docs) {
    map.set(String(doc.targetId), doc.type);
  }

  return map;
};

const listPostReactions = async ({
  postId,
  type,
  page,
  limit,
}: {
  postId: string;
  type?: REACTION_TYPE_ENUM | undefined;
  page: number;
  limit: number;
}): Promise<
  PaginatedResult<Record<string, unknown>> & {
    reactionsCount: number;
    reactionsSummary: IReactionsSummary;
  }
> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;

  const filter: QueryFilter<IReaction> = {
    targetType: REACTION_TARGET_ENUM.POST,
    targetId: toObjectId(postId),
    ...(type !== undefined ? { type } : {}),
  };

  const [docs, total, stats] = await Promise.all([
    Reaction.find(filter)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate({
        path: "user",
        select: "firstName lastName username image bio isBlueVerified",
      })
      .lean(),
    Reaction.countDocuments(filter),
    readPostReactionStats(postId),
  ]);

  const items = docs.map((doc) => {
    const meta = REACTION_META[doc.type];

    return {
      _id: doc._id,
      user: doc.user,
      type: doc.type,
      label: meta.label,
      emoji: meta.emoji,
      reactedAt: doc.updatedAt,
    };
  });

  const totalPages = Math.max(1, Math.ceil(total / safeLimit));

  return {
    items,
    reactionsCount: stats.reactionsCount,
    reactionsSummary: stats.reactionsSummary,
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

const listUserReactions = async ({
  userId,
  type,
  page,
  limit,
}: {
  userId: string;
  type?: REACTION_TYPE_ENUM | undefined;
  page: number;
  limit: number;
}): Promise<PaginatedResult<Record<string, unknown>>> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;

  const filter: QueryFilter<IReaction> = {
    user: toObjectId(userId),
    targetType: REACTION_TARGET_ENUM.POST,
    ...(type !== undefined ? { type } : {}),
  };

  const [docs, total] = await Promise.all([
    Reaction.find(filter)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate({
        path: "targetId",
        select:
          "author content attachments privacy likesCount reactionsCount reactionsSummary commentsCount sharesCount createdAt deletedAt frozenAt",
        populate: {
          path: "author",
          select: "firstName lastName username image isBlueVerified",
        },
      })
      .lean(),
    Reaction.countDocuments(filter),
  ]);

  const items = docs
    .filter((doc) => {
      const target = doc.targetId as unknown as {
        deletedAt?: unknown;
        frozenAt?: unknown;
      } | null;

      return Boolean(target && !target.deletedAt && !target.frozenAt);
    })
    .map((doc) => {
      const meta = REACTION_META[doc.type];

      return {
        _id: doc._id,
        type: doc.type,
        label: meta.label,
        emoji: meta.emoji,
        reactedAt: doc.updatedAt,
        post: doc.targetId,
      };
    });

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

const deleteTargetReactions = async ({
  targetType = REACTION_TARGET_ENUM.POST,
  targetId,
}: {
  targetType?: REACTION_TARGET_ENUM;
  targetId: string | Types.ObjectId;
}): Promise<void> => {
  await Reaction.deleteMany({
    targetType,
    targetId: toObjectId(targetId),
  });
};

export const reactionRepository = {
  mutatePostReaction,
  removePostReaction,
  getViewerPostReactionsMap,
  listPostReactions,
  listUserReactions,
  deleteTargetReactions,
  readPostReactionStats,
};
