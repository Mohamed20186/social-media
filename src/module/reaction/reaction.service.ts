import {
  ACCOUNT_STATUS_ENUM,
  FRIENDSHIP_STATUS_ENUM,
  POST_PRIVACY_ENUM,
  REACTION_META,
  REACTION_TYPE_ENUM,
  ROLE_ENUM,
} from "../../common/enum";
import {
  ForbiddenException,
  NotFoundException,
} from "../../common/exceptions/appException";
import type { IPostDocument, IReactionsSummary } from "../../common/interface";
import { notifyPostReacted } from "../../common/service/notification.service";
import {
  postRepository,
  type PaginatedResult,
} from "../../repository/post.repository";
import {
  reactionRepository,
  type PostReactionMutationResult,
} from "../../repository/reaction.repository";

export interface ReactionViewer {
  id: string;
  role: ROLE_ENUM;
}

const extractPostAuthor = (
  authorField: unknown,
): { id: string; isPrivate: boolean; status: ACCOUNT_STATUS_ENUM } => {
  if (
    typeof authorField === "object" &&
    authorField !== null &&
    "_id" in authorField
  ) {
    const record = authorField as {
      _id: unknown;
      isPrivate?: unknown;
      status?: unknown;
    };

    return {
      id: String(record._id),
      isPrivate: record.isPrivate === true,
      status:
        typeof record.status === "number"
          ? (record.status as ACCOUNT_STATUS_ENUM)
          : ACCOUNT_STATUS_ENUM.ACTIVE,
    };
  }

  return {
    id: String(authorField),
    isPrivate: false,
    status: ACCOUNT_STATUS_ENUM.ACTIVE,
  };
};

export class ReactionService {
  getAvailableReactions() {
    return Object.entries(REACTION_META).map(([key, meta]) => ({
      type: Number(key) as REACTION_TYPE_ENUM,
      ...meta,
    }));
  }

  private async getAccessiblePost(
    postId: string,
    viewer: ReactionViewer,
  ): Promise<{ post: IPostDocument; authorId: string }> {
    const post = await postRepository.findPostById(postId);

    if (!post || post.deletedAt) {
      throw new NotFoundException("post:not_found");
    }

    if (post.frozenAt && viewer.role !== ROLE_ENUM.ADMIN) {
      throw new ForbiddenException("post:post_frozen");
    }

    const author = extractPostAuthor(post.author);
    const isOwner = author.id === viewer.id;
    const isAdmin = viewer.role === ROLE_ENUM.ADMIN;

    if (!isOwner && !isAdmin) {
      if (author.status !== ACCOUNT_STATUS_ENUM.ACTIVE) {
        throw new NotFoundException("post:not_found");
      }

      const rel = await postRepository.getPairRelationship(
        viewer.id,
        author.id,
      );

      if (rel?.status === FRIENDSHIP_STATUS_ENUM.BLOCKED) {
        throw new ForbiddenException("post:blocked_access");
      }

      const isFriend = rel?.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED;

      if (post.privacy === POST_PRIVACY_ENUM.ONLY_ME) {
        throw new ForbiddenException("post:post_private");
      }

      if (
        (post.privacy === POST_PRIVACY_ENUM.FOLLOWERS || author.isPrivate) &&
        !isFriend
      ) {
        throw new ForbiddenException("post:post_private");
      }
    }

    return { post, authorId: author.id };
  }

  async reactToPost({
    viewer,
    postId,
    type = REACTION_TYPE_ENUM.LIKE,
    toggleIfSame = false,
  }: {
    viewer: ReactionViewer;
    postId: string;
    type?: REACTION_TYPE_ENUM;
    toggleIfSame?: boolean;
  }): Promise<PostReactionMutationResult> {
    const { post, authorId } = await this.getAccessiblePost(postId, viewer);

    const result = await reactionRepository.mutatePostReaction({
      postId,
      userId: viewer.id,
      type,
      toggleIfSame,
    });

    if (
      (result.action === "added" || result.action === "updated") &&
      result.reaction
    ) {
      void notifyPostReacted({
        postAuthorId: authorId,
        actorId: viewer.id,
        postId,
        reactionType: result.reaction.type,
        postContent: post.content,
      }).catch((err) =>
        console.error("reaction: failed to dispatch reaction notification", err),
      );
    }

    return result;
  }

  async removePostReaction({
    viewer,
    postId,
  }: {
    viewer: ReactionViewer;
    postId: string;
  }): Promise<PostReactionMutationResult> {
    await this.getAccessiblePost(postId, viewer);

    return await reactionRepository.removePostReaction({
      postId,
      userId: viewer.id,
    });
  }

  async listPostReactions({
    viewer,
    postId,
    type,
    page,
    limit,
  }: {
    viewer: ReactionViewer;
    postId: string;
    type?: REACTION_TYPE_ENUM | undefined;
    page: number;
    limit: number;
  }): Promise<
    PaginatedResult<Record<string, unknown>> & {
      reactionsCount: number;
      reactionsSummary: IReactionsSummary;
    }
  > {
    await this.getAccessiblePost(postId, viewer);

    return await reactionRepository.listPostReactions({
      postId,
      type,
      page,
      limit,
    });
  }

  async listMyReactions({
    viewerId,
    type,
    page,
    limit,
  }: {
    viewerId: string;
    type?: REACTION_TYPE_ENUM | undefined;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<Record<string, unknown>>> {
    return await reactionRepository.listUserReactions({
      userId: viewerId,
      type,
      page,
      limit,
    });
  }
}

export const reactionService = new ReactionService();
