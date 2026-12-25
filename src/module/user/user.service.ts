import { randomUUID } from "node:crypto";
import { mkdirSync, promises as fileSystem } from "node:fs";
import { resolve } from "node:path";
import mongoose, { mongo } from "mongoose";
import {
  ACCOUNT_STATUS_ENUM,
  FRIENDSHIP_STATUS_ENUM,
  GENDER_ENUM,
  LANG_ENUM,
  ROLE_ENUM,
  STORAGE_APPROACH_ENUM,
} from "../../common/enum";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "../../common/exceptions/appException";
import type { IFriendship, IUserDocument } from "../../common/interface";
import {
  UPLOAD_URL_PREFIX,
  publicUrlOf,
  removeUploadedFile,
  type UploadedFile,
} from "../../common/middleware/upload.middleware";
import { comparePassword } from "../../common/security/hash";
import {
  deleteFile,
  s3PublicUrl,
  uploadFile,
} from "../../common/service/cloud.service";
import {
  notifyFriendAccepted,
  notifyFriendRequest,
  notifyNewFollower,
} from "../../common/service/notification.service";
import {
  AWS_ACCESS_KEY_ID,
  AWS_REGION,
  AWS_S3_BUCKET_NAME,
  AWS_SECRET_ACCESS_KEY,
  UPLOAD_DIR,
} from "../../config";
import type { PaginatedResult } from "../../repository/post.repository";
import { userRepository } from "../../repository/user.repository";

const LOCAL_IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

export interface UserActor {
  id: string;
  role: ROLE_ENUM;
}

export interface UploadUserMediaParams {
  userId: string;
  file?: UploadedFile | undefined;
  image?: string | undefined;
}

export interface UpdateProfileInput {
  firstName?: string | undefined;
  lastName?: string | undefined;
  username?: string | undefined;
  phone?: string | null | undefined;
  gender?: GENDER_ENUM | undefined;
  preferredLanguage?: LANG_ENUM | undefined;
  bio?: string | undefined;
  location?: string | null | undefined;
  website?: string | null | undefined;
  dateOfBirth?: string | null | undefined;
  interests?: string[] | undefined;
  isPrivate?: boolean | undefined;
}

export interface RelationshipSummary {
  isSelf: boolean;
  isFriend: boolean;
  isPendingOutgoing: boolean;
  isPendingIncoming: boolean;
  isBlockedByViewer: boolean;
}

const isS3Configured = (): boolean =>
  Boolean(
    AWS_REGION?.trim() &&
      AWS_ACCESS_KEY_ID?.trim() &&
      AWS_SECRET_ACCESS_KEY?.trim() &&
      AWS_S3_BUCKET_NAME?.trim(),
  );

const isDuplicateKeyError = (error: unknown): error is mongo.MongoServerError =>
  error instanceof mongo.MongoServerError && error.code === 11000;

const storeSingleUserImage = async (
  file: UploadedFile,
  subFolder: string,
): Promise<string> => {
  if (isS3Configured()) {
    const key = await uploadFile({
      file,
      folder: subFolder,
      storageApproach: STORAGE_APPROACH_ENUM.memory,
    });

    return s3PublicUrl(key);
  }

  if (file.path) {
    return publicUrlOf(file);
  }

  if (!file.buffer) {
    throw new BadRequestException("upload:no_file");
  }

  const targetDir = resolve(UPLOAD_DIR, subFolder);
  mkdirSync(targetDir, { recursive: true });
  const mimeType = file.detectedMimeType ?? file.mimetype;
  const ext = LOCAL_IMAGE_EXTENSIONS[mimeType] ?? ".jpg";
  const diskPath = resolve(targetDir, `${randomUUID()}${ext}`);
  await fileSystem.writeFile(diskPath, file.buffer);

  return publicUrlOf({ path: diskPath });
};

const removeStoredUserImage = async (urlOrKey: string): Promise<void> => {
  if (!urlOrKey) {
    return;
  }

  if (urlOrKey.startsWith(`${UPLOAD_URL_PREFIX}/`)) {
    await removeUploadedFile(urlOrKey);
    return;
  }

  if (isS3Configured()) {
    await deleteFile({ key: urlOrKey }).catch((): void => undefined);
  }
};

const buildRelationshipSummary = (
  viewerId: string,
  targetUserId: string,
  friendship: IFriendship | null | undefined,
): RelationshipSummary => {
  if (viewerId === targetUserId) {
    return {
      isSelf: true,
      isFriend: false,
      isPendingOutgoing: false,
      isPendingIncoming: false,
      isBlockedByViewer: false,
    };
  }

  if (!friendship) {
    return {
      isSelf: false,
      isFriend: false,
      isPendingOutgoing: false,
      isPendingIncoming: false,
      isBlockedByViewer: false,
    };
  }

  const isRequester = String(friendship.requester) === viewerId;

  return {
    isSelf: false,
    isFriend: friendship.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED,
    isPendingOutgoing:
      friendship.status === FRIENDSHIP_STATUS_ENUM.PENDING && isRequester,
    isPendingIncoming:
      friendship.status === FRIENDSHIP_STATUS_ENUM.PENDING && !isRequester,
    isBlockedByViewer:
      friendship.status === FRIENDSHIP_STATUS_ENUM.BLOCKED &&
      String(friendship.actionBy) === viewerId,
  };
};

const sanitizePublicProfile = (
  user: IUserDocument,
  viewer: UserActor,
  relationship: RelationshipSummary,
): Record<string, unknown> => {
  const plain = user.toJSON() as unknown as Record<string, unknown>;
  const isOwnerOrAdmin =
    relationship.isSelf || viewer.role === ROLE_ENUM.ADMIN;

  if (isOwnerOrAdmin) {
    delete plain.tokenVersion;
    return {
      ...plain,
      relationship,
    };
  }

  const basePublic: Record<string, unknown> = {
    _id: plain._id,
    id: plain.id,
    firstName: plain.firstName,
    lastName: plain.lastName,
    userName: plain.userName,
    username: plain.username,
    bio: plain.bio ?? "",
    image: plain.image ?? null,
    coverImage: plain.coverImage ?? null,
    isPrivate: Boolean(plain.isPrivate),
    isBlueVerified: Boolean(plain.isBlueVerified),
    followersCount: plain.followersCount ?? 0,
    followingCount: plain.followingCount ?? 0,
    postsCount: plain.postsCount ?? 0,
    createdAt: plain.createdAt,
    relationship,
  };

  if (!user.isPrivate || relationship.isFriend) {
    basePublic.location = plain.location ?? null;
    basePublic.website = plain.website ?? null;
    basePublic.interests = plain.interests ?? [];
  }

  return basePublic;
};

export class UserService {
  async getMyProfile(userId: string): Promise<Record<string, unknown>> {
    const user = await userRepository.findUserById({ userId });

    if (!user) {
      throw new NotFoundException("user:user_not_found");
    }

    const plain = user.toJSON() as unknown as Record<string, unknown>;
    delete plain.tokenVersion;

    return plain;
  }

  async updateProfile(
    userId: string,
    input: UpdateProfileInput,
  ): Promise<{ user: Record<string, unknown>; autoAcceptedRequests: number }> {
    const current = await userRepository.findUserById({ userId });

    if (!current) {
      throw new NotFoundException("user:user_not_found");
    }

    const setFields: Record<string, unknown> = {
      lastActiveAt: new Date(),
    };
    const unsetFields: string[] = [];

    if (input.firstName !== undefined) {
      setFields.firstName = input.firstName;
    }

    if (input.lastName !== undefined) {
      setFields.lastName = input.lastName;
    }

    if (input.username !== undefined) {
      setFields.username = input.username.trim().toLowerCase();
    }

    if (input.phone !== undefined) {
      if (input.phone === null || input.phone === "") {
        unsetFields.push("phone");
      } else {
        setFields.phone = input.phone;
      }
    }

    if (input.gender !== undefined) {
      setFields.gender = input.gender;
    }

    if (input.preferredLanguage !== undefined) {
      setFields.preferredLanguage = input.preferredLanguage;
    }

    if (input.bio !== undefined) {
      setFields.bio = input.bio;
    }

    if (input.location !== undefined) {
      if (input.location === null || input.location === "") {
        unsetFields.push("location");
      } else {
        setFields.location = input.location;
      }
    }

    if (input.website !== undefined) {
      if (input.website === null || input.website === "") {
        unsetFields.push("website");
      } else {
        setFields.website = input.website;
      }
    }

    if (input.dateOfBirth !== undefined) {
      if (input.dateOfBirth === null || input.dateOfBirth === "") {
        unsetFields.push("dateOfBirth");
      } else {
        setFields.dateOfBirth = new Date(input.dateOfBirth);
      }
    }

    if (input.interests !== undefined) {
      setFields.interests = Array.from(new Set(input.interests));
    }

    if (input.isPrivate !== undefined) {
      setFields.isPrivate = input.isPrivate;
    }

    let updated: IUserDocument | null;

    try {
      updated = await userRepository.updateUserFields({
        userId,
        setFields,
        unsetFields,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException("user:userName_taken");
      }

      throw error;
    }

    if (!updated) {
      throw new NotFoundException("user:user_not_found");
    }

    let autoAcceptedRequests = 0;

    if (current.isPrivate && input.isPrivate === false) {
      autoAcceptedRequests =
        await userRepository.autoAcceptIncomingRequests(userId);
    }

    const refreshed =
      autoAcceptedRequests > 0
        ? ((await userRepository.findUserById({ userId })) ?? updated)
        : updated;

    const plain = refreshed.toJSON() as unknown as Record<string, unknown>;
    delete plain.tokenVersion;

    return { user: plain, autoAcceptedRequests };
  }

  async updatePrivacy({
    userId,
    isPrivate,
    autoAcceptPending = true,
  }: {
    userId: string;
    isPrivate?: boolean | undefined;
    autoAcceptPending?: boolean | undefined;
  }): Promise<{ isPrivate: boolean; autoAcceptedRequests: number }> {
    const current = await userRepository.findUserById({ userId });

    if (!current) {
      throw new NotFoundException("user:user_not_found");
    }

    const nextPrivacy = isPrivate !== undefined ? isPrivate : !current.isPrivate;

    await userRepository.updateUserFields({
      userId,
      setFields: { isPrivate: nextPrivacy },
    });

    let autoAcceptedRequests = 0;

    if (current.isPrivate && !nextPrivacy && autoAcceptPending) {
      autoAcceptedRequests =
        await userRepository.autoAcceptIncomingRequests(userId);
    }

    return { isPrivate: nextPrivacy, autoAcceptedRequests };
  }

  async updateLanguage({
    userId,
    preferredLanguage,
  }: {
    userId: string;
    preferredLanguage: LANG_ENUM;
  }): Promise<{ preferredLanguage: LANG_ENUM }> {
    const updated = await userRepository.updateUserFields({
      userId,
      setFields: { preferredLanguage },
    });

    if (!updated) {
      throw new NotFoundException("user:user_not_found");
    }

    return { preferredLanguage };
  }

  async uploadImage({
    userId,
    file,
    image,
  }: UploadUserMediaParams): Promise<IUserDocument> {
    const current = await userRepository.findUserById({ userId });

    const storedUrl = file
      ? await storeSingleUserImage(file, `users/${userId}`)
      : image;

    if (!storedUrl) {
      throw new BadRequestException("upload:no_file");
    }

    if (!current) {
      await removeStoredUserImage(storedUrl);
      throw new NotFoundException("user:user_not_found");
    }

    let updated: IUserDocument | null;

    try {
      updated = await userRepository.updateImage({ userId, image: storedUrl });
    } catch (error) {
      await removeStoredUserImage(storedUrl);
      throw error;
    }

    if (!updated) {
      await removeStoredUserImage(storedUrl);
      throw new NotFoundException("user:user_not_found");
    }

    if (current.image && current.image !== storedUrl) {
      await removeStoredUserImage(current.image);
    }

    return updated;
  }

  async removeImage(userId: string): Promise<IUserDocument> {
    const current = await userRepository.findUserById({ userId });

    if (!current) {
      throw new NotFoundException("user:user_not_found");
    }

    const updated = await userRepository.clearImage({ userId });

    if (!updated) {
      throw new NotFoundException("user:user_not_found");
    }

    if (current.image) {
      await removeStoredUserImage(current.image);
    }

    return updated;
  }

  async uploadCoverImage({
    userId,
    file,
  }: {
    userId: string;
    file: UploadedFile;
  }): Promise<IUserDocument> {
    const current = await userRepository.findUserById({ userId });
    const storedUrl = await storeSingleUserImage(file, `users/${userId}/covers`);

    if (!current) {
      await removeStoredUserImage(storedUrl);
      throw new NotFoundException("user:user_not_found");
    }

    let updated: IUserDocument | null;

    try {
      updated = await userRepository.updateCoverImage({
        userId,
        coverImage: storedUrl,
      });
    } catch (error) {
      await removeStoredUserImage(storedUrl);
      throw error;
    }

    if (!updated) {
      await removeStoredUserImage(storedUrl);
      throw new NotFoundException("user:user_not_found");
    }

    if (current.coverImage && current.coverImage !== storedUrl) {
      await removeStoredUserImage(current.coverImage);
    }

    return updated;
  }

  async removeCoverImage(userId: string): Promise<IUserDocument> {
    const current = await userRepository.findUserById({ userId });

    if (!current) {
      throw new NotFoundException("user:user_not_found");
    }

    const updated = await userRepository.clearCoverImage({ userId });

    if (!updated) {
      throw new NotFoundException("user:user_not_found");
    }

    if (current.coverImage) {
      await removeStoredUserImage(current.coverImage);
    }

    return updated;
  }

  async deactivateAccount(userId: string): Promise<void> {
    const updated = await userRepository.updateAccountStatus({
      userId,
      status: ACCOUNT_STATUS_ENUM.DEACTIVATED,
      bumpTokenVersion: true,
    });

    if (!updated) {
      throw new NotFoundException("user:user_not_found");
    }
  }

  async deleteAccount({
    userId,
    password,
  }: {
    userId: string;
    password?: string | undefined;
  }): Promise<void> {
    const current = await userRepository.findUserById({
      userId,
      withPassword: Boolean(password),
    });

    if (!current) {
      throw new NotFoundException("user:user_not_found");
    }

    if (password) {
      const valid = await comparePassword({
        plainText: password,
        hashedPassword: current.password,
      });

      if (!valid) {
        throw new UnauthorizedException("auth:invalid_credentials");
      }
    }

    await userRepository.updateAccountStatus({
      userId,
      status: ACCOUNT_STATUS_ENUM.DELETED,
      bumpTokenVersion: true,
      markDeleted: true,
    });
  }

  async getProfileById({
    viewer,
    targetUserId,
  }: {
    viewer: UserActor;
    targetUserId: string;
  }): Promise<Record<string, unknown>> {
    const target = await userRepository.findUserById({ userId: targetUserId });

    if (
      !target ||
      (target.status !== ACCOUNT_STATUS_ENUM.ACTIVE &&
        viewer.id !== targetUserId &&
        viewer.role !== ROLE_ENUM.ADMIN)
    ) {
      throw new NotFoundException("user:user_not_found");
    }

    const friendship = await userRepository.findPairFriendship(
      viewer.id,
      targetUserId,
    );

    if (
      friendship?.status === FRIENDSHIP_STATUS_ENUM.BLOCKED &&
      viewer.role !== ROLE_ENUM.ADMIN
    ) {
      throw new NotFoundException("user:user_not_found");
    }

    const relationship = buildRelationshipSummary(
      viewer.id,
      targetUserId,
      friendship,
    );

    return sanitizePublicProfile(target, viewer, relationship);
  }

  async getProfileByUsername({
    viewer,
    username,
  }: {
    viewer: UserActor;
    username: string;
  }): Promise<Record<string, unknown>> {
    const target = await userRepository.findUserByUsername(username);

    if (!target) {
      throw new NotFoundException("user:user_not_found");
    }

    return await this.getProfileById({
      viewer,
      targetUserId: target.id,
    });
  }

  private async attachRelationshipsToUsers(
    viewerId: string,
    users: IUserDocument[],
  ): Promise<Record<string, unknown>[]> {
    if (users.length === 0) {
      return [];
    }

    const relationshipMap = await userRepository.findPairFriendshipsMap(
      viewerId,
      users.map((user) => user._id),
    );

    return users.map((user) => {
      const plain = user.toJSON() as unknown as Record<string, unknown>;
      const rel = relationshipMap.get(String(user._id));

      return {
        ...plain,
        relationship: buildRelationshipSummary(
          viewerId,
          String(user._id),
          rel,
        ),
      };
    });
  }

  async searchUsers({
    viewer,
    q,
    page,
    limit,
  }: {
    viewer: UserActor;
    q: string;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<Record<string, unknown>>> {
    const { blockedIds } = await userRepository.getViewerBlocksAndConnections(
      viewer.id,
    );

    const result = await userRepository.searchUsers({
      query: q,
      excludedIds: blockedIds,
      page,
      limit,
    });

    return {
      items: await this.attachRelationshipsToUsers(viewer.id, result.items),
      pagination: result.pagination,
    };
  }

  async getSuggestedUsers({
    viewer,
    limit,
  }: {
    viewer: UserActor;
    limit: number;
  }): Promise<Record<string, unknown>[]> {
    const [me, { allRelatedIds }] = await Promise.all([
      userRepository.findUserById({ userId: viewer.id }),
      userRepository.getViewerBlocksAndConnections(viewer.id),
    ]);

    const excludedIds = [
      new mongoose.Types.ObjectId(viewer.id),
      ...allRelatedIds,
    ];

    const suggested = await userRepository.getSuggestedUsers({
      excludedIds,
      interests: me?.interests ?? [],
      limit,
    });

    return await this.attachRelationshipsToUsers(viewer.id, suggested);
  }

  async connectWithUser({
    viewerId,
    targetUserId,
    instantOnPublic,
  }: {
    viewerId: string;
    targetUserId: string;
    instantOnPublic: boolean;
  }): Promise<{
    state: "accepted" | "pending";
    friendship: IFriendship;
  }> {
    if (viewerId === targetUserId) {
      throw new BadRequestException("follow:cannot_follow_self");
    }

    const target = await userRepository.findUserById({ userId: targetUserId });

    if (!target || target.status !== ACCOUNT_STATUS_ENUM.ACTIVE) {
      throw new NotFoundException("user:user_not_found");
    }

    const existing = await userRepository.findPairFriendship(
      viewerId,
      targetUserId,
    );

    if (existing) {
      if (existing.status === FRIENDSHIP_STATUS_ENUM.BLOCKED) {
        throw new ForbiddenException("post:blocked_access");
      }

      if (existing.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED) {
        throw new ConflictException("follow:already_following");
      }

      if (existing.status === FRIENDSHIP_STATUS_ENUM.PENDING) {
        if (String(existing.requester) === viewerId) {
          throw new ConflictException("follow:request_already_sent");
        }

        existing.status = FRIENDSHIP_STATUS_ENUM.ACCEPTED;
        existing.actionBy = new mongoose.Types.ObjectId(viewerId);
        await existing.save();
        await userRepository.adjustMutualConnectionCounts(
          viewerId,
          targetUserId,
          1,
        );

        void notifyFriendAccepted({
          requesterId: targetUserId,
          actorId: viewerId,
        }).catch((err) =>
          console.error("user: failed to dispatch friend accepted notification", err),
        );

        return { state: "accepted", friendship: existing.toJSON() };
      }

      const shouldAutoAccept = instantOnPublic && !target.isPrivate;
      existing.requester = new mongoose.Types.ObjectId(viewerId);
      existing.recipient = new mongoose.Types.ObjectId(targetUserId);
      existing.actionBy = new mongoose.Types.ObjectId(viewerId);
      existing.status = shouldAutoAccept
        ? FRIENDSHIP_STATUS_ENUM.ACCEPTED
        : FRIENDSHIP_STATUS_ENUM.PENDING;
      await existing.save();

      if (shouldAutoAccept) {
        await userRepository.adjustMutualConnectionCounts(
          viewerId,
          targetUserId,
          1,
        );
        void notifyNewFollower({
          recipientId: targetUserId,
          actorId: viewerId,
        }).catch((err) =>
          console.error("user: failed to dispatch follower notification", err),
        );
        return { state: "accepted", friendship: existing.toJSON() };
      }

      void notifyFriendRequest({
        recipientId: targetUserId,
        actorId: viewerId,
      }).catch((err) =>
        console.error("user: failed to dispatch friend request notification", err),
      );
      return { state: "pending", friendship: existing.toJSON() };
    }

    const shouldAcceptImmediately = instantOnPublic && !target.isPrivate;
    const created = await userRepository.createFriendship({
      requesterId: viewerId,
      recipientId: targetUserId,
      status: shouldAcceptImmediately
        ? FRIENDSHIP_STATUS_ENUM.ACCEPTED
        : FRIENDSHIP_STATUS_ENUM.PENDING,
      actionById: viewerId,
    });

    if (shouldAcceptImmediately) {
      await userRepository.adjustMutualConnectionCounts(
        viewerId,
        targetUserId,
        1,
      );
      void notifyNewFollower({
        recipientId: targetUserId,
        actorId: viewerId,
      }).catch((err) =>
        console.error("user: failed to dispatch follower notification", err),
      );
      return { state: "accepted", friendship: created.toJSON() };
    }

    void notifyFriendRequest({
      recipientId: targetUserId,
      actorId: viewerId,
    }).catch((err) =>
      console.error("user: failed to dispatch friend request notification", err),
    );
    return { state: "pending", friendship: created.toJSON() };
  }

  async acceptFriendRequest({
    viewerId,
    requesterUserId,
  }: {
    viewerId: string;
    requesterUserId: string;
  }): Promise<IFriendship> {
    const existing = await userRepository.findPairFriendship(
      viewerId,
      requesterUserId,
    );

    if (
      !existing ||
      existing.status !== FRIENDSHIP_STATUS_ENUM.PENDING ||
      String(existing.recipient) !== viewerId
    ) {
      throw new NotFoundException("follow:request_not_found");
    }

    existing.status = FRIENDSHIP_STATUS_ENUM.ACCEPTED;
    existing.actionBy = new mongoose.Types.ObjectId(viewerId);
    await existing.save();

    await userRepository.adjustMutualConnectionCounts(
      viewerId,
      requesterUserId,
      1,
    );

    void notifyFriendAccepted({
      requesterId: requesterUserId,
      actorId: viewerId,
    }).catch((err) =>
      console.error("user: failed to dispatch friend accepted notification", err),
    );

    return existing.toJSON();
  }

  async rejectFriendRequest({
    viewerId,
    requesterUserId,
  }: {
    viewerId: string;
    requesterUserId: string;
  }): Promise<IFriendship> {
    const existing = await userRepository.findPairFriendship(
      viewerId,
      requesterUserId,
    );

    if (
      !existing ||
      existing.status !== FRIENDSHIP_STATUS_ENUM.PENDING ||
      String(existing.recipient) !== viewerId
    ) {
      throw new NotFoundException("follow:request_not_found");
    }

    existing.status = FRIENDSHIP_STATUS_ENUM.REJECTED;
    existing.actionBy = new mongoose.Types.ObjectId(viewerId);
    await existing.save();

    return existing.toJSON();
  }

  async cancelFriendRequest({
    viewerId,
    recipientUserId,
  }: {
    viewerId: string;
    recipientUserId: string;
  }): Promise<void> {
    const existing = await userRepository.findPairFriendship(
      viewerId,
      recipientUserId,
    );

    if (
      !existing ||
      existing.status !== FRIENDSHIP_STATUS_ENUM.PENDING ||
      String(existing.requester) !== viewerId
    ) {
      throw new NotFoundException("follow:request_not_found");
    }

    await userRepository.deleteFriendshipById(existing._id);
  }

  async disconnectFromUser({
    viewerId,
    targetUserId,
  }: {
    viewerId: string;
    targetUserId: string;
  }): Promise<{ removedState: "accepted" | "pending" }> {
    if (viewerId === targetUserId) {
      throw new BadRequestException("follow:cannot_follow_self");
    }

    const existing = await userRepository.findPairFriendship(
      viewerId,
      targetUserId,
    );

    if (!existing) {
      throw new BadRequestException("follow:not_following");
    }

    if (existing.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED) {
      await userRepository.deleteFriendshipById(existing._id);
      await userRepository.adjustMutualConnectionCounts(
        viewerId,
        targetUserId,
        -1,
      );
      return { removedState: "accepted" };
    }

    if (
      existing.status === FRIENDSHIP_STATUS_ENUM.PENDING &&
      String(existing.requester) === viewerId
    ) {
      await userRepository.deleteFriendshipById(existing._id);
      return { removedState: "pending" };
    }

    throw new BadRequestException("follow:not_following");
  }

  async getIncomingRequests({
    viewerId,
    page,
    limit,
  }: {
    viewerId: string;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<unknown>> {
    return await userRepository.listIncomingRequests({
      userId: viewerId,
      page,
      limit,
    });
  }

  async getOutgoingRequests({
    viewerId,
    page,
    limit,
  }: {
    viewerId: string;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<unknown>> {
    return await userRepository.listOutgoingRequests({
      userId: viewerId,
      page,
      limit,
    });
  }

  async getUserFriends({
    viewer,
    targetUserId,
    page,
    limit,
  }: {
    viewer: UserActor;
    targetUserId: string;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<Record<string, unknown>>> {
    const target = await userRepository.findUserById({ userId: targetUserId });

    if (
      !target ||
      (target.status !== ACCOUNT_STATUS_ENUM.ACTIVE &&
        viewer.id !== targetUserId &&
        viewer.role !== ROLE_ENUM.ADMIN)
    ) {
      throw new NotFoundException("user:user_not_found");
    }

    const isSelf = viewer.id === targetUserId;
    const isAdmin = viewer.role === ROLE_ENUM.ADMIN;

    if (!isSelf && !isAdmin) {
      const pair = await userRepository.findPairFriendship(
        viewer.id,
        targetUserId,
      );

      if (pair?.status === FRIENDSHIP_STATUS_ENUM.BLOCKED) {
        throw new ForbiddenException("post:blocked_access");
      }

      const isFriend = pair?.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED;

      if (target.isPrivate && !isFriend) {
        throw new ForbiddenException("post:post_private");
      }
    }

    const { blockedIds } = await userRepository.getViewerBlocksAndConnections(
      viewer.id,
    );

    const result = await userRepository.listFriends({
      userId: targetUserId,
      excludedIds: blockedIds,
      page,
      limit,
    });

    return {
      items: await this.attachRelationshipsToUsers(viewer.id, result.items),
      pagination: result.pagination,
    };
  }

  async blockUser({
    viewerId,
    targetUserId,
  }: {
    viewerId: string;
    targetUserId: string;
  }): Promise<void> {
    if (viewerId === targetUserId) {
      throw new BadRequestException("user:cannot_block_self");
    }

    const target = await userRepository.findUserById({ userId: targetUserId });

    if (!target) {
      throw new NotFoundException("user:user_not_found");
    }

    const existing = await userRepository.findPairFriendship(
      viewerId,
      targetUserId,
    );

    if (!existing) {
      await userRepository.createFriendship({
        requesterId: viewerId,
        recipientId: targetUserId,
        status: FRIENDSHIP_STATUS_ENUM.BLOCKED,
        actionById: viewerId,
      });
      return;
    }

    if (existing.status === FRIENDSHIP_STATUS_ENUM.BLOCKED) {
      return;
    }

    const wasAccepted = existing.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED;

    existing.status = FRIENDSHIP_STATUS_ENUM.BLOCKED;
    existing.actionBy = new mongoose.Types.ObjectId(viewerId);
    existing.blockedAt = new Date();
    await existing.save();

    if (wasAccepted) {
      await userRepository.adjustMutualConnectionCounts(
        viewerId,
        targetUserId,
        -1,
      );
    }
  }

  async unblockUser({
    viewerId,
    targetUserId,
  }: {
    viewerId: string;
    targetUserId: string;
  }): Promise<void> {
    if (viewerId === targetUserId) {
      throw new BadRequestException("user:cannot_block_self");
    }

    const existing = await userRepository.findPairFriendship(
      viewerId,
      targetUserId,
    );

    if (
      !existing ||
      existing.status !== FRIENDSHIP_STATUS_ENUM.BLOCKED ||
      String(existing.actionBy) !== viewerId
    ) {
      throw new BadRequestException("user:not_blocked");
    }

    await userRepository.deleteFriendshipById(existing._id);
  }

  async getBlockedUsers({
    viewerId,
    page,
    limit,
  }: {
    viewerId: string;
    page: number;
    limit: number;
  }): Promise<PaginatedResult<unknown>> {
    return await userRepository.listBlockedUsers({
      userId: viewerId,
      page,
      limit,
    });
  }

  async adminUpdateStatus({
    adminId,
    targetUserId,
    status,
  }: {
    adminId: string;
    targetUserId: string;
    status: ACCOUNT_STATUS_ENUM;
  }): Promise<Record<string, unknown>> {
    if (adminId === targetUserId) {
      throw new BadRequestException("user:cannot_modify_self");
    }

    const updated = await userRepository.updateAccountStatus({
      userId: targetUserId,
      status,
      bumpTokenVersion: status !== ACCOUNT_STATUS_ENUM.ACTIVE,
    });

    if (!updated) {
      throw new NotFoundException("user:user_not_found");
    }

    const plain = updated.toJSON() as unknown as Record<string, unknown>;
    delete plain.tokenVersion;

    return plain;
  }

  async adminUpdateRole({
    adminId,
    targetUserId,
    role,
  }: {
    adminId: string;
    targetUserId: string;
    role: ROLE_ENUM;
  }): Promise<Record<string, unknown>> {
    if (adminId === targetUserId) {
      throw new BadRequestException("user:cannot_modify_self");
    }

    const updated = await userRepository.updateUserRole({
      userId: targetUserId,
      role,
    });

    if (!updated) {
      throw new NotFoundException("user:user_not_found");
    }

    const plain = updated.toJSON() as unknown as Record<string, unknown>;
    delete plain.tokenVersion;

    return plain;
  }

  async adminUpdateBlueVerify({
    targetUserId,
    isBlueVerified,
  }: {
    targetUserId: string;
    isBlueVerified: boolean;
  }): Promise<Record<string, unknown>> {
    const updated = await userRepository.updateBlueVerification({
      userId: targetUserId,
      isBlueVerified,
    });

    if (!updated) {
      throw new NotFoundException("user:user_not_found");
    }

    const plain = updated.toJSON() as unknown as Record<string, unknown>;
    delete plain.tokenVersion;

    return plain;
  }
}

export const userService = new UserService();
