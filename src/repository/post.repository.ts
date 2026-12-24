import mongoose, { type QueryFilter, type SortOrder, type Types } from "mongoose";
import {
  ACCOUNT_STATUS_ENUM,
  FRIENDSHIP_STATUS_ENUM,
} from "../common/enum";
import type {
  IFriendship,
  IPost,
  IPostDocument,
  IUserDocument,
} from "../common/interface";
import {
  Friendship,
  Post,
  User,
  buildFriendshipPairKey,
} from "../database";
import createRepository from "./base.repository";

const postRepositoryBase = createRepository<IPost>(Post);

export const AUTHOR_POPULATE_SELECT =
  "firstName lastName username image isBlueVerified isPrivate status";
export const MENTION_POPULATE_SELECT =
  "firstName lastName username image isBlueVerified";

export interface PaginatePostsParams {
  filter: QueryFilter<IPost>;
  page: number;
  limit: number;
  sort?: Record<string, SortOrder>;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
}

export interface ViewerInteractionSets {
  likedIds: Set<string>;
  savedIds: Set<string>;
}

export interface ViewerRelationshipContext {
  friendIds: Types.ObjectId[];
  blockedIds: Types.ObjectId[];
  restrictedPublicAuthorIds: Types.ObjectId[];
}

const toObjectId = (id: string | Types.ObjectId): mongoose.Types.ObjectId =>
  typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

const POST_POPULATE_OPTIONS: mongoose.PopulateOptions[] = [
  { path: "author", select: AUTHOR_POPULATE_SELECT },
  { path: "mentions", select: MENTION_POPULATE_SELECT },
  {
    path: "sharedPost",
    select: "-likes -savedBy",
    populate: { path: "author", select: AUTHOR_POPULATE_SELECT },
  },
];

const createPost = async (data: Partial<IPost>): Promise<IPostDocument> => {
  const created = await postRepositoryBase.create(data);
  const populated = await findPostById(created.id);

  return populated ?? created;
};

const findPostById = async (postId: string): Promise<IPostDocument | null> => {
  return await Post.findById(postId).populate(POST_POPULATE_OPTIONS);
};

const findRawPostById = async (
  postId: string,
): Promise<IPostDocument | null> => {
  return await postRepositoryBase.findById({ id: postId });
};

const savePost = async (post: IPostDocument): Promise<IPostDocument> => {
  await post.save();
  const populated = await findPostById(post.id);

  return populated ?? post;
};

const hardDeletePostById = async (
  postId: string,
): Promise<IPostDocument | null> => {
  return await Post.findByIdAndDelete(postId);
};

const paginatePosts = async ({
  filter,
  page,
  limit,
  sort = { createdAt: -1 },
}: PaginatePostsParams): Promise<PaginatedResult<IPostDocument>> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;

  const [items, total] = await Promise.all([
    Post.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(safeLimit)
      .populate(POST_POPULATE_OPTIONS),
    Post.countDocuments(filter),
  ]);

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

const getViewerInteractions = async (
  postIds: (string | Types.ObjectId)[],
  viewerId: string,
): Promise<ViewerInteractionSets> => {
  if (postIds.length === 0) {
    return { likedIds: new Set<string>(), savedIds: new Set<string>() };
  }

  const objectIds = postIds.map(toObjectId);
  const viewerObjectId = toObjectId(viewerId);

  const [likedDocs, savedDocs] = await Promise.all([
    Post.find({ _id: { $in: objectIds }, likes: viewerObjectId })
      .select("_id")
      .lean(),
    Post.find({ _id: { $in: objectIds }, savedBy: viewerObjectId })
      .select("_id")
      .lean(),
  ]);

  return {
    likedIds: new Set(likedDocs.map((doc) => String(doc._id))),
    savedIds: new Set(savedDocs.map((doc) => String(doc._id))),
  };
};

const hasUserLiked = async (
  postId: string,
  userId: string,
): Promise<boolean> => {
  const found = await Post.exists({
    _id: toObjectId(postId),
    likes: toObjectId(userId),
  });

  return Boolean(found);
};

const addLike = async (
  postId: string,
  userId: string,
): Promise<{ changed: boolean; likesCount: number }> => {
  const userObjectId = toObjectId(userId);

  const updated = await Post.findOneAndUpdate(
    {
      _id: toObjectId(postId),
      deletedAt: null,
      frozenAt: null,
      likes: { $ne: userObjectId },
    },
    {
      $addToSet: { likes: userObjectId },
      $inc: { likesCount: 1 },
    },
    { returnDocument: "after" },
  );

  if (updated) {
    return { changed: true, likesCount: updated.likesCount };
  }

  const existing = await Post.findById(postId).select("likesCount").lean();

  return { changed: false, likesCount: existing?.likesCount ?? 0 };
};

const removeLike = async (
  postId: string,
  userId: string,
): Promise<{ changed: boolean; likesCount: number }> => {
  const userObjectId = toObjectId(userId);

  const updated = await Post.findOneAndUpdate(
    {
      _id: toObjectId(postId),
      deletedAt: null,
      frozenAt: null,
      likes: userObjectId,
    },
    {
      $pull: { likes: userObjectId },
      $inc: { likesCount: -1 },
    },
    { returnDocument: "after" },
  );

  if (updated) {
    return { changed: true, likesCount: updated.likesCount };
  }

  const existing = await Post.findById(postId).select("likesCount").lean();

  return { changed: false, likesCount: existing?.likesCount ?? 0 };
};

const listPostLikers = async ({
  postId,
  page,
  limit,
}: {
  postId: string;
  page: number;
  limit: number;
}): Promise<PaginatedResult<unknown>> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;

  const post = await Post.findById(postId)
    .select({ likesCount: 1, likes: { $slice: [skip, safeLimit] } })
    .populate({
      path: "likes",
      select: "firstName lastName username image bio isBlueVerified",
    })
    .lean();

  const total = post?.likesCount ?? 0;
  const items = Array.isArray(post?.likes) ? post.likes : [];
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

const hasUserSaved = async (
  postId: string,
  userId: string,
): Promise<boolean> => {
  const found = await Post.exists({
    _id: toObjectId(postId),
    savedBy: toObjectId(userId),
  });

  return Boolean(found);
};

const addBookmark = async (
  postId: string,
  userId: string,
): Promise<boolean> => {
  const userObjectId = toObjectId(userId);

  const updated = await Post.findOneAndUpdate(
    {
      _id: toObjectId(postId),
      deletedAt: null,
      frozenAt: null,
      savedBy: { $ne: userObjectId },
    },
    { $addToSet: { savedBy: userObjectId } },
    { returnDocument: "after" },
  );

  return Boolean(updated);
};

const removeBookmark = async (
  postId: string,
  userId: string,
): Promise<boolean> => {
  const userObjectId = toObjectId(userId);

  const updated = await Post.findOneAndUpdate(
    {
      _id: toObjectId(postId),
      savedBy: userObjectId,
    },
    { $pull: { savedBy: userObjectId } },
    { returnDocument: "after" },
  );

  return Boolean(updated);
};

const adjustSharesCount = async (
  postId: string | Types.ObjectId,
  delta: 1 | -1,
): Promise<void> => {
  const filter: QueryFilter<IPost> =
    delta === -1
      ? { _id: toObjectId(postId), sharesCount: { $gt: 0 } }
      : { _id: toObjectId(postId) };

  await Post.updateOne(filter, { $inc: { sharesCount: delta } });
};

const adjustUserPostsCount = async (
  userId: string | Types.ObjectId,
  delta: 1 | -1,
): Promise<void> => {
  if (delta === -1) {
    await User.updateOne(
      { _id: toObjectId(userId), postsCount: { $gt: 0 } },
      { $inc: { postsCount: -1 } },
    );
    return;
  }

  await User.updateOne(
    { _id: toObjectId(userId) },
    { $inc: { postsCount: 1 } },
  );
};

const findUserById = async (userId: string): Promise<IUserDocument | null> => {
  return await User.findById(userId);
};

const filterValidMentionIds = async (
  candidateIds: string[],
  excludeBlockedForViewerId?: string,
): Promise<mongoose.Types.ObjectId[]> => {
  if (candidateIds.length === 0) {
    return [];
  }

  const uniqueObjectIds = Array.from(new Set(candidateIds)).map(toObjectId);

  let blockedSet = new Set<string>();

  if (excludeBlockedForViewerId) {
    const viewerObjectId = toObjectId(excludeBlockedForViewerId);
    const blocks = await Friendship.find({
      status: FRIENDSHIP_STATUS_ENUM.BLOCKED,
      $or: [
        { requester: viewerObjectId, recipient: { $in: uniqueObjectIds } },
        { recipient: viewerObjectId, requester: { $in: uniqueObjectIds } },
      ],
    })
      .select("requester recipient")
      .lean();

    blockedSet = new Set(
      blocks.map((rel) =>
        String(rel.requester) === excludeBlockedForViewerId
          ? String(rel.recipient)
          : String(rel.requester),
      ),
    );
  }

  const activeUsers = await User.find({
    _id: { $in: uniqueObjectIds },
    status: ACCOUNT_STATUS_ENUM.ACTIVE,
  })
    .select("_id")
    .lean();

  return activeUsers
    .map((user) => user._id)
    .filter((id) => !blockedSet.has(String(id)));
};

const getPairRelationship = async (
  firstUserId: string,
  secondUserId: string,
): Promise<IFriendship | null> => {
  if (firstUserId === secondUserId) {
    return null;
  }

  return await Friendship.findOne({
    pairKey: buildFriendshipPairKey(firstUserId, secondUserId),
  }).lean();
};

const getViewerRelationshipContext = async (
  viewerId: string,
): Promise<ViewerRelationshipContext> => {
  const viewerObjectId = toObjectId(viewerId);

  const [relations, restrictedAuthors] = await Promise.all([
    Friendship.find({
      status: {
        $in: [
          FRIENDSHIP_STATUS_ENUM.ACCEPTED,
          FRIENDSHIP_STATUS_ENUM.BLOCKED,
        ],
      },
      $or: [{ requester: viewerObjectId }, { recipient: viewerObjectId }],
    })
      .select("requester recipient status")
      .lean(),
    User.find({
      $or: [
        { isPrivate: true },
        { status: { $ne: ACCOUNT_STATUS_ENUM.ACTIVE } },
      ],
    })
      .select("_id")
      .lean(),
  ]);

  const friendIds: mongoose.Types.ObjectId[] = [];
  const blockedIds: mongoose.Types.ObjectId[] = [];

  for (const rel of relations) {
    const peerId =
      String(rel.requester) === viewerId ? rel.recipient : rel.requester;

    if (rel.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED) {
      friendIds.push(peerId);
    } else if (rel.status === FRIENDSHIP_STATUS_ENUM.BLOCKED) {
      blockedIds.push(peerId);
    }
  }

  return {
    friendIds,
    blockedIds,
    restrictedPublicAuthorIds: restrictedAuthors.map((user) => user._id),
  };
};

export const postRepository = {
  ...postRepositoryBase,
  createPost,
  findPostById,
  findRawPostById,
  savePost,
  hardDeletePostById,
  paginatePosts,
  getViewerInteractions,
  hasUserLiked,
  addLike,
  removeLike,
  listPostLikers,
  hasUserSaved,
  addBookmark,
  removeBookmark,
  adjustSharesCount,
  adjustUserPostsCount,
  findUserById,
  filterValidMentionIds,
  getPairRelationship,
  getViewerRelationshipContext,
};
