import mongoose, { type QueryFilter, type SortOrder, type Types } from "mongoose";
import type { IComment, ICommentDocument } from "../common/interface";
import { Comment, Post } from "../database";
import createRepository from "./base.repository";
import {
  MENTION_POPULATE_SELECT,
  type PaginatedResult,
} from "./post.repository";

const commentRepositoryBase = createRepository<IComment>(Comment);

export const COMMENT_USER_SELECT = MENTION_POPULATE_SELECT;

export type CommentSortOption = "oldest" | "newest";

const COMMENT_POPULATE_OPTIONS: mongoose.PopulateOptions[] = [
  { path: "author", select: COMMENT_USER_SELECT },
  { path: "mentions", select: COMMENT_USER_SELECT },
];

const toObjectId = (id: string | Types.ObjectId): mongoose.Types.ObjectId =>
  typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

const createComment = async (
  data: Partial<IComment>,
): Promise<ICommentDocument> => {
  const created = await commentRepositoryBase.create(data);
  const populated = await findCommentById(created.id);

  return populated ?? created;
};

const findCommentById = async (
  commentId: string,
): Promise<ICommentDocument | null> => {
  return await Comment.findById(commentId).populate(COMMENT_POPULATE_OPTIONS);
};

const findRawCommentById = async (
  commentId: string,
): Promise<ICommentDocument | null> => {
  return await commentRepositoryBase.findById({ id: commentId });
};

const saveComment = async (
  comment: ICommentDocument,
): Promise<ICommentDocument> => {
  await comment.save();
  const populated = await findCommentById(comment.id);

  return populated ?? comment;
};

const softDeleteCommentOnce = async ({
  commentId,
  deletedById,
}: {
  commentId: string;
  deletedById: string;
}): Promise<ICommentDocument | null> => {
  return await Comment.findOneAndUpdate(
    {
      _id: toObjectId(commentId),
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

const adjustPostCommentsCount = async (
  postId: string | Types.ObjectId,
  delta: 1 | -1,
): Promise<void> => {
  if (delta === -1) {
    await Post.updateOne(
      { _id: toObjectId(postId), commentsCount: { $gt: 0 } },
      { $inc: { commentsCount: -1 } },
    );
    return;
  }

  await Post.updateOne(
    { _id: toObjectId(postId) },
    { $inc: { commentsCount: 1 } },
  );
};

const adjustParentRepliesCount = async (
  parentCommentId: string | Types.ObjectId,
  delta: 1 | -1,
): Promise<void> => {
  if (delta === -1) {
    await Comment.updateOne(
      { _id: toObjectId(parentCommentId), repliesCount: { $gt: 0 } },
      { $inc: { repliesCount: -1 } },
    );
    return;
  }

  await Comment.updateOne(
    { _id: toObjectId(parentCommentId) },
    { $inc: { repliesCount: 1 } },
  );
};

const paginateComments = async ({
  filter,
  page,
  limit,
  sort = "newest",
}: {
  filter: QueryFilter<IComment>;
  page: number;
  limit: number;
  sort?: CommentSortOption;
}): Promise<PaginatedResult<ICommentDocument>> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;

  const sortOrder: Record<string, SortOrder> =
    sort === "oldest"
      ? { createdAt: 1, _id: 1 }
      : { createdAt: -1, _id: -1 };

  const activeFilter: QueryFilter<IComment> = {
    ...filter,
    deletedAt: null,
  };

  const [items, total] = await Promise.all([
    Comment.find(activeFilter)
      .sort(sortOrder)
      .skip(skip)
      .limit(safeLimit)
      .populate(COMMENT_POPULATE_OPTIONS),
    Comment.countDocuments(activeFilter),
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

const deleteCommentsByPostId = async (
  postId: string | Types.ObjectId,
): Promise<void> => {
  await Comment.deleteMany({ post: toObjectId(postId) });
};

export const commentRepository = {
  ...commentRepositoryBase,
  createComment,
  findCommentById,
  findRawCommentById,
  saveComment,
  softDeleteCommentOnce,
  adjustPostCommentsCount,
  adjustParentRepliesCount,
  paginateComments,
  deleteCommentsByPostId,
};
