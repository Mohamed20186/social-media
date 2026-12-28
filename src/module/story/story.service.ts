import { randomUUID } from "node:crypto";
import { mkdirSync, promises as fileSystem } from "node:fs";
import { resolve } from "node:path";
import mongoose, { type QueryFilter } from "mongoose";
import {
  ACCOUNT_STATUS_ENUM,
  FRIENDSHIP_STATUS_ENUM,
  POST_PRIVACY_ENUM,
  STORAGE_APPROACH_ENUM,
} from "../../common/enum";
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "../../common/exceptions/appException";
import type {
  IStory,
  IStoryDocument,
  IStoryMedia,
  StoryType,
} from "../../common/interface";
import {
  FILE_TYPES,
  UPLOAD_URL_PREFIX,
  publicUrlOf,
  removeUploadedFile,
  type UploadedFile,
} from "../../common/middleware/upload.middleware";
import {
  deleteFile,
  s3PublicUrl,
  uploadFile,
} from "../../common/service/cloud.service";
import {
  AWS_ACCESS_KEY_ID,
  AWS_REGION,
  AWS_S3_BUCKET_NAME,
  AWS_SECRET_ACCESS_KEY,
  UPLOAD_DIR,
} from "../../config";
import { STORY_TTL_MS } from "../../database/model/story.model";
import type { PaginatedResult } from "../../repository/post.repository";
import { storyRepository } from "../../repository/story.repository";

const STORY_IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
};

export interface CreateStoryInput {
  viewerId: string;
  type?: StoryType | undefined;
  content?: string | undefined;
  backgroundColor?: string | undefined;
  privacy?: POST_PRIVACY_ENUM | undefined;
  mentions?: string[] | undefined;
  file?: UploadedFile | undefined;
}

export interface SerializedStory extends Record<string, unknown> {
  isOwner: boolean;
  isViewed: boolean;
}

export interface StoryTrayGroup {
  author: Record<string, unknown>;
  storyCount: number;
  latestStoryAt: Date;
  hasUnseen: boolean;
  stories: SerializedStory[];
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

const extractRefId = (field: unknown): string => {
  if (typeof field === "object" && field !== null && "_id" in field) {
    return String((field as { _id: unknown })._id);
  }

  return String(field);
};

const storeStoryImage = async (
  file: UploadedFile,
  userId: string,
): Promise<IStoryMedia> => {
  const mimeType = file.detectedMimeType ?? file.mimetype;

  if (!(FILE_TYPES.images as readonly string[]).includes(mimeType)) {
    throw new BadRequestException("upload:invalid_type");
  }

  if (isS3Configured()) {
    const key = await uploadFile({
      file,
      folder: `stories/${userId}`,
      storageApproach: STORAGE_APPROACH_ENUM.memory,
    });

    return {
      key,
      url: s3PublicUrl(key),
      mimeType,
      size: file.size,
    };
  }

  if (file.path) {
    const url = publicUrlOf(file);

    return {
      key: url,
      url,
      mimeType,
      size: file.size,
    };
  }

  if (!file.buffer) {
    throw new BadRequestException("upload:no_file");
  }

  const targetDir = resolve(UPLOAD_DIR, "stories", userId);
  mkdirSync(targetDir, { recursive: true });

  const ext = STORY_IMAGE_EXTENSIONS[mimeType] ?? ".jpg";
  const diskPath = resolve(targetDir, `${randomUUID()}${ext}`);
  await fileSystem.writeFile(diskPath, file.buffer);
  const url = publicUrlOf({ path: diskPath });

  return {
    key: url,
    url,
    mimeType,
    size: file.size,
  };
};

const cleanupStoryMedia = async (media?: IStoryMedia): Promise<void> => {
  if (!media?.key) {
    return;
  }

  if (media.key.startsWith(`${UPLOAD_URL_PREFIX}/`)) {
    await removeUploadedFile(media.key);
    return;
  }

  if (media.url?.startsWith(`${UPLOAD_URL_PREFIX}/`)) {
    await removeUploadedFile(media.url);
    return;
  }

  if (isS3Configured()) {
    await deleteFile({ key: media.key });
  }
};

export class StoryService {
  private serializeStory(
    story: IStoryDocument,
    viewerId: string,
    seenIds: Set<string>,
  ): SerializedStory {
    const plain = story.toJSON() as unknown as Record<string, unknown>;
    const authorId = extractRefId(story.author);
    const isOwner = authorId === viewerId;

    return {
      ...plain,
      isOwner,
      isViewed: isOwner ? true : seenIds.has(String(story._id)),
    };
  }

  private async serializeStoriesForViewer(
    stories: IStoryDocument[],
    viewerId: string,
  ): Promise<SerializedStory[]> {
    if (stories.length === 0) {
      return [];
    }

    const nonOwnedIds = stories
      .filter((story) => extractRefId(story.author) !== viewerId)
      .map((story) => story._id);

    const seenIds = await storyRepository.getSeenStoryIds(
      nonOwnedIds,
      viewerId,
    );

    return stories.map((story) =>
      this.serializeStory(story, viewerId, seenIds),
    );
  }

  private async assertCanViewStory(
    story: IStoryDocument,
    viewerId: string,
    now: Date = new Date(),
  ): Promise<void> {
    if (story.deletedAt || story.expiresAt.getTime() <= now.getTime()) {
      throw new NotFoundException("story:not_found");
    }

    const authorId = extractRefId(story.author);

    if (authorId === viewerId) {
      return;
    }

    if (story.privacy === POST_PRIVACY_ENUM.ONLY_ME) {
      throw new ForbiddenException("story:story_private");
    }

    const [authorState, relationship] = await Promise.all([
      storyRepository.findAuthorPrivacyState(authorId),
      storyRepository.getPairRelationship(viewerId, authorId),
    ]);

    if (!authorState || authorState.status !== ACCOUNT_STATUS_ENUM.ACTIVE) {
      throw new NotFoundException("story:not_found");
    }

    if (relationship?.status === FRIENDSHIP_STATUS_ENUM.BLOCKED) {
      throw new ForbiddenException("story:blocked_access");
    }

    const isFriend = relationship?.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED;

    if (
      (story.privacy === POST_PRIVACY_ENUM.FOLLOWERS ||
        authorState.isPrivate) &&
      !isFriend
    ) {
      throw new ForbiddenException("story:story_private");
    }
  }

  async createStory({
    viewerId,
    type,
    content,
    backgroundColor,
    privacy = POST_PRIVACY_ENUM.PUBLIC,
    mentions = [],
    file,
  }: CreateStoryInput): Promise<SerializedStory> {
    const trimmedContent = content?.trim();

    if (!trimmedContent && !file) {
      throw new BadRequestException("story:empty_story");
    }

    if (type === "image" && !file) {
      throw new BadRequestException("story:media_required");
    }

    if (type === "text" && file) {
      throw new BadRequestException("story:type_mismatch");
    }

    const resolvedType: StoryType = file ? "image" : "text";

    const [validMentions, uploadedMedia] = await Promise.all([
      storyRepository.filterValidMentionIds(mentions, viewerId),
      file ? storeStoryImage(file, viewerId) : Promise.resolve(undefined),
    ]);

    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + STORY_TTL_MS);

    try {
      const created = await storyRepository.createStory({
        author: toObjectId(viewerId),
        type: resolvedType,
        ...(trimmedContent ? { content: trimmedContent } : {}),
        ...(uploadedMedia ? { media: uploadedMedia } : {}),
        ...(backgroundColor ? { backgroundColor } : {}),
        privacy,
        mentions: validMentions,
        createdAt,
        expiresAt,
      });

      return this.serializeStory(created, viewerId, new Set<string>());
    } catch (error) {
      if (uploadedMedia) {
        await cleanupStoryMedia(uploadedMedia).catch((cleanupError) =>
          console.error(
            "story: failed to clean up media after create error",
            cleanupError,
          ),
        );
      }

      throw error;
    }
  }

  async getStoryTray(viewerId: string): Promise<StoryTrayGroup[]> {
    const now = new Date();
    const context = await storyRepository.getStoryVisibilityContext(viewerId);
    const viewerObjectId = toObjectId(viewerId);

    const publicExcludedAuthors = Array.from(
      new Set([
        ...context.blockedIds.map(String),
        ...context.restrictedPublicAuthorIds.map(String),
      ]),
    ).map(toObjectId);

    const branches: QueryFilter<IStory>[] = [
      { author: viewerObjectId },
      {
        privacy: POST_PRIVACY_ENUM.PUBLIC,
        ...(publicExcludedAuthors.length > 0
          ? { author: { $nin: publicExcludedAuthors } }
          : {}),
      },
    ];

    if (context.activeFriendIds.length > 0) {
      branches.push({
        author: { $in: context.activeFriendIds },
        privacy: {
          $in: [POST_PRIVACY_ENUM.PUBLIC, POST_PRIVACY_ENUM.FOLLOWERS],
        },
      });
    }

    const filter: QueryFilter<IStory> = {
      ...(context.blockedIds.length > 0
        ? { author: { $nin: context.blockedIds } }
        : {}),
      $or: branches,
    };

    const activeStories = await storyRepository.findActiveStories(filter, now);

    if (activeStories.length === 0) {
      return [];
    }

    const nonOwnedIds = activeStories
      .filter((story) => extractRefId(story.author) !== viewerId)
      .map((story) => story._id);

    const seenIds = await storyRepository.getSeenStoryIds(
      nonOwnedIds,
      viewerId,
    );

    const groupsMap = new Map<
      string,
      {
        author: Record<string, unknown>;
        latestStoryAt: Date;
        hasUnseen: boolean;
        stories: SerializedStory[];
      }
    >();

    for (const doc of activeStories) {
      const serialized = this.serializeStory(doc, viewerId, seenIds);
      const authorId = extractRefId(doc.author);
      const authorObj =
        typeof serialized.author === "object" && serialized.author !== null
          ? (serialized.author as Record<string, unknown>)
          : { _id: authorId, id: authorId };

      const existingGroup = groupsMap.get(authorId);

      if (!existingGroup) {
        groupsMap.set(authorId, {
          author: authorObj,
          latestStoryAt: doc.createdAt,
          hasUnseen: !serialized.isViewed,
          stories: [serialized],
        });
      } else {
        existingGroup.stories.push(serialized);

        if (
          doc.createdAt.getTime() > existingGroup.latestStoryAt.getTime()
        ) {
          existingGroup.latestStoryAt = doc.createdAt;
        }

        if (!serialized.isViewed) {
          existingGroup.hasUnseen = true;
        }
      }
    }

    return Array.from(groupsMap.values())
      .map((group) => ({
        author: group.author,
        storyCount: group.stories.length,
        latestStoryAt: group.latestStoryAt,
        hasUnseen: group.hasUnseen,
        stories: group.stories,
      }))
      .sort((first, second) => {
        if (first.hasUnseen !== second.hasUnseen) {
          return first.hasUnseen ? -1 : 1;
        }

        return (
          second.latestStoryAt.getTime() - first.latestStoryAt.getTime()
        );
      });
  }

  async getMyStories(viewerId: string): Promise<SerializedStory[]> {
    const now = new Date();
    const stories = await storyRepository.findActiveStories(
      { author: toObjectId(viewerId) },
      now,
    );

    return stories.map((story) =>
      this.serializeStory(story, viewerId, new Set<string>()),
    );
  }

  async getUserStories({
    viewerId,
    targetUserId,
  }: {
    viewerId: string;
    targetUserId: string;
  }): Promise<SerializedStory[]> {
    if (viewerId === targetUserId) {
      return await this.getMyStories(viewerId);
    }

    const now = new Date();
    const [authorState, relationship] = await Promise.all([
      storyRepository.findAuthorPrivacyState(targetUserId),
      storyRepository.getPairRelationship(viewerId, targetUserId),
    ]);

    if (!authorState || authorState.status !== ACCOUNT_STATUS_ENUM.ACTIVE) {
      throw new NotFoundException("user:user_not_found");
    }

    if (relationship?.status === FRIENDSHIP_STATUS_ENUM.BLOCKED) {
      throw new ForbiddenException("story:blocked_access");
    }

    const isFriend = relationship?.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED;

    if (authorState.isPrivate && !isFriend) {
      throw new ForbiddenException("story:story_private");
    }

    const allowedPrivacies: POST_PRIVACY_ENUM[] = isFriend
      ? [POST_PRIVACY_ENUM.PUBLIC, POST_PRIVACY_ENUM.FOLLOWERS]
      : [POST_PRIVACY_ENUM.PUBLIC];

    const stories = await storyRepository.findActiveStories(
      {
        author: toObjectId(targetUserId),
        privacy: { $in: allowedPrivacies },
      },
      now,
    );

    return await this.serializeStoriesForViewer(stories, viewerId);
  }

  async getStoryById({
    viewerId,
    storyId,
  }: {
    viewerId: string;
    storyId: string;
  }): Promise<SerializedStory> {
    const now = new Date();
    const story = await storyRepository.findActiveStoryById(storyId, now);

    if (!story) {
      throw new NotFoundException("story:not_found");
    }

    await this.assertCanViewStory(story, viewerId, now);

    const authorId = extractRefId(story.author);
    const seenIds =
      authorId === viewerId
        ? new Set<string>()
        : (await storyRepository.hasViewerSeenStory(storyId, viewerId))
          ? new Set<string>([String(story._id)])
          : new Set<string>();

    return this.serializeStory(story, viewerId, seenIds);
  }

  async recordStoryView({
    viewerId,
    storyId,
  }: {
    viewerId: string;
    storyId: string;
  }): Promise<{
    storyId: string;
    viewed: boolean;
    newlyRecorded: boolean;
    isOwner: boolean;
    viewsCount: number;
  }> {
    const now = new Date();
    const story = await storyRepository.findActiveStoryById(storyId, now);

    if (!story) {
      throw new NotFoundException("story:not_found");
    }

    await this.assertCanViewStory(story, viewerId, now);

    const authorId = extractRefId(story.author);

    if (authorId === viewerId) {
      return {
        storyId: story.id,
        viewed: false,
        newlyRecorded: false,
        isOwner: true,
        viewsCount: story.viewsCount,
      };
    }

    const { newlyRecorded, viewsCount } =
      await storyRepository.recordStoryViewOnce({
        storyId,
        viewerId,
      });

    return {
      storyId: story.id,
      viewed: true,
      newlyRecorded,
      isOwner: false,
      viewsCount,
    };
  }

  async listStoryViewers({
    viewerId,
    storyId,
    page,
    limit,
  }: {
    viewerId: string;
    storyId: string;
    page: number;
    limit: number;
  }): Promise<
    PaginatedResult<Record<string, unknown>> & { viewsCount: number }
  > {
    const now = new Date();
    const story = await storyRepository.findActiveStoryById(storyId, now);

    if (!story) {
      throw new NotFoundException("story:not_found");
    }

    if (extractRefId(story.author) !== viewerId) {
      throw new ForbiddenException("story:not_owner");
    }

    const viewers = await storyRepository.listStoryViewers({
      storyId,
      page,
      limit,
    });

    return {
      ...viewers,
      viewsCount: story.viewsCount,
    };
  }

  async deleteStory({
    viewerId,
    storyId,
  }: {
    viewerId: string;
    storyId: string;
  }): Promise<{ id: string; deletedAt: Date }> {
    const story = await storyRepository.findRawStoryById(storyId);

    if (!story) {
      throw new NotFoundException("story:not_found");
    }

    if (String(story.author) !== viewerId) {
      throw new ForbiddenException("story:not_owner");
    }

    if (story.deletedAt) {
      throw new BadRequestException("story:already_deleted");
    }

    const deleted = await storyRepository.softDeleteStoryOnce({
      storyId,
      deletedById: viewerId,
    });

    if (!deleted || !deleted.deletedAt) {
      throw new BadRequestException("story:already_deleted");
    }

    if (deleted.media) {
      try {
        await cleanupStoryMedia(deleted.media);
      } catch (cleanupError) {
        console.error(
          "story: media cleanup failed after soft deletion",
          cleanupError,
        );
      }
    }

    return {
      id: deleted.id,
      deletedAt: deleted.deletedAt,
    };
  }
}

export const storyService = new StoryService();
