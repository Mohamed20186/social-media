import mongoose from "mongoose";
import { ROLE_ENUM } from "../../common/enum";
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "../../common/exceptions/appException";
import type { ICommentDocument, IPostDocument } from "../../common/interface";
import { notifyCommentCreated } from "../../common/service/notification.service";
import {
  commentRepository,
  type CommentSortOption,
} from "../../repository/comment.repository";
import {
  postRepository,
  type PaginatedResult,
} from "../../repository/post.repository";
import { postService, type ViewerActor } from "../post/post.service";

export type CommentViewer = ViewerActor;

export interface SerializedComment extends Record<string, unknown> {
  isOwner: boolean;
}

const toObjectId = (id: string): mongoose.Types.ObjectId =>
  new mongoose.Types.ObjectId(id);

const extractRefId = (field: unknown): string => {
  if (typeof field === "object" && field !== null && "_id" in field) {
    return String((field as { _id: unknown })._id);
  }

  return String(field);
};

export class CommentService {
  private serializeComment(
    comment: ICommentDocument,
    viewerId: string,
  ): SerializedComment {
    const plain = comment.toJSON() as unknown as Record<string, unknown>;
    const authorId = extractRefId(comment.author);

    return {
      ...plain,
      isOwner: authorId === viewerId,
    };
  }

  private async getVisiblePost(
    postId: string,
    viewer: CommentViewer,
  ): Promise<IPostDocument> {
    const post = await postRepository.findPostById(postId);

    if (!post || post.deletedAt) {
      throw new NotFoundException("post:not_found");
    }

    await postService.assertCanViewPost(post, viewer);

    return post;
  }

  private async getCommentablePost(
    postId: string,
    viewer: CommentViewer,
  ): Promise<IPostDocument> {
    const post = await this.getVisiblePost(postId, viewer);

    if (post.deletedAt) {
      throw new NotFoundException("post:not_found");
    }

    if (post.frozenAt) {
      throw new ForbiddenException("post:post_frozen");
    }

    if (!post.allowComments) {
      throw new ForbiddenException("comment:comments_disabled");
    }

    return post;
  }

  async createPostComment({
    viewer,
    postId,
    content,
    mentions = [],
  }: {
    viewer: CommentViewer;
    postId: string;
    content: string;
    mentions?: string[] | undefined;
  }): Promise<SerializedComment> {
    const post = await this.getCommentablePost(postId, viewer);
    const trimmedContent = content.trim();

    if (!trimmedContent) {
      throw new BadRequestException("comment:content_required");
    }

    const validMentions = await postRepository.filterValidMentionIds(
      mentions,
      viewer.id,
    );

    const created = await commentRepository.createComment({
      post: post._id,
      author: toObjectId(viewer.id),
      content: trimmedContent,
      mentions: validMentions,
    });

    await commentRepository.adjustPostCommentsCount(post._id, 1);

    const postAuthorId = extractRefId(post.author);
    void notifyCommentCreated({
      postAuthorId,
      actorId: viewer.id,
      postId: String(post._id),
      commentId: created.id,
      commentContent: trimmedContent,
    }).catch((err) =>
      console.error("comment: failed to dispatch comment notification", err),
    );

    return this.serializeComment(created, viewer.id);
  }

  async listPostComments({
    viewer,
    postId,
    page,
    limit,
    sort = "newest",
  }: {
    viewer: CommentViewer;
    postId: string;
    page: number;
    limit: number;
    sort?: CommentSortOption;
  }): Promise<PaginatedResult<SerializedComment>> {
    await this.getVisiblePost(postId, viewer);

    const result = await commentRepository.paginateComments({
      filter: {
        post: toObjectId(postId),
        parentComment: null,
      },
      page,
      limit,
      sort,
    });

    return {
      items: result.items.map((item) => this.serializeComment(item, viewer.id)),
      pagination: result.pagination,
    };
  }

  async createReply({
    viewer,
    commentId,
    content,
    mentions = [],
  }: {
    viewer: CommentViewer;
    commentId: string;
    content: string;
    mentions?: string[] | undefined;
  }): Promise<SerializedComment> {
    const parent = await commentRepository.findRawCommentById(commentId);

    if (!parent || parent.deletedAt) {
      throw new NotFoundException("comment:not_found");
    }

    if (parent.frozenAt) {
      throw new ForbiddenException("comment:comment_frozen");
    }

    if (parent.parentComment) {
      throw new BadRequestException("comment:nested_reply_not_allowed");
    }

    const post = await this.getCommentablePost(String(parent.post), viewer);

    if (String(parent.post) !== String(post._id)) {
      throw new BadRequestException("comment:parent_post_mismatch");
    }

    const trimmedContent = content.trim();

    if (!trimmedContent) {
      throw new BadRequestException("comment:content_required");
    }

    const validMentions = await postRepository.filterValidMentionIds(
      mentions,
      viewer.id,
    );

    const created = await commentRepository.createComment({
      post: post._id,
      author: toObjectId(viewer.id),
      parentComment: parent._id,
      content: trimmedContent,
      mentions: validMentions,
    });

    await Promise.all([
      commentRepository.adjustPostCommentsCount(post._id, 1),
      commentRepository.adjustParentRepliesCount(parent._id, 1),
    ]);

    const postAuthorId = extractRefId(post.author);
    const parentCommentAuthorId = String(parent.author);

    void notifyCommentCreated({
      postAuthorId,
      parentCommentAuthorId,
      actorId: viewer.id,
      postId: String(post._id),
      commentId: created.id,
      commentContent: trimmedContent,
    }).catch((err) =>
      console.error("comment: failed to dispatch reply notification", err),
    );

    return this.serializeComment(created, viewer.id);
  }

  async listReplies({
    viewer,
    commentId,
    page,
    limit,
    sort = "oldest",
  }: {
    viewer: CommentViewer;
    commentId: string;
    page: number;
    limit: number;
    sort?: CommentSortOption;
  }): Promise<PaginatedResult<SerializedComment>> {
    const parent = await commentRepository.findRawCommentById(commentId);

    if (!parent || parent.deletedAt) {
      throw new NotFoundException("comment:not_found");
    }

    await this.getVisiblePost(String(parent.post), viewer);

    if (parent.parentComment) {
      throw new BadRequestException("comment:nested_reply_not_allowed");
    }

    const result = await commentRepository.paginateComments({
      filter: {
        post: parent.post,
        parentComment: parent._id,
      },
      page,
      limit,
      sort,
    });

    return {
      items: result.items.map((item) => this.serializeComment(item, viewer.id)),
      pagination: result.pagination,
    };
  }

  async updateComment({
    viewer,
    commentId,
    content,
    mentions,
  }: {
    viewer: CommentViewer;
    commentId: string;
    content?: string | undefined;
    mentions?: string[] | undefined;
  }): Promise<SerializedComment> {
    const comment = await commentRepository.findRawCommentById(commentId);

    if (!comment) {
      throw new NotFoundException("comment:not_found");
    }

    if (String(comment.author) !== viewer.id) {
      throw new ForbiddenException("comment:not_owner");
    }

    if (comment.deletedAt) {
      throw new ForbiddenException("comment:comment_deleted");
    }

    if (comment.frozenAt) {
      throw new ForbiddenException("comment:comment_frozen");
    }

    const post = await this.getVisiblePost(String(comment.post), viewer);

    if (post.frozenAt) {
      throw new ForbiddenException("post:post_frozen");
    }

    if (content !== undefined) {
      const trimmed = content.trim();

      if (!trimmed) {
        throw new BadRequestException("comment:content_required");
      }

      comment.content = trimmed;
    }

    if (mentions !== undefined) {
      comment.mentions = await postRepository.filterValidMentionIds(
        mentions,
        viewer.id,
      );
      comment.editedAt = new Date();
    }

    const saved = await commentRepository.saveComment(comment);

    return this.serializeComment(saved, viewer.id);
  }

  async deleteComment({
    viewer,
    commentId,
  }: {
    viewer: CommentViewer;
    commentId: string;
  }): Promise<{ id: string; deletedAt: Date }> {
    const comment = await commentRepository.findRawCommentById(commentId);

    if (!comment) {
      throw new NotFoundException("comment:not_found");
    }

    const post = await postRepository.findPostById(String(comment.post));

    if (!post) {
      throw new NotFoundException("post:not_found");
    }

    const postAuthorId = extractRefId(post.author);
    const isCommentAuthor = String(comment.author) === viewer.id;
    const isPostAuthor = postAuthorId === viewer.id;
    const isAdmin = viewer.role === ROLE_ENUM.ADMIN;

    if (!isCommentAuthor && !isPostAuthor && !isAdmin) {
      await postService.assertCanViewPost(post, viewer);
      throw new ForbiddenException("comment:not_owner");
    }

    if (isCommentAuthor && !isPostAuthor && !isAdmin) {
      await postService.assertCanViewPost(post, viewer);
    }

    if (comment.deletedAt) {
      throw new BadRequestException("comment:already_deleted");
    }

    const deleted = await commentRepository.softDeleteCommentOnce({
      commentId,
      deletedById: viewer.id,
    });

    if (!deleted || !deleted.deletedAt) {
      throw new BadRequestException("comment:already_deleted");
    }

    await Promise.all([
      commentRepository.adjustPostCommentsCount(deleted.post, -1),
      deleted.parentComment
        ? commentRepository.adjustParentRepliesCount(deleted.parentComment, -1)
        : Promise.resolve(),
    ]);

    return {
      id: deleted.id,
      deletedAt: deleted.deletedAt,
    };
  }
}

export const commentService = new CommentService();
