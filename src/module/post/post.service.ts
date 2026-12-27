import { randomUUID } from "node:crypto";
import { mkdirSync, promises as fileSystem } from "node:fs";
import { resolve } from "node:path";
import mongoose, { type QueryFilter, type SortOrder } from "mongoose";
import {
  ACCOUNT_STATUS_ENUM,
  FRIENDSHIP_STATUS_ENUM,
  POST_PRIVACY_ENUM,
  REACTION_META,
  REACTION_TYPE_ENUM,
  ROLE_ENUM,
  STORAGE_APPROACH_ENUM,
  type ReactionLabel,
} from "../../common/enum";
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "../../common/exceptions/appException";
import type {
  IPost,
  IPostAttachment,
  IPostDocument,
} from "../../common/interface";
import {
  UPLOAD_URL_PREFIX,
  publicUrlOf,
  removeUploadedFile,
  type UploadedFile,
} from "../../common/middleware/upload.middleware";
import {
  deleteFiles,
  s3PublicUrl,
  uploadFiles,
} from "../../common/service/cloud.service";
import {
  notifyPostMentions,
  notifyPostShared,
} from "../../common/service/notification.service";
import {
  AWS_ACCESS_KEY_ID,
  AWS_REGION,
  AWS_S3_BUCKET_NAME,
  AWS_SECRET_ACCESS_KEY,
  UPLOAD_DIR,
} from "../../config";
import { MAX_POST_ATTACHMENTS } from "../../database/model/post.model";
import { commentRepository } from "../../repository/comment.repository";
import {
  postRepository,
  type PaginatedResult,
  type ViewerRelationshipContext,
} from "../../repository/post.repository";
import { reactionRepository } from "../../repository/reaction.repository";
import { reactionService } from "../reaction/reaction.service";

const LOCAL_MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "application/pdf": ".pdf",
};

export interface ViewerActor {
  id: string;
  role: ROLE_ENUM;
}

export interface CreatePostInput {
  viewer: ViewerActor;
  content?: string | undefined;
  privacy?: POST_PRIVACY_ENUM | undefined;
  mentions?: string[] | undefined;
  allowComments?: boolean | undefined;
  files?: UploadedFile[] | undefined;
}

export interface SharePostInput {
  viewer: ViewerActor;
  postId: string;
  content?: string | undefined;
  privacy?: POST_PRIVACY_ENUM | undefined;
  mentions?: string[] | undefined;
  allowComments?: boolean | undefined;
}

export interface UpdatePostInput {
  viewer: ViewerActor;
  postId: string;
  content?: string | undefined;
  privacy?: POST_PRIVACY_ENUM | undefined;
  mentions?: string[] | undefined;
  allowComments?: boolean | undefined;
  removeAttachmentKeys?: string[] | undefined;
  files?: UploadedFile[] | undefined;
}

export interface SerializedPost extends Record<string, unknown> {
  isLiked: boolean;
  viewerReaction: {
    type: REACTION_TYPE_ENUM;
    label: ReactionLabel;
    emoji: string;
  } | null;
  isSaved: boolean;
  isOwner: boolean;
  sharedPostUnavailable?: boolean;
}

const isS3Configured = (): boolean =>
  Boolean(
    AWS_REGION?.trim() &&
      AWS_ACCESS_KEY_ID?.trim() &&
      AWS_SECRET_ACCESS_KEY?.trim() &&
      AWS_S3_BUCKET_NAME?.trim(),
  );

const toObjectId = (id: string): mongoose.Types.ObjectId =>
  new mongoose.Types.ObjectId(id);

const escapeRegex = (input: string): string =>
  input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface PopulatedAuthorInfo {
  id: string;
  isPrivate: boolean;
  status: ACCOUNT_STATUS_ENUM;
}

const extractAuthorInfo = (authorField: unknown): PopulatedAuthorInfo => {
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

const storePostAttachments = async (
  files: UploadedFile[],
  userId: string,
): Promise<IPostAttachment[]> => {
  if (files.length === 0) {
    return [];
  }

  if (isS3Configured()) {
    const keys = await uploadFiles({
      files,
      folder: `posts/${userId}`,
      storageApproach: STORAGE_APPROACH_ENUM.memory,
    });

    return files.map((file, index) => {
      const key = keys[index] ?? "";

      return {
        key,
        url: s3PublicUrl(key),
        mimeType: file.detectedMimeType ?? file.mimetype,
        size: file.size,
      };
    });
  }

  const targetDir = resolve(UPLOAD_DIR, "posts", userId);
  mkdirSync(targetDir, { recursive: true });

  const stored: IPostAttachment[] = [];

  try {
    for (const file of files) {
      const mimeType = file.detectedMimeType ?? file.mimetype;

      if (file.path) {
        const url = publicUrlOf(file);
        stored.push({
          key: url,
          url,
          mimeType,
          size: file.size,
        });
        continue;
      }

      if (!file.buffer) {
        throw new BadRequestException("upload:no_file");
      }

      const ext = LOCAL_MIME_EXTENSIONS[mimeType] ?? "";
      const diskPath = resolve(targetDir, `${randomUUID()}${ext}`);
      await fileSystem.writeFile(diskPath, file.buffer);
      const url = publicUrlOf({ path: diskPath });

      stored.push({
        key: url,
        url,
        mimeType,
        size: file.size,
      });
    }

    return stored;
  } catch (error) {
    await Promise.all(
      stored.map((item) => removeUploadedFile(item.url ?? item.key)),
    );
    throw error;
  }
};

const cleanupPostAttachments = async (
  attachments: readonly IPostAttachment[],
): Promise<void> => {
  if (attachments.length === 0) {
    return;
  }

  const localUrls: string[] = [];
  const s3Keys: string[] = [];

  for (const item of attachments) {
    if (item.key.startsWith(`${UPLOAD_URL_PREFIX}/`)) {
      localUrls.push(item.key);
    } else if (item.url?.startsWith(`${UPLOAD_URL_PREFIX}/`)) {
      localUrls.push(item.url);
    } else if (item.key) {
      s3Keys.push(item.key);
    }
  }

  await Promise.all([
    ...localUrls.map((url) => removeUploadedFile(url)),
    s3Keys.length > 0 && isS3Configured()
      ? deleteFiles({ keys: s3Keys, quiet: true }).catch((): string[] => [])
      : Promise.resolve(),
  ]);
};

export class PostService {
  public async assertCanViewPost(
    post: IPostDocument,
    viewer: ViewerActor,
    options: { allowInactiveForOwner?: boolean } = {},
  ): Promise<void> {
    const author = extractAuthorInfo(post.author);
    const isAdmin = viewer.role === ROLE_ENUM.ADMIN;
    const isOwner = author.id === viewer.id;

    if (isAdmin) {
      return;
    }

    if (post.deletedAt) {
      if (isOwner && options.allowInactiveForOwner) {
        return;
      }

      throw new NotFoundException("post:not_found");
    }

    if (post.frozenAt) {
      if (isOwner && options.allowInactiveForOwner) {
        return;
      }

      throw new ForbiddenException("post:post_frozen");
    }

    if (isOwner) {
      return;
    }

    if (author.status !== ACCOUNT_STATUS_ENUM.ACTIVE) {
      throw new NotFoundException("post:not_found");
    }

    const relationship = await postRepository.getPairRelationship(
      viewer.id,
      author.id,
    );

    if (relationship?.status === FRIENDSHIP_STATUS_ENUM.BLOCKED) {
      throw new ForbiddenException("post:blocked_access");
    }

    const isFriend = relationship?.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED;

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

  private sanitizeSharedPost(
    sharedPostRaw: unknown,
    viewer: ViewerActor,
    context?: ViewerRelationshipContext,
  ): { sharedPost: unknown; unavailable: boolean } {
    if (!sharedPostRaw || typeof sharedPostRaw !== "object") {
      return { sharedPost: sharedPostRaw, unavailable: false };
    }

    const shared = sharedPostRaw as Record<string, unknown>;
    const author = extractAuthorInfo(shared.author);
    const isAdmin = viewer.role === ROLE_ENUM.ADMIN;
    const isOwner = author.id === viewer.id;

    if (isAdmin || isOwner) {
      return { sharedPost: shared, unavailable: false };
    }

    if (
      shared.deletedAt ||
      shared.frozenAt ||
      author.status !== ACCOUNT_STATUS_ENUM.ACTIVE
    ) {
      return { sharedPost: null, unavailable: true };
    }

    if (context) {
      const blockedSet = new Set(context.blockedIds.map(String));
      const friendSet = new Set(context.friendIds.map(String));

      if (blockedSet.has(author.id)) {
        return { sharedPost: null, unavailable: true };
      }

      if (shared.privacy === POST_PRIVACY_ENUM.ONLY_ME) {
        return { sharedPost: null, unavailable: true };
      }

      if (
        (shared.privacy === POST_PRIVACY_ENUM.FOLLOWERS || author.isPrivate) &&
        !friendSet.has(author.id)
      ) {
        return { sharedPost: null, unavailable: true };
      }
    } else if (shared.privacy === POST_PRIVACY_ENUM.ONLY_ME) {
      return { sharedPost: null, unavailable: true };
    }

    return { sharedPost: shared, unavailable: false };
  }

  private async serializePosts(
    posts: IPostDocument[],
    viewer: ViewerActor,
    relationshipContext?: ViewerRelationshipContext,
  ): Promise<SerializedPost[]> {
    if (posts.length === 0) {
      return [];
    }

    const postIds = posts.map((post) => post._id);

    const [interactions, reactionsMap, context] = await Promise.all([
      postRepository.getViewerInteractions(postIds, viewer.id),
      reactionRepository.getViewerPostReactionsMap(postIds, viewer.id),
      relationshipContext
        ? Promise.resolve(relationshipContext)
        : postRepository.getViewerRelationshipContext(viewer.id),
    ]);

    return posts.map((doc) => {
      const plain = doc.toJSON() as unknown as Record<string, unknown>;
      const id = String(doc._id);
      const author = extractAuthorInfo(doc.author);
      const hadSharedRef = Boolean(doc.sharedPost);
      const { sharedPost, unavailable } = this.sanitizeSharedPost(
        plain.sharedPost,
        viewer,
        context,
      );
      const reactionType = reactionsMap.get(id);
      const reactionMeta =
        reactionType !== undefined ? REACTION_META[reactionType] : undefined;
      const viewerReaction =
        reactionType !== undefined && reactionMeta
          ? {
              type: reactionType,
              label: reactionMeta.label,
              emoji: reactionMeta.emoji,
            }
          : null;

      return {
        ...plain,
        ...(hadSharedRef ? { sharedPost } : {}),
        ...(unavailable ? { sharedPostUnavailable: true } : {}),
        viewerReaction,
        isLiked: viewerReaction !== null || interactions.likedIds.has(id),
        isSaved: interactions.savedIds.has(id),
        isOwner: author.id === viewer.id,
      };
    });
  }

  private async serializeSinglePost(
    post: IPostDocument,
    viewer: ViewerActor,
  ): Promise<SerializedPost> {
    const [serialized] = await this.serializePosts([post], viewer);

    if (!serialized) {
      throw new NotFoundException("post:not_found");
    }

    return serialized;
  }

  private buildVisiblePostsFilter(
    viewerId: string,
    context: ViewerRelationshipContext,
  ): QueryFilter<IPost> {
    const viewerObjectId = toObjectId(viewerId);
    const publicExcludedAuthors = Array.from(
      new Set([
        ...context.blockedIds.map(String),
        ...context.restrictedPublicAuthorIds.map(String),
      ]),
    ).map(toObjectId);

    const branches: QueryFilter<IPost>[] = [
      { author: viewerObjectId },
      {
        privacy: POST_PRIVACY_ENUM.PUBLIC,
        ...(publicExcludedAuthors.length > 0
          ? { author: { $nin: publicExcludedAuthors } }
          : {}),
      },
    ];

    if (context.friendIds.length > 0) {
      branches.push({
        author: { $in: context.friendIds },
        privacy: {
          $in: [POST_PRIVACY_ENUM.PUBLIC, POST_PRIVACY_ENUM.FOLLOWERS],
        },
      });
    }

    return {
      deletedAt: null,
      frozenAt: null,
      ...(context.blockedIds.length > 0
        ? { author: { $nin: context.blockedIds } }
        : {}),
      $or: branches,
    };
  }

  async createPost({
    viewer,
    content,
    privacy = POST_PRIVACY_ENUM.PUBLIC,
    mentions = [],
    allowComments = true,
    files = [],
  }: CreatePostInput): Promise<SerializedPost> {
    const trimmedContent = content?.trim();

    if (!trimmedContent && files.length === 0) {
      throw new BadRequestException("post:empty_post");
    }

    const [validMentions, attachments] = await Promise.all([
      postRepository.filterValidMentionIds(mentions, viewer.id),
      storePostAttachments(files, viewer.id),
    ]);

    try {
      const created = await postRepository.createPost({
        author: toObjectId(viewer.id),
        ...(trimmedContent ? { content: trimmedContent } : {}),
        attachments,
        privacy,
        mentions: validMentions,
        allowComments,
      });

      await postRepository.adjustUserPostsCount(viewer.id, 1);

      if (validMentions.length > 0) {
        void notifyPostMentions({
          mentionedUserIds: validMentions,
          actorId: viewer.id,
          postId: created.id,
          postContent: trimmedContent,
        }).catch((err) =>
          console.error("post: failed to dispatch mention notifications", err),
        );
      }

      return await this.serializeSinglePost(created, viewer);
    } catch (error) {
      await cleanupPostAttachments(attachments);
      throw error;
    }
  }

  async sharePost({
    viewer,
    postId,
    content,
    privacy = POST_PRIVACY_ENUM.PUBLIC,
    mentions = [],
    allowComments = true,
  }: SharePostInput): Promise<SerializedPost> {
    const target = await postRepository.findPostById(postId);

    if (!target || target.deletedAt) {
      throw new NotFoundException("post:not_found");
    }

    await this.assertCanViewPost(target, viewer);

    const targetAuthor = extractAuthorInfo(target.author);

    if (
      target.privacy === POST_PRIVACY_ENUM.ONLY_ME &&
      targetAuthor.id !== viewer.id
    ) {
      throw new ForbiddenException("post:cannot_share_private");
    }

    if (
      (target.privacy === POST_PRIVACY_ENUM.FOLLOWERS ||
        targetAuthor.isPrivate) &&
      privacy === POST_PRIVACY_ENUM.PUBLIC &&
      targetAuthor.id !== viewer.id
    ) {
      throw new ForbiddenException("post:cannot_share_private");
    }

    const rootSharedId =
      target.sharedPost && !target.content && target.attachments.length === 0
        ? (target.sharedPost as { _id?: mongoose.Types.ObjectId })._id ??
          (target.sharedPost as mongoose.Types.ObjectId)
        : target._id;

    const validMentions = await postRepository.filterValidMentionIds(
      mentions,
      viewer.id,
    );
    const trimmedContent = content?.trim();

    const shared = await postRepository.createPost({
      author: toObjectId(viewer.id),
      ...(trimmedContent ? { content: trimmedContent } : {}),
      attachments: [],
      privacy,
      mentions: validMentions,
      allowComments,
      sharedPost: rootSharedId,
    });

    await Promise.all([
      postRepository.adjustSharesCount(rootSharedId, 1),
      postRepository.adjustUserPostsCount(viewer.id, 1),
    ]);

    void notifyPostShared({
      postAuthorId: targetAuthor.id,
      actorId: viewer.id,
      originalPostId: String(rootSharedId),
      sharedPostId: shared.id,
    }).catch((err) =>
      console.error("post: failed to dispatch share notification", err),
    );

    if (validMentions.length > 0) {
      void notifyPostMentions({
        mentionedUserIds: validMentions,
        actorId: viewer.id,
        postId: shared.id,
        postContent: trimmedContent,
      }).catch((err) =>
        console.error("post: failed to dispatch mention notifications", err),
      );
    }

    return await this.serializeSinglePost(shared, viewer);
  }

  async getHomeFeed({
    viewer,
    page,
    limit,
  }: {
    viewer: ViewerActor;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<SerializedPost>> {
    const context = await postRepository.getViewerRelationshipContext(
      viewer.id,
    );
    const filter = this.buildVisiblePostsFilter(viewer.id, context);

    const result = await postRepository.paginatePosts({
      filter,
      page,
      limit,
      sort: { createdAt: -1 },
    });

    return {
      items: await this.serializePosts(result.items, viewer, context),
      pagination: result.pagination,
    };
  }

  async getExploreFeed({
    viewer,
    page,
    limit,
    sort = "latest",
    hashtag,
  }: {
    viewer: ViewerActor;
    page: number;
    limit: number;
    sort?: "latest" | "popular";
    hashtag?: string | undefined;
  }): Promise<PaginatedResult<SerializedPost>> {
    const context = await postRepository.getViewerRelationshipContext(
      viewer.id,
    );
    const excludedAuthors = Array.from(
      new Set([
        ...context.blockedIds.map(String),
        ...context.restrictedPublicAuthorIds.map(String),
      ]),
    ).map(toObjectId);

    const filter: QueryFilter<IPost> = {
      deletedAt: null,
      frozenAt: null,
      privacy: POST_PRIVACY_ENUM.PUBLIC,
      ...(excludedAuthors.length > 0
        ? { author: { $nin: excludedAuthors } }
        : {}),
      ...(hashtag
        ? { hashtags: hashtag.trim().replace(/^#+/, "").toLowerCase() }
        : {}),
    };

    const sortSpec: Record<string, SortOrder> =
      sort === "popular"
        ? { likesCount: -1, sharesCount: -1, commentsCount: -1, createdAt: -1 }
        : { createdAt: -1 };

    const result = await postRepository.paginatePosts({
      filter,
      page,
      limit,
      sort: sortSpec,
    });

    return {
      items: await this.serializePosts(result.items, viewer, context),
      pagination: result.pagination,
    };
  }

  async searchPosts({
    viewer,
    q,
    hashtag,
    authorId,
    page,
    limit,
  }: {
    viewer: ViewerActor;
    q?: string | undefined;
    hashtag?: string | undefined;
    authorId?: string | undefined;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<SerializedPost>> {
    const context = await postRepository.getViewerRelationshipContext(
      viewer.id,
    );
    const visibilityFilter = this.buildVisiblePostsFilter(viewer.id, context);
    const conditions: QueryFilter<IPost>[] = [visibilityFilter];

    if (q?.trim()) {
      conditions.push({
        content: { $regex: escapeRegex(q.trim()), $options: "i" },
      });
    }

    if (hashtag?.trim()) {
      conditions.push({
        hashtags: hashtag.trim().replace(/^#+/, "").toLowerCase(),
      });
    }

    if (authorId) {
      conditions.push({ author: toObjectId(authorId) });
    }

    const filter: QueryFilter<IPost> =
      conditions.length === 1 ? visibilityFilter : { $and: conditions };

    const result = await postRepository.paginatePosts({
      filter,
      page,
      limit,
      sort: { createdAt: -1 },
    });

    return {
      items: await this.serializePosts(result.items, viewer, context),
      pagination: result.pagination,
    };
  }

  async getHashtagPosts({
    viewer,
    tag,
    page,
    limit,
  }: {
    viewer: ViewerActor;
    tag: string;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<SerializedPost>> {
    const normalizedTag = tag.trim().replace(/^#+/, "").toLowerCase();

    if (!normalizedTag) {
      throw new BadRequestException("validation:required");
    }

    return await this.searchPosts({
      viewer,
      hashtag: normalizedTag,
      page,
      limit,
    });
  }

  async getMentionedPosts({
    viewer,
    page,
    limit,
  }: {
    viewer: ViewerActor;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<SerializedPost>> {
    const context = await postRepository.getViewerRelationshipContext(
      viewer.id,
    );
    const visibilityFilter = this.buildVisiblePostsFilter(viewer.id, context);

    const result = await postRepository.paginatePosts({
      filter: {
        $and: [visibilityFilter, { mentions: toObjectId(viewer.id) }],
      },
      page,
      limit,
      sort: { createdAt: -1 },
    });

    return {
      items: await this.serializePosts(result.items, viewer, context),
      pagination: result.pagination,
    };
  }

  async getSavedPosts({
    viewer,
    page,
    limit,
  }: {
    viewer: ViewerActor;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<SerializedPost>> {
    const context = await postRepository.getViewerRelationshipContext(
      viewer.id,
    );
    const visibilityFilter = this.buildVisiblePostsFilter(viewer.id, context);

    const result = await postRepository.paginatePosts({
      filter: {
        $and: [visibilityFilter, { savedBy: toObjectId(viewer.id) }],
      },
      page,
      limit,
      sort: { createdAt: -1 },
    });

    return {
      items: await this.serializePosts(result.items, viewer, context),
      pagination: result.pagination,
    };
  }

  async getArchivedPosts({
    viewer,
    page,
    limit,
    state = "all",
  }: {
    viewer: ViewerActor;
    page: number;
    limit: number;
    state?: "all" | "frozen" | "deleted";
  }): Promise<PaginatedResult<SerializedPost>> {
    const stateCondition: QueryFilter<IPost> =
      state === "frozen"
        ? { frozenAt: { $ne: null }, deletedAt: null }
        : state === "deleted"
          ? { deletedAt: { $ne: null } }
          : {
              $or: [
                { frozenAt: { $ne: null } },
                { deletedAt: { $ne: null } },
              ],
            };

    const result = await postRepository.paginatePosts({
      filter: {
        author: toObjectId(viewer.id),
        ...stateCondition,
      },
      page,
      limit,
      sort: { updatedAt: -1 },
    });

    return {
      items: await this.serializePosts(result.items, viewer),
      pagination: result.pagination,
    };
  }

  async getUserPosts({
    viewer,
    targetUserId,
    page,
    limit,
  }: {
    viewer: ViewerActor;
    targetUserId: string;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<SerializedPost>> {
    const targetUser = await postRepository.findUserById(targetUserId);

    if (
      !targetUser ||
      (targetUser.status !== ACCOUNT_STATUS_ENUM.ACTIVE &&
        viewer.role !== ROLE_ENUM.ADMIN &&
        viewer.id !== targetUserId)
    ) {
      throw new NotFoundException("user:user_not_found");
    }

    const isOwner = viewer.id === targetUserId;
    const isAdmin = viewer.role === ROLE_ENUM.ADMIN;
    let allowedPrivacies: POST_PRIVACY_ENUM[] = [
      POST_PRIVACY_ENUM.PUBLIC,
      POST_PRIVACY_ENUM.FOLLOWERS,
      POST_PRIVACY_ENUM.ONLY_ME,
    ];

    if (!isOwner && !isAdmin) {
      const relationship = await postRepository.getPairRelationship(
        viewer.id,
        targetUserId,
      );

      if (relationship?.status === FRIENDSHIP_STATUS_ENUM.BLOCKED) {
        throw new ForbiddenException("post:blocked_access");
      }

      const isFriend = relationship?.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED;

      if (targetUser.isPrivate && !isFriend) {
        throw new ForbiddenException("post:post_private");
      }

      allowedPrivacies = isFriend
        ? [POST_PRIVACY_ENUM.PUBLIC, POST_PRIVACY_ENUM.FOLLOWERS]
        : [POST_PRIVACY_ENUM.PUBLIC];
    }

    const result = await postRepository.paginatePosts({
      filter: {
        author: toObjectId(targetUserId),
        deletedAt: null,
        frozenAt: null,
        privacy: { $in: allowedPrivacies },
      },
      page,
      limit,
      sort: { isPinned: -1, createdAt: -1 },
    });

    return {
      items: await this.serializePosts(result.items, viewer),
      pagination: result.pagination,
    };
  }

  async getPostById({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<SerializedPost> {
    const post = await postRepository.findPostById(postId);

    if (!post) {
      throw new NotFoundException("post:not_found");
    }

    await this.assertCanViewPost(post, viewer);

    return await this.serializeSinglePost(post, viewer);
  }

  async updatePost({
    viewer,
    postId,
    content,
    privacy,
    mentions,
    allowComments,
    removeAttachmentKeys = [],
    files = [],
  }: UpdatePostInput): Promise<SerializedPost> {
    const post = await postRepository.findRawPostById(postId);

    if (!post || post.deletedAt) {
      throw new NotFoundException("post:not_found");
    }

    if (String(post.author) !== viewer.id) {
      throw new ForbiddenException("post:not_owner");
    }

    if (post.frozenAt) {
      throw new ForbiddenException("post:post_frozen");
    }

    const removeSet = new Set(removeAttachmentKeys);
    const removedAttachments = post.attachments.filter((item) =>
      removeSet.has(item.key),
    );
    const retainedAttachments = post.attachments.filter(
      (item) => !removeSet.has(item.key),
    );

    if (retainedAttachments.length + files.length > MAX_POST_ATTACHMENTS) {
      throw new BadRequestException("post:max_attachments");
    }

    const nextContent =
      content !== undefined ? content.trim() : (post.content ?? "");
    const nextHasAttachments = retainedAttachments.length + files.length > 0;
    const nextHasSharedPost = Boolean(post.sharedPost);

    if (!nextContent && !nextHasAttachments && !nextHasSharedPost) {
      throw new BadRequestException("post:empty_post");
    }

    const [validMentions, newlyStoredAttachments] = await Promise.all([
      mentions !== undefined
        ? postRepository.filterValidMentionIds(mentions, viewer.id)
        : Promise.resolve(null),
      storePostAttachments(files, viewer.id),
    ]);

    try {
      if (content !== undefined) {
        if (nextContent) {
          post.content = nextContent;
        } else {
          post.set("content", undefined);
          post.hashtags = [];
        }
      }

      if (privacy !== undefined) {
        post.privacy = privacy;
      }

      if (allowComments !== undefined) {
        post.allowComments = allowComments;
      }

      if (validMentions !== null) {
        post.mentions = validMentions;
      }

      if (removeSet.size > 0 || newlyStoredAttachments.length > 0) {
        post.attachments = [...retainedAttachments, ...newlyStoredAttachments];
        post.editedAt = new Date();
      }

      const updated = await postRepository.savePost(post);

      if (removedAttachments.length > 0) {
        await cleanupPostAttachments(removedAttachments);
      }

      return await this.serializeSinglePost(updated, viewer);
    } catch (error) {
      await cleanupPostAttachments(newlyStoredAttachments);
      throw error;
    }
  }

  async updatePrivacy({
    viewer,
    postId,
    privacy,
  }: {
    viewer: ViewerActor;
    postId: string;
    privacy: POST_PRIVACY_ENUM;
  }): Promise<SerializedPost> {
    const post = await postRepository.findRawPostById(postId);

    if (!post || post.deletedAt) {
      throw new NotFoundException("post:not_found");
    }

    if (String(post.author) !== viewer.id) {
      throw new ForbiddenException("post:not_owner");
    }

    if (post.frozenAt) {
      throw new ForbiddenException("post:post_frozen");
    }

    post.privacy = privacy;
    const saved = await postRepository.savePost(post);

    return await this.serializeSinglePost(saved, viewer);
  }

  async toggleComments({
    viewer,
    postId,
    allowComments,
  }: {
    viewer: ViewerActor;
    postId: string;
    allowComments?: boolean | undefined;
  }): Promise<{ post: SerializedPost; allowComments: boolean }> {
    const post = await postRepository.findRawPostById(postId);

    if (!post || post.deletedAt) {
      throw new NotFoundException("post:not_found");
    }

    if (String(post.author) !== viewer.id) {
      throw new ForbiddenException("post:not_owner");
    }

    if (post.frozenAt) {
      throw new ForbiddenException("post:post_frozen");
    }

    post.allowComments =
      allowComments !== undefined ? allowComments : !post.allowComments;
    const saved = await postRepository.savePost(post);

    return {
      post: await this.serializeSinglePost(saved, viewer),
      allowComments: saved.allowComments,
    };
  }

  async togglePin({
    viewer,
    postId,
    isPinned,
  }: {
    viewer: ViewerActor;
    postId: string;
    isPinned?: boolean | undefined;
  }): Promise<{ post: SerializedPost; isPinned: boolean }> {
    const post = await postRepository.findRawPostById(postId);

    if (!post || post.deletedAt) {
      throw new NotFoundException("post:not_found");
    }

    if (String(post.author) !== viewer.id) {
      throw new ForbiddenException("post:not_owner");
    }

    if (post.frozenAt) {
      throw new ForbiddenException("post:post_frozen");
    }

    post.isPinned = isPinned !== undefined ? isPinned : !post.isPinned;
    const saved = await postRepository.savePost(post);

    return {
      post: await this.serializeSinglePost(saved, viewer),
      isPinned: saved.isPinned,
    };
  }

  async likePost({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<{ liked: true; likesCount: number }> {
    const res = await reactionService.reactToPost({
      viewer,
      postId,
      type: REACTION_TYPE_ENUM.LIKE,
      toggleIfSame: false,
    });

    return { liked: true, likesCount: res.reactionsCount };
  }

  async unlikePost({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<{ liked: false; likesCount: number }> {
    const res = await reactionService.removePostReaction({
      viewer,
      postId,
    });

    return { liked: false, likesCount: res.reactionsCount };
  }

  async toggleLike({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<{ liked: boolean; likesCount: number }> {
    const existingMap = await reactionRepository.getViewerPostReactionsMap(
      [postId],
      viewer.id,
    );

    if (existingMap.has(postId)) {
      const removed = await reactionService.removePostReaction({
        viewer,
        postId,
      });

      return { liked: false, likesCount: removed.reactionsCount };
    }

    const added = await reactionService.reactToPost({
      viewer,
      postId,
      type: REACTION_TYPE_ENUM.LIKE,
      toggleIfSame: false,
    });

    return { liked: true, likesCount: added.reactionsCount };
  }

  async getPostLikes({
    viewer,
    postId,
    page,
    limit,
  }: {
    viewer: ViewerActor;
    postId: string;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<unknown>> {
    const post = await postRepository.findPostById(postId);

    if (!post) {
      throw new NotFoundException("post:not_found");
    }

    await this.assertCanViewPost(post, viewer);

    return await postRepository.listPostLikers({ postId, page, limit });
  }

  async savePost({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<{ saved: true }> {
    const post = await postRepository.findPostById(postId);

    if (!post) {
      throw new NotFoundException("post:not_found");
    }

    await this.assertCanViewPost(post, viewer);
    await postRepository.addBookmark(postId, viewer.id);

    return { saved: true };
  }

  async unsavePost({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<{ saved: false }> {
    const post = await postRepository.findRawPostById(postId);

    if (!post) {
      throw new NotFoundException("post:not_found");
    }

    await postRepository.removeBookmark(postId, viewer.id);

    return { saved: false };
  }

  async toggleSave({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<{ saved: boolean }> {
    const post = await postRepository.findPostById(postId);

    if (!post) {
      throw new NotFoundException("post:not_found");
    }

    const alreadySaved = await postRepository.hasUserSaved(postId, viewer.id);

    if (alreadySaved) {
      await postRepository.removeBookmark(postId, viewer.id);
      return { saved: false };
    }

    await this.assertCanViewPost(post, viewer);
    await postRepository.addBookmark(postId, viewer.id);

    return { saved: true };
  }

  async freezePost({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<SerializedPost> {
    const post = await postRepository.findRawPostById(postId);

    if (!post || post.deletedAt) {
      throw new NotFoundException("post:not_found");
    }

    const isOwner = String(post.author) === viewer.id;
    const isAdmin = viewer.role === ROLE_ENUM.ADMIN;

    if (!isOwner && !isAdmin) {
      throw new ForbiddenException("post:not_owner");
    }

    if (!post.frozenAt) {
      post.frozenAt = new Date();
      post.frozenBy = toObjectId(viewer.id);
      await postRepository.savePost(post);
    }

    const populated = await postRepository.findPostById(postId);

    return await this.serializeSinglePost(populated ?? post, viewer);
  }

  async unfreezePost({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<SerializedPost> {
    const post = await postRepository.findRawPostById(postId);

    if (!post || post.deletedAt) {
      throw new NotFoundException("post:not_found");
    }

    const authorId = String(post.author);
    const isOwner = authorId === viewer.id;
    const isAdmin = viewer.role === ROLE_ENUM.ADMIN;

    if (!isOwner && !isAdmin) {
      throw new ForbiddenException("post:not_owner");
    }

    if (
      post.frozenBy &&
      String(post.frozenBy) !== authorId &&
      !isAdmin
    ) {
      throw new ForbiddenException("errors:forbidden");
    }

    if (post.frozenAt) {
      post.set("frozenAt", undefined);
      post.set("frozenBy", undefined);
      await postRepository.savePost(post);
    }

    const populated = await postRepository.findPostById(postId);

    return await this.serializeSinglePost(populated ?? post, viewer);
  }

  async softDeletePost({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<{ id: string; deletedAt: Date }> {
    const post = await postRepository.findRawPostById(postId);

    if (!post) {
      throw new NotFoundException("post:not_found");
    }

    if (post.deletedAt) {
      throw new BadRequestException("post:already_deleted");
    }

    const authorId = String(post.author);
    const isOwner = authorId === viewer.id;
    const isAdmin = viewer.role === ROLE_ENUM.ADMIN;

    if (!isOwner && !isAdmin) {
      throw new ForbiddenException("post:not_owner");
    }

    const deletedAt = new Date();
    post.deletedAt = deletedAt;
    post.deletedBy = toObjectId(viewer.id);
    post.isPinned = false;

    await post.save();

    await Promise.all([
      postRepository.adjustUserPostsCount(authorId, -1),
      post.sharedPost
        ? postRepository.adjustSharesCount(post.sharedPost, -1)
        : Promise.resolve(),
    ]);

    return { id: post.id, deletedAt };
  }

  async restorePost({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<SerializedPost> {
    const post = await postRepository.findRawPostById(postId);

    if (!post) {
      throw new NotFoundException("post:not_found");
    }

    if (!post.deletedAt) {
      throw new BadRequestException("post:not_deleted");
    }

    const authorId = String(post.author);
    const isOwner = authorId === viewer.id;
    const isAdmin = viewer.role === ROLE_ENUM.ADMIN;

    if (!isOwner && !isAdmin) {
      throw new ForbiddenException("post:not_owner");
    }

    if (
      post.deletedBy &&
      String(post.deletedBy) !== authorId &&
      !isAdmin
    ) {
      throw new ForbiddenException("errors:forbidden");
    }

    post.set("deletedAt", undefined);
    post.set("deletedBy", undefined);

    const saved = await postRepository.savePost(post);

    await Promise.all([
      postRepository.adjustUserPostsCount(authorId, 1),
      post.sharedPost
        ? postRepository.adjustSharesCount(post.sharedPost, 1)
        : Promise.resolve(),
    ]);

    return await this.serializeSinglePost(saved, viewer);
  }

  async permanentDeletePost({
    viewer,
    postId,
  }: {
    viewer: ViewerActor;
    postId: string;
  }): Promise<{ id: string }> {
    const post = await postRepository.findRawPostById(postId);

    if (!post) {
      throw new NotFoundException("post:not_found");
    }

    const authorId = String(post.author);
    const isOwner = authorId === viewer.id;
    const isAdmin = viewer.role === ROLE_ENUM.ADMIN;

    if (!isOwner && !isAdmin) {
      throw new ForbiddenException("post:not_owner");
    }

    const wasActive = !post.deletedAt;
    const attachments = [...post.attachments];
    const sharedPostId = post.sharedPost;

    await postRepository.hardDeletePostById(postId);

    await Promise.all([
      cleanupPostAttachments(attachments),
      reactionRepository.deleteTargetReactions({ targetId: postId }),
      commentRepository.deleteCommentsByPostId(postId),
      wasActive
        ? postRepository.adjustUserPostsCount(authorId, -1)
        : Promise.resolve(),
      wasActive && sharedPostId
        ? postRepository.adjustSharesCount(sharedPostId, -1)
        : Promise.resolve(),
    ]);

    return { id: postId };
  }
}

export const postService = new PostService();
