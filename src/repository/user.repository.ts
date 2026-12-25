import mongoose, { type QueryFilter, type Types, type UpdateQuery } from "mongoose";
import {
  ACCOUNT_STATUS_ENUM,
  FRIENDSHIP_STATUS_ENUM,
  type ROLE_ENUM,
} from "../common/enum";
import type {
  IFriendship,
  IFriendshipDocument,
  IUser,
  IUserDocument,
} from "../common/interface";
import {
  Friendship,
  User,
  buildFriendshipPairKey,
} from "../database";
import createRepository from "./base.repository";
import type { PaginatedResult } from "./post.repository";

const userRepositoryBase = createRepository<IUser>(User);

export const USER_CARD_SELECT =
  "firstName lastName username bio image coverImage isPrivate isBlueVerified followersCount followingCount postsCount";

export interface UserIdParams {
  userId: string;
  withPassword?: boolean;
}

export interface UpdateImageParams {
  userId: string;
  image: string;
}

export interface UpdateCoverImageParams {
  userId: string;
  coverImage: string;
}

const toObjectId = (id: string | Types.ObjectId): mongoose.Types.ObjectId =>
  typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

const escapeRegex = (input: string): string =>
  input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const findUserById = async ({
  userId,
  withPassword = false,
}: UserIdParams): Promise<IUserDocument | null> => {
  return await userRepositoryBase.findById({
    id: userId,
    ...(withPassword ? { options: { select: "+password" } } : {}),
  });
};

const findUserByUsername = async (
  username: string,
): Promise<IUserDocument | null> => {
  return await userRepositoryBase.findOne({
    filter: { username: username.trim().toLowerCase() },
  });
};

const updateUserFields = async ({
  userId,
  setFields = {},
  unsetFields = [],
}: {
  userId: string;
  setFields?: Record<string, unknown>;
  unsetFields?: string[];
}): Promise<IUserDocument | null> => {
  const hasSet = Object.keys(setFields).length > 0;
  const hasUnset = unsetFields.length > 0;

  if (!hasSet && !hasUnset) {
    return await findUserById({ userId });
  }

  const unsetMap: Record<string, ""> = {};

  for (const field of unsetFields) {
    unsetMap[field] = "";
  }

  const update: UpdateQuery<IUser> = {
    ...(hasSet ? { $set: setFields } : {}),
    ...(hasUnset ? { $unset: unsetMap } : {}),
  };

  return await userRepositoryBase.updateById({
    id: userId,
    data: update,
  });
};

const updateImage = async ({
  userId,
  image,
}: UpdateImageParams): Promise<IUserDocument | null> => {
  return await userRepositoryBase.updateById({
    id: userId,
    data: { $set: { image } },
  });
};

const clearImage = async ({
  userId,
}: UserIdParams): Promise<IUserDocument | null> => {
  return await userRepositoryBase.updateById({
    id: userId,
    data: { $unset: { image: "" } },
  });
};

const updateCoverImage = async ({
  userId,
  coverImage,
}: UpdateCoverImageParams): Promise<IUserDocument | null> => {
  return await userRepositoryBase.updateById({
    id: userId,
    data: { $set: { coverImage } },
  });
};

const clearCoverImage = async ({
  userId,
}: UserIdParams): Promise<IUserDocument | null> => {
  return await userRepositoryBase.updateById({
    id: userId,
    data: { $unset: { coverImage: "" } },
  });
};

const updateAccountStatus = async ({
  userId,
  status,
  bumpTokenVersion = true,
  markDeleted = false,
}: {
  userId: string;
  status: ACCOUNT_STATUS_ENUM;
  bumpTokenVersion?: boolean;
  markDeleted?: boolean;
}): Promise<IUserDocument | null> => {
  const update: UpdateQuery<IUser> = {
    $set: {
      status,
      ...(markDeleted ? { deletedAt: new Date() } : {}),
    },
    ...(!markDeleted && status === ACCOUNT_STATUS_ENUM.ACTIVE
      ? { $unset: { deletedAt: "" } }
      : {}),
    ...(bumpTokenVersion ? { $inc: { tokenVersion: 1 } } : {}),
  };

  return await userRepositoryBase.updateById({
    id: userId,
    data: update,
  });
};

const updateUserRole = async ({
  userId,
  role,
}: {
  userId: string;
  role: ROLE_ENUM;
}): Promise<IUserDocument | null> => {
  return await userRepositoryBase.updateById({
    id: userId,
    data: {
      $set: { role },
      $inc: { tokenVersion: 1 },
    },
  });
};

const updateBlueVerification = async ({
  userId,
  isBlueVerified,
}: {
  userId: string;
  isBlueVerified: boolean;
}): Promise<IUserDocument | null> => {
  return await userRepositoryBase.updateById({
    id: userId,
    data: { $set: { isBlueVerified } },
  });
};

const getViewerBlocksAndConnections = async (
  viewerId: string,
): Promise<{
  blockedIds: mongoose.Types.ObjectId[];
  allRelatedIds: mongoose.Types.ObjectId[];
}> => {
  const viewerObjectId = toObjectId(viewerId);

  const relations = await Friendship.find({
    $or: [{ requester: viewerObjectId }, { recipient: viewerObjectId }],
  })
    .select("requester recipient status")
    .lean();

  const blockedIds: mongoose.Types.ObjectId[] = [];
  const allRelatedIds: mongoose.Types.ObjectId[] = [];

  for (const rel of relations) {
    const peerId =
      String(rel.requester) === viewerId ? rel.recipient : rel.requester;

    if (rel.status === FRIENDSHIP_STATUS_ENUM.BLOCKED) {
      blockedIds.push(peerId);
      allRelatedIds.push(peerId);
    } else if (
      rel.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED ||
      rel.status === FRIENDSHIP_STATUS_ENUM.PENDING
    ) {
      allRelatedIds.push(peerId);
    }
  }

  return { blockedIds, allRelatedIds };
};

const searchUsers = async ({
  query,
  excludedIds,
  page,
  limit,
}: {
  query: string;
  excludedIds: Types.ObjectId[];
  page: number;
  limit: number;
}): Promise<PaginatedResult<IUserDocument>> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;
  const pattern = new RegExp(escapeRegex(query.trim()), "i");

  const filter: QueryFilter<IUser> = {
    status: ACCOUNT_STATUS_ENUM.ACTIVE,
    ...(excludedIds.length > 0 ? { _id: { $nin: excludedIds } } : {}),
    $or: [
      { username: pattern },
      { firstName: pattern },
      { lastName: pattern },
      { bio: pattern },
    ],
  };

  const [items, total] = await Promise.all([
    User.find(filter)
      .select(USER_CARD_SELECT)
      .sort({ isBlueVerified: -1, followersCount: -1, createdAt: -1 })
      .skip(skip)
      .limit(safeLimit),
    User.countDocuments(filter),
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

const getSuggestedUsers = async ({
  excludedIds,
  interests,
  limit,
}: {
  excludedIds: Types.ObjectId[];
  interests: string[];
  limit: number;
}): Promise<IUserDocument[]> => {
  const safeLimit = Math.max(1, Math.min(30, Math.floor(limit)));
  const baseFilter: QueryFilter<IUser> = {
    status: ACCOUNT_STATUS_ENUM.ACTIVE,
    ...(excludedIds.length > 0 ? { _id: { $nin: excludedIds } } : {}),
  };

  if (interests.length > 0) {
    const interestMatches = await User.find({
      ...baseFilter,
      interests: { $in: interests },
    })
      .select(USER_CARD_SELECT)
      .sort({ isBlueVerified: -1, followersCount: -1, createdAt: -1 })
      .limit(safeLimit);

    if (interestMatches.length >= safeLimit) {
      return interestMatches;
    }

    const pickedIds = interestMatches.map((item) => item._id);
    const remaining = await User.find({
      status: ACCOUNT_STATUS_ENUM.ACTIVE,
      _id: { $nin: [...excludedIds, ...pickedIds] },
    })
      .select(USER_CARD_SELECT)
      .sort({ isBlueVerified: -1, followersCount: -1, createdAt: -1 })
      .limit(safeLimit - interestMatches.length);

    return [...interestMatches, ...remaining];
  }

  return await User.find(baseFilter)
    .select(USER_CARD_SELECT)
    .sort({ isBlueVerified: -1, followersCount: -1, createdAt: -1 })
    .limit(safeLimit);
};

const findPairFriendship = async (
  firstUserId: string,
  secondUserId: string,
): Promise<IFriendshipDocument | null> => {
  if (firstUserId === secondUserId) {
    return null;
  }

  return await Friendship.findOne({
    pairKey: buildFriendshipPairKey(firstUserId, secondUserId),
  });
};

const findPairFriendshipsMap = async (
  viewerId: string,
  targetIds: (string | Types.ObjectId)[],
): Promise<Map<string, IFriendship>> => {
  const map = new Map<string, IFriendship>();

  const filteredTargets = targetIds
    .map(String)
    .filter((targetId) => targetId !== viewerId);

  if (filteredTargets.length === 0) {
    return map;
  }

  const pairKeys = Array.from(
    new Set(
      filteredTargets.map((targetId) =>
        buildFriendshipPairKey(viewerId, targetId),
      ),
    ),
  );

  const docs = await Friendship.find({ pairKey: { $in: pairKeys } }).lean();

  for (const doc of docs) {
    const peerId =
      String(doc.requester) === viewerId
        ? String(doc.recipient)
        : String(doc.requester);
    map.set(peerId, doc);
  }

  return map;
};

const createFriendship = async ({
  requesterId,
  recipientId,
  status,
  actionById,
}: {
  requesterId: string;
  recipientId: string;
  status: FRIENDSHIP_STATUS_ENUM;
  actionById?: string;
}): Promise<IFriendshipDocument> => {
  const now = new Date();

  return await Friendship.create({
    requester: toObjectId(requesterId),
    recipient: toObjectId(recipientId),
    pairKey: buildFriendshipPairKey(requesterId, recipientId),
    status,
    actionBy: toObjectId(actionById ?? requesterId),
    ...(status === FRIENDSHIP_STATUS_ENUM.ACCEPTED
      ? { acceptedAt: now, respondedAt: now }
      : {}),
    ...(status === FRIENDSHIP_STATUS_ENUM.BLOCKED ? { blockedAt: now } : {}),
  });
};

const deleteFriendshipById = async (
  friendshipId: string | Types.ObjectId,
): Promise<void> => {
  await Friendship.findByIdAndDelete(friendshipId);
};

const adjustMutualConnectionCounts = async (
  firstUserId: string | Types.ObjectId,
  secondUserId: string | Types.ObjectId,
  delta: 1 | -1,
): Promise<void> => {
  const ids = [toObjectId(firstUserId), toObjectId(secondUserId)];

  if (delta === 1) {
    await User.updateMany(
      { _id: { $in: ids } },
      { $inc: { followersCount: 1, followingCount: 1 } },
    );
    return;
  }

  await Promise.all([
    User.updateMany(
      { _id: { $in: ids }, followersCount: { $gt: 0 } },
      { $inc: { followersCount: -1 } },
    ),
    User.updateMany(
      { _id: { $in: ids }, followingCount: { $gt: 0 } },
      { $inc: { followingCount: -1 } },
    ),
  ]);
};

const autoAcceptIncomingRequests = async (
  recipientId: string,
): Promise<number> => {
  const recipientObjectId = toObjectId(recipientId);
  const pendingDocs = await Friendship.find({
    recipient: recipientObjectId,
    status: FRIENDSHIP_STATUS_ENUM.PENDING,
  })
    .select("_id requester")
    .lean();

  if (pendingDocs.length === 0) {
    return 0;
  }

  const now = new Date();
  const friendshipIds = pendingDocs.map((doc) => doc._id);
  const requesterIds = pendingDocs.map((doc) => doc.requester);

  await Promise.all([
    Friendship.updateMany(
      { _id: { $in: friendshipIds } },
      {
        $set: {
          status: FRIENDSHIP_STATUS_ENUM.ACCEPTED,
          actionBy: recipientObjectId,
          acceptedAt: now,
          respondedAt: now,
        },
      },
    ),
    User.updateOne(
      { _id: recipientObjectId },
      {
        $inc: {
          followersCount: pendingDocs.length,
          followingCount: pendingDocs.length,
        },
      },
    ),
    User.updateMany(
      { _id: { $in: requesterIds } },
      { $inc: { followersCount: 1, followingCount: 1 } },
    ),
  ]);

  return pendingDocs.length;
};

const listIncomingRequests = async ({
  userId,
  page,
  limit,
}: {
  userId: string;
  page: number;
  limit: number;
}): Promise<PaginatedResult<unknown>> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;
  const filter: QueryFilter<IFriendship> = {
    recipient: toObjectId(userId),
    status: FRIENDSHIP_STATUS_ENUM.PENDING,
  };

  const [items, total] = await Promise.all([
    Friendship.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate({ path: "requester", select: USER_CARD_SELECT }),
    Friendship.countDocuments(filter),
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

const listOutgoingRequests = async ({
  userId,
  page,
  limit,
}: {
  userId: string;
  page: number;
  limit: number;
}): Promise<PaginatedResult<unknown>> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;
  const filter: QueryFilter<IFriendship> = {
    requester: toObjectId(userId),
    status: FRIENDSHIP_STATUS_ENUM.PENDING,
  };

  const [items, total] = await Promise.all([
    Friendship.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate({ path: "recipient", select: USER_CARD_SELECT }),
    Friendship.countDocuments(filter),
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

const listFriends = async ({
  userId,
  excludedIds,
  page,
  limit,
}: {
  userId: string;
  excludedIds: Types.ObjectId[];
  page: number;
  limit: number;
}): Promise<PaginatedResult<IUserDocument>> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;
  const userObjectId = toObjectId(userId);
  const excludedSet = new Set(excludedIds.map(String));

  const acceptedDocs = await Friendship.find({
    status: FRIENDSHIP_STATUS_ENUM.ACCEPTED,
    $or: [{ requester: userObjectId }, { recipient: userObjectId }],
  })
    .select("requester recipient acceptedAt createdAt")
    .sort({ acceptedAt: -1, createdAt: -1 })
    .lean();

  const friendIds = acceptedDocs
    .map((doc) =>
      String(doc.requester) === userId ? doc.recipient : doc.requester,
    )
    .filter((peerId) => !excludedSet.has(String(peerId)));

  const activeFriendsFilter: QueryFilter<IUser> = {
    _id: { $in: friendIds },
    status: ACCOUNT_STATUS_ENUM.ACTIVE,
  };

  const [items, total] = await Promise.all([
    User.find(activeFriendsFilter)
      .select(USER_CARD_SELECT)
      .sort({ isBlueVerified: -1, followersCount: -1, firstName: 1 })
      .skip(skip)
      .limit(safeLimit),
    User.countDocuments(activeFriendsFilter),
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

const listBlockedUsers = async ({
  userId,
  page,
  limit,
}: {
  userId: string;
  page: number;
  limit: number;
}): Promise<PaginatedResult<unknown>> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;
  const userObjectId = toObjectId(userId);

  const filter: QueryFilter<IFriendship> = {
    status: FRIENDSHIP_STATUS_ENUM.BLOCKED,
    actionBy: userObjectId,
    $or: [{ requester: userObjectId }, { recipient: userObjectId }],
  };

  const [docs, total] = await Promise.all([
    Friendship.find(filter)
      .sort({ blockedAt: -1, updatedAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate({ path: "requester", select: USER_CARD_SELECT })
      .populate({ path: "recipient", select: USER_CARD_SELECT })
      .lean(),
    Friendship.countDocuments(filter),
  ]);

  const items = docs.map((doc) => {
    const reqObj = doc.requester as unknown as { _id?: unknown };
    const isRequesterSelf = String(reqObj?._id ?? doc.requester) === userId;

    return {
      user: isRequesterSelf ? doc.recipient : doc.requester,
      blockedAt: doc.blockedAt ?? doc.updatedAt,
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

export const userRepository = {
  findUserById,
  findUserByUsername,
  updateUserFields,
  updateImage,
  clearImage,
  updateCoverImage,
  clearCoverImage,
  updateAccountStatus,
  updateUserRole,
  updateBlueVerification,
  getViewerBlocksAndConnections,
  searchUsers,
  getSuggestedUsers,
  findPairFriendship,
  findPairFriendshipsMap,
  createFriendship,
  deleteFriendshipById,
  adjustMutualConnectionCounts,
  autoAcceptIncomingRequests,
  listIncomingRequests,
  listOutgoingRequests,
  listFriends,
  listBlockedUsers,
};
