import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  cert,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from "firebase-admin/app";
import {
  getMessaging,
  type Messaging,
  type MulticastMessage,
} from "firebase-admin/messaging";
import mongoose, { type QueryFilter, type Types } from "mongoose";
import {
  ACCOUNT_STATUS_ENUM,
  FRIENDSHIP_STATUS_ENUM,
  LANG_ENUM,
  NOTIFICATION_TYPE_ENUM,
  REACTION_META,
  REACTION_TYPE_ENUM,
} from "../enum";
import {
  BadRequestException,
  NotFoundException,
} from "../exceptions/appException";
import type {
  DevicePlatform,
  IFcmDeviceToken,
  INotification,
  INotificationDocument,
  NotificationEntityType,
} from "../interface";
import {
  FIREBASE_CLIENT_EMAIL,
  FIREBASE_PRIVATE_KEY,
  FIREBASE_PROJECT_ID,
  FIREBASE_SERVICE_ACCOUNT_PATH,
} from "../../config";
import {
  Friendship,
  Notification,
  User,
  buildFriendshipPairKey,
} from "../../database";

const FIREBASE_APP_NAME = "social-media-fcm";
const MAX_DEVICES_PER_USER = 10;
const FCM_MULTICAST_LIMIT = 500;
const DEFAULT_DEDUP_SECONDS = 60;

const SENDER_POPULATE_SELECT =
  "firstName lastName username image isBlueVerified";

const INVALID_FCM_ERROR_CODES = new Set<string>([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

export interface RegisterDeviceTokenParams {
  userId: string;
  fcmToken: string;
  platform?: DevicePlatform | undefined;
  userAgent?: string | undefined;
}

export interface UnregisterDeviceTokenParams {
  userId: string;
  fcmToken?: string | undefined;
  allDevices?: boolean | undefined;
}

export interface SendPushToTokensParams {
  tokens: string[];
  title: string;
  body: string;
  data?: Record<string, string | number | boolean | undefined> | undefined;
  link?: string | undefined;
  imageUrl?: string | undefined;
  ownerUserId?: string | undefined;
}

export interface PushDeliverySummary {
  configured: boolean;
  targetedTokens: number;
  successCount: number;
  failureCount: number;
  invalidTokens: string[];
  errors: string[];
}

export interface SendPushToUserParams {
  userId: string;
  title: string;
  body: string;
  data?: Record<string, string | number | boolean | undefined> | undefined;
  link?: string | undefined;
  imageUrl?: string | undefined;
}

export interface SendPushToTopicParams {
  topic: string;
  title: string;
  body: string;
  data?: Record<string, string | number | boolean | undefined> | undefined;
  link?: string | undefined;
}

export interface NotifyUserParams {
  recipientId: string;
  senderId?: string | undefined;
  type: NOTIFICATION_TYPE_ENUM;
  title?: string | undefined;
  body?: string | undefined;
  localizedCopy?:
    | ((lang: LANG_ENUM) => { title: string; body: string })
    | undefined;
  entityType?: NotificationEntityType | undefined;
  entityId?: string | Types.ObjectId | undefined;
  actionUrl?: string | undefined;
  metadata?: Record<string, string | number | boolean | undefined> | undefined;
  allowSelf?: boolean | undefined;
  deduplicateWindowSeconds?: number | undefined;
}

export interface NotificationActorSummary {
  id: string;
  displayName: string;
  username?: string | undefined;
}

export interface ListNotificationsParams {
  userId: string;
  page: number;
  limit: number;
  unreadOnly?: boolean | undefined;
}

export interface PaginatedNotificationsResult {
  items: INotificationDocument[];
  unreadCount: number;
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
}

let cachedFirebaseApp: App | null = null;

const toObjectId = (id: string | Types.ObjectId): mongoose.Types.ObjectId =>
  typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

const discoverLocalServiceAccountPath = (): string | null => {
  const configuredPath =
    FIREBASE_SERVICE_ACCOUNT_PATH?.trim() ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();

  if (configuredPath) {
    const abs = resolve(process.cwd(), configuredPath);
    return existsSync(abs) ? abs : null;
  }

  try {
    const entries = readdirSync(process.cwd());
    const match = entries.find((file) =>
      /firebase-adminsdk.*\.json$/i.test(file),
    );

    return match ? resolve(process.cwd(), match) : null;
  } catch {
    return null;
  }
};

const loadServiceAccountCredential = (): ServiceAccount | null => {
  const filePath = discoverLocalServiceAccountPath();

  if (filePath) {
    const raw = JSON.parse(readFileSync(filePath, "utf-8")) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
      projectId?: string;
      clientEmail?: string;
      privateKey?: string;
    };

    const projectId = raw.project_id ?? raw.projectId;
    const clientEmail = raw.client_email ?? raw.clientEmail;
    const privateKey = raw.private_key ?? raw.privateKey;

    if (projectId && clientEmail && privateKey) {
      return {
        projectId,
        clientEmail,
        privateKey,
      };
    }
  }

  if (
    FIREBASE_PROJECT_ID?.trim() &&
    FIREBASE_CLIENT_EMAIL?.trim() &&
    FIREBASE_PRIVATE_KEY?.trim()
  ) {
    return {
      projectId: FIREBASE_PROJECT_ID.trim(),
      clientEmail: FIREBASE_CLIENT_EMAIL.trim(),
      privateKey: FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    };
  }

  return null;
};

export const isPushConfigured = (): boolean =>
  loadServiceAccountCredential() !== null;

export const getFirebaseApp = (): App => {
  if (cachedFirebaseApp) {
    return cachedFirebaseApp;
  }

  const existing = getApps().find((item) => item.name === FIREBASE_APP_NAME);

  if (existing) {
    cachedFirebaseApp = existing;
    return existing;
  }

  const credentialData = loadServiceAccountCredential();

  if (!credentialData) {
    throw new Error(
      "Firebase Admin credentials are not configured. Provide FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY.",
    );
  }

  cachedFirebaseApp = initializeApp(
    {
      credential: cert(credentialData),
    },
    FIREBASE_APP_NAME,
  );

  return cachedFirebaseApp;
};

export const getFirebaseMessaging = (): Messaging =>
  getMessaging(getFirebaseApp());

const sanitizeFcmData = (
  data?: Record<string, string | number | boolean | undefined>,
): Record<string, string> => {
  const result: Record<string, string> = {};

  if (!data) {
    return result;
  }

  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined && value !== null) {
      result[key] = String(value);
    }
  }

  return result;
};

const truncatePreview = (text: string | undefined, maxLen = 70): string => {
  const cleaned = (text ?? "").trim().replace(/\s+/g, " ");

  if (!cleaned) {
    return "";
  }

  return cleaned.length > maxLen
    ? `${cleaned.slice(0, maxLen - 1)}…`
    : cleaned;
};

const formatActorHandle = (actor: NotificationActorSummary): string =>
  actor.username ? `@${actor.username}` : actor.displayName;

export const registerDeviceToken = async ({
  userId,
  fcmToken,
  platform = "web",
  userAgent,
}: RegisterDeviceTokenParams): Promise<{
  devicesCount: number;
  platform: DevicePlatform;
}> => {
  const trimmedToken = fcmToken.trim();

  if (trimmedToken.length < 20) {
    throw new BadRequestException("validation:invalid_type");
  }

  const user = await User.findById(userId).select("+fcmTokens");

  if (!user) {
    throw new NotFoundException("user:user_not_found");
  }

  await User.updateMany(
    {
      _id: { $ne: toObjectId(userId) },
      "fcmTokens.token": trimmedToken,
    },
    {
      $pull: { fcmTokens: { token: trimmedToken } },
    },
  );

  const existingTokens: IFcmDeviceToken[] = (user.fcmTokens ?? []).filter(
    (entry) => entry.token !== trimmedToken,
  );

  const nextEntry: IFcmDeviceToken = {
    token: trimmedToken,
    platform,
    ...(userAgent?.trim()
      ? { userAgent: userAgent.trim().slice(0, 300) }
      : {}),
    updatedAt: new Date(),
  };

  const merged = [nextEntry, ...existingTokens].slice(0, MAX_DEVICES_PER_USER);

  await User.updateOne(
    { _id: toObjectId(userId) },
    { $set: { fcmTokens: merged } },
  );

  return {
    devicesCount: merged.length,
    platform,
  };
};

export const unregisterDeviceToken = async ({
  userId,
  fcmToken,
  allDevices = false,
}: UnregisterDeviceTokenParams): Promise<{ removed: boolean }> => {
  if (allDevices) {
    await User.updateOne(
      { _id: toObjectId(userId) },
      { $set: { fcmTokens: [] } },
    );

    return { removed: true };
  }

  const trimmed = fcmToken?.trim();

  if (!trimmed) {
    throw new BadRequestException("validation:required");
  }

  const res = await User.updateOne(
    { _id: toObjectId(userId) },
    { $pull: { fcmTokens: { token: trimmed } } },
  );

  return { removed: res.modifiedCount > 0 };
};

export const getUserDeviceTokens = async (
  userId: string,
): Promise<string[]> => {
  const user = await User.findById(userId).select("+fcmTokens").lean();

  if (!user?.fcmTokens) {
    return [];
  }

  return Array.from(
    new Set(
      user.fcmTokens
        .map((entry) => entry.token.trim())
        .filter((token) => token.length > 0),
    ),
  );
};

export const pruneInvalidTokens = async (
  userId: string,
  invalidTokens: string[],
): Promise<void> => {
  if (invalidTokens.length === 0) {
    return;
  }

  await User.updateOne(
    { _id: toObjectId(userId) },
    {
      $pull: {
        fcmTokens: { token: { $in: invalidTokens } },
      },
    },
  );
};

export const sendPushToTokens = async ({
  tokens,
  title,
  body,
  data,
  link = "/",
  imageUrl,
  ownerUserId,
}: SendPushToTokensParams): Promise<PushDeliverySummary> => {
  const uniqueTokens = Array.from(
    new Set(tokens.map((t) => t.trim()).filter(Boolean)),
  );

  if (!isPushConfigured()) {
    return {
      configured: false,
      targetedTokens: uniqueTokens.length,
      successCount: 0,
      failureCount: 0,
      invalidTokens: [],
      errors: ["Firebase Admin credentials are not configured"],
    };
  }

  if (uniqueTokens.length === 0) {
    return {
      configured: true,
      targetedTokens: 0,
      successCount: 0,
      failureCount: 0,
      invalidTokens: [],
      errors: [],
    };
  }

  const messaging = getFirebaseMessaging();
  const stringData = sanitizeFcmData({
    title,
    body,
    url: link,
    ...data,
  });

  let successCount = 0;
  let failureCount = 0;
  const invalidTokens: string[] = [];
  const errors: string[] = [];

  for (
    let offset = 0;
    offset < uniqueTokens.length;
    offset += FCM_MULTICAST_LIMIT
  ) {
    const batchTokens = uniqueTokens.slice(
      offset,
      offset + FCM_MULTICAST_LIMIT,
    );

    const message: MulticastMessage = {
      tokens: batchTokens,
      notification: {
        title,
        body,
        ...(imageUrl ? { imageUrl } : {}),
      },
      data: stringData,
      webpush: {
        notification: {
          title,
          body,
          ...(imageUrl ? { image: imageUrl } : {}),
        },
        ...(link.startsWith("https://")
          ? { fcmOptions: { link } }
          : {}),
      },
    };

    const batchResult = await messaging.sendEachForMulticast(message);
    successCount += batchResult.successCount;
    failureCount += batchResult.failureCount;

    batchResult.responses.forEach((resp, idx) => {
      if (!resp.success && resp.error) {
        const failedToken = batchTokens[idx];
        errors.push(`${resp.error.code}: ${resp.error.message}`);

        if (failedToken && INVALID_FCM_ERROR_CODES.has(resp.error.code)) {
          invalidTokens.push(failedToken);
        }
      }
    });
  }

  if (ownerUserId && invalidTokens.length > 0) {
    await pruneInvalidTokens(ownerUserId, invalidTokens).catch(
      (): void => undefined,
    );
  }

  return {
    configured: true,
    targetedTokens: uniqueTokens.length,
    successCount,
    failureCount,
    invalidTokens,
    errors,
  };
};

export const sendPushToUser = async ({
  userId,
  title,
  body,
  data,
  link,
  imageUrl,
}: SendPushToUserParams): Promise<PushDeliverySummary> => {
  const tokens = await getUserDeviceTokens(userId);

  return await sendPushToTokens({
    tokens,
    title,
    body,
    data,
    link,
    imageUrl,
    ownerUserId: userId,
  });
};

export const sendPushToTopic = async ({
  topic,
  title,
  body,
  data,
  link = "/",
}: SendPushToTopicParams): Promise<string> => {
  const messaging = getFirebaseMessaging();

  return await messaging.send({
    topic: topic.trim(),
    notification: { title, body },
    data: sanitizeFcmData({ title, body, url: link, ...data }),
  });
};

export const subscribeToTopic = async ({
  tokens,
  topic,
}: {
  tokens: string[];
  topic: string;
}): Promise<{ successCount: number; failureCount: number }> => {
  if (tokens.length === 0) {
    return { successCount: 0, failureCount: 0 };
  }

  const res = await getFirebaseMessaging().subscribeToTopic(
    tokens,
    topic.trim(),
  );

  return {
    successCount: res.successCount,
    failureCount: res.failureCount,
  };
};

export const unsubscribeFromTopic = async ({
  tokens,
  topic,
}: {
  tokens: string[];
  topic: string;
}): Promise<{ successCount: number; failureCount: number }> => {
  if (tokens.length === 0) {
    return { successCount: 0, failureCount: 0 };
  }

  const res = await getFirebaseMessaging().unsubscribeFromTopic(
    tokens,
    topic.trim(),
  );

  return {
    successCount: res.successCount,
    failureCount: res.failureCount,
  };
};

export const notifyUser = async ({
  recipientId,
  senderId,
  type,
  title,
  body,
  localizedCopy,
  entityType,
  entityId,
  actionUrl,
  metadata,
  allowSelf = false,
  deduplicateWindowSeconds = DEFAULT_DEDUP_SECONDS,
}: NotifyUserParams): Promise<{
  notification: INotificationDocument | null;
  push: PushDeliverySummary | null;
}> => {
  if (!allowSelf && senderId && recipientId === senderId) {
    return { notification: null, push: null };
  }

  const recipient = await User.findById(recipientId)
    .select("status preferredLanguage +fcmTokens")
    .lean();

  if (!recipient || recipient.status !== ACCOUNT_STATUS_ENUM.ACTIVE) {
    return { notification: null, push: null };
  }

  if (senderId && recipientId !== senderId) {
    const relation = await Friendship.findOne({
      pairKey: buildFriendshipPairKey(recipientId, senderId),
      status: FRIENDSHIP_STATUS_ENUM.BLOCKED,
    })
      .select("_id")
      .lean();

    if (relation) {
      return { notification: null, push: null };
    }
  }

  const recipientLang =
    recipient.preferredLanguage === LANG_ENUM.AR
      ? LANG_ENUM.AR
      : LANG_ENUM.EN;

  const resolvedCopy = localizedCopy
    ? localizedCopy(recipientLang)
    : {
        title: title?.trim() || "Notification",
        body: body?.trim() || "",
      };

  const resolvedEntityObjectId = entityId ? toObjectId(entityId) : undefined;

  if (deduplicateWindowSeconds > 0 && senderId) {
    const cutoff = new Date(Date.now() - deduplicateWindowSeconds * 1000);
    const existingDuplicate = await Notification.findOne({
      recipient: toObjectId(recipientId),
      sender: toObjectId(senderId),
      type,
      isRead: false,
      ...(resolvedEntityObjectId ? { entityId: resolvedEntityObjectId } : {}),
      createdAt: { $gte: cutoff },
    }).populate({ path: "sender", select: SENDER_POPULATE_SELECT });

    if (existingDuplicate) {
      return { notification: existingDuplicate, push: null };
    }
  }

  const cleanMetadata = sanitizeFcmData({
    type: NOTIFICATION_TYPE_ENUM[type],
    ...(entityType ? { entityType } : {}),
    ...(resolvedEntityObjectId
      ? { entityId: String(resolvedEntityObjectId) }
      : {}),
    ...(actionUrl ? { url: actionUrl } : {}),
    ...metadata,
  });

  const created = await Notification.create({
    recipient: toObjectId(recipientId),
    ...(senderId ? { sender: toObjectId(senderId) } : {}),
    type,
    title: resolvedCopy.title.slice(0, 140),
    body: resolvedCopy.body.slice(0, 500),
    ...(entityType ? { entityType } : {}),
    ...(resolvedEntityObjectId ? { entityId: resolvedEntityObjectId } : {}),
    ...(actionUrl ? { actionUrl } : {}),
    metadata: cleanMetadata,
    isRead: false,
    pushDelivered: false,
  });

  const deviceTokens = Array.from(
    new Set(
      (recipient.fcmTokens ?? [])
        .map((entry) => entry.token.trim())
        .filter(Boolean),
    ),
  );

  let pushSummary: PushDeliverySummary | null = null;

  if (deviceTokens.length > 0 && isPushConfigured()) {
    try {
      pushSummary = await sendPushToTokens({
        tokens: deviceTokens,
        title: created.title,
        body: created.body,
        data: {
          ...cleanMetadata,
          notificationId: created.id,
        },
        link: actionUrl ?? "/",
        ownerUserId: recipientId,
      });

      if (pushSummary.successCount > 0) {
        created.pushDelivered = true;
        await created.save();
      }
    } catch (error) {
      console.error("notification: FCM push delivery failed", error);
    }
  }

  const populated = await Notification.findById(created._id).populate({
    path: "sender",
    select: SENDER_POPULATE_SELECT,
  });

  return {
    notification: populated ?? created,
    push: pushSummary,
  };
};

export const resolveActorSummary = async (
  userId: string,
): Promise<NotificationActorSummary | null> => {
  const user = await User.findById(userId)
    .select("firstName lastName username")
    .lean();

  if (!user) {
    return null;
  }

  return {
    id: String(user._id),
    displayName: `${user.firstName} ${user.lastName}`.trim() || user.username,
    username: user.username,
  };
};

export const notifyCommentCreated = async ({
  postAuthorId,
  parentCommentAuthorId,
  actorId,
  postId,
  commentId,
  commentContent,
}: {
  postAuthorId: string;
  parentCommentAuthorId?: string | undefined;
  actorId: string;
  postId: string;
  commentId: string;
  commentContent: string;
}): Promise<void> => {
  const recipients = new Map<string, "reply" | "post">();

  if (parentCommentAuthorId && parentCommentAuthorId !== actorId) {
    recipients.set(parentCommentAuthorId, "reply");
  }

  if (postAuthorId !== actorId && !recipients.has(postAuthorId)) {
    recipients.set(postAuthorId, "post");
  }

  if (recipients.size === 0) {
    return;
  }

  const actor = await resolveActorSummary(actorId);

  if (!actor) {
    return;
  }

  const handle = formatActorHandle(actor);
  const preview = truncatePreview(commentContent);

  await Promise.allSettled(
    Array.from(recipients.entries()).map(([recipientId, reason]) =>
      notifyUser({
        recipientId,
        senderId: actorId,
        type: NOTIFICATION_TYPE_ENUM.POST_COMMENT,
        entityType: "comment",
        entityId: commentId,
        actionUrl: `/post/${postId}`,
        metadata: {
          postId,
          commentId,
          kind: reason,
        },
        deduplicateWindowSeconds: 0,
        localizedCopy: (lang) => {
          if (reason === "reply") {
            return lang === LANG_ENUM.AR
              ? {
                  title: "رد جديد على تعليقك",
                  body: preview
                    ? `رد ${handle} على تعليقك: "${preview}"`
                    : `رد ${handle} على تعليقك`,
                }
              : {
                  title: "New reply to your comment",
                  body: preview
                    ? `${handle} replied to your comment: "${preview}"`
                    : `${handle} replied to your comment`,
                };
          }

          return lang === LANG_ENUM.AR
            ? {
                title: "تعليق جديد على منشورك",
                body: preview
                  ? `علّق ${handle} على منشورك: "${preview}"`
                  : `علّق ${handle} على منشورك`,
              }
            : {
                title: "New comment on your post",
                body: preview
                  ? `${handle} commented on your post: "${preview}"`
                  : `${handle} commented on your post`,
              };
        },
      }),
    ),
  );
};

export const notifyPostReacted = async ({
  postAuthorId,
  actorId,
  postId,
  reactionType,
  postContent,
}: {
  postAuthorId: string;
  actorId: string;
  postId: string;
  reactionType: REACTION_TYPE_ENUM;
  postContent?: string | undefined;
}): Promise<void> => {
  if (postAuthorId === actorId) {
    return;
  }

  const actor = await resolveActorSummary(actorId);

  if (!actor) {
    return;
  }

  const handle = formatActorHandle(actor);
  const preview = truncatePreview(postContent);
  const meta = REACTION_META[reactionType];

  await notifyUser({
    recipientId: postAuthorId,
    senderId: actorId,
    type:
      reactionType === REACTION_TYPE_ENUM.LIKE
        ? NOTIFICATION_TYPE_ENUM.POST_LIKE
        : NOTIFICATION_TYPE_ENUM.POST_REACTION,
    entityType: "post",
    entityId: postId,
    actionUrl: `/post/${postId}`,
    metadata: {
      reaction: meta.label,
      emoji: meta.emoji,
    },
    localizedCopy: (lang) =>
      lang === LANG_ENUM.AR
        ? {
            title: `${meta.emoji} تفاعل جديد على منشورك`,
            body: preview
              ? `تفاعل ${handle} بـ (${meta.arName} ${meta.emoji}) مع منشورك: "${preview}"`
              : `تفاعل ${handle} بـ (${meta.arName} ${meta.emoji}) مع منشورك`,
          }
        : {
            title: `${meta.emoji} New reaction on your post`,
            body: preview
              ? `${handle} reacted with ${meta.enName} (${meta.emoji}) to: "${preview}"`
              : `${handle} reacted with ${meta.enName} (${meta.emoji}) to your post`,
          },
  });
};

export const notifyPostLiked = async ({
  postAuthorId,
  actorId,
  postId,
  postContent,
}: {
  postAuthorId: string;
  actorId: string;
  postId: string;
  postContent?: string | undefined;
}): Promise<void> => {
  if (postAuthorId === actorId) {
    return;
  }

  const actor = await resolveActorSummary(actorId);

  if (!actor) {
    return;
  }

  const handle = formatActorHandle(actor);
  const preview = truncatePreview(postContent);

  await notifyUser({
    recipientId: postAuthorId,
    senderId: actorId,
    type: NOTIFICATION_TYPE_ENUM.POST_LIKE,
    entityType: "post",
    entityId: postId,
    actionUrl: `/post/${postId}`,
    localizedCopy: (lang) =>
      lang === LANG_ENUM.AR
        ? {
            title: "إعجاب جديد بمنشورك",
            body: preview
              ? `أعجب ${handle} بمنشورك: "${preview}"`
              : `أعجب ${handle} بمنشورك`,
          }
        : {
            title: "New like on your post",
            body: preview
              ? `${handle} liked your post: "${preview}"`
              : `${handle} liked your post`,
          },
  });
};

export const notifyPostShared = async ({
  postAuthorId,
  actorId,
  originalPostId,
  sharedPostId,
}: {
  postAuthorId: string;
  actorId: string;
  originalPostId: string;
  sharedPostId: string;
}): Promise<void> => {
  if (postAuthorId === actorId) {
    return;
  }

  const actor = await resolveActorSummary(actorId);

  if (!actor) {
    return;
  }

  const handle = formatActorHandle(actor);

  await notifyUser({
    recipientId: postAuthorId,
    senderId: actorId,
    type: NOTIFICATION_TYPE_ENUM.POST_SHARE,
    entityType: "post",
    entityId: sharedPostId,
    actionUrl: `/post/${sharedPostId}`,
    metadata: { originalPostId },
    localizedCopy: (lang) =>
      lang === LANG_ENUM.AR
        ? {
            title: "مشاركة جديدة لمنشورك",
            body: `قام ${handle} بمشاركة منشورك`,
          }
        : {
            title: "Your post was shared",
            body: `${handle} shared your post`,
          },
  });
};

export const notifyPostMentions = async ({
  mentionedUserIds,
  actorId,
  postId,
  postContent,
}: {
  mentionedUserIds: (string | Types.ObjectId)[];
  actorId: string;
  postId: string;
  postContent?: string | undefined;
}): Promise<void> => {
  const targets = Array.from(
    new Set(mentionedUserIds.map(String).filter((id) => id !== actorId)),
  );

  if (targets.length === 0) {
    return;
  }

  const actor = await resolveActorSummary(actorId);

  if (!actor) {
    return;
  }

  const handle = formatActorHandle(actor);
  const preview = truncatePreview(postContent);

  await Promise.allSettled(
    targets.map((recipientId) =>
      notifyUser({
        recipientId,
        senderId: actorId,
        type: NOTIFICATION_TYPE_ENUM.POST_MENTION,
        entityType: "post",
        entityId: postId,
        actionUrl: `/post/${postId}`,
        localizedCopy: (lang) =>
          lang === LANG_ENUM.AR
            ? {
                title: "تمت الإشارة إليك في منشور",
                body: preview
                  ? `أشار إليك ${handle}: "${preview}"`
                  : `أشار إليك ${handle} في منشور`,
              }
            : {
                title: "You were mentioned in a post",
                body: preview
                  ? `${handle} mentioned you: "${preview}"`
                  : `${handle} mentioned you in a post`,
              },
      }),
    ),
  );
};

export const notifyFriendRequest = async ({
  recipientId,
  actorId,
}: {
  recipientId: string;
  actorId: string;
}): Promise<void> => {
  const actor = await resolveActorSummary(actorId);

  if (!actor) {
    return;
  }

  const handle = formatActorHandle(actor);

  await notifyUser({
    recipientId,
    senderId: actorId,
    type: NOTIFICATION_TYPE_ENUM.FRIEND_REQUEST,
    entityType: "user",
    entityId: actorId,
    actionUrl: `/user/${actorId}`,
    localizedCopy: (lang) =>
      lang === LANG_ENUM.AR
        ? {
            title: "طلب صداقة جديد",
            body: `أرسل إليك ${handle} طلب صداقة`,
          }
        : {
            title: "New friend request",
            body: `${handle} sent you a friend request`,
          },
  });
};

export const notifyFriendAccepted = async ({
  requesterId,
  actorId,
}: {
  requesterId: string;
  actorId: string;
}): Promise<void> => {
  const actor = await resolveActorSummary(actorId);

  if (!actor) {
    return;
  }

  const handle = formatActorHandle(actor);

  await notifyUser({
    recipientId: requesterId,
    senderId: actorId,
    type: NOTIFICATION_TYPE_ENUM.FRIEND_ACCEPTED,
    entityType: "user",
    entityId: actorId,
    actionUrl: `/user/${actorId}`,
    localizedCopy: (lang) =>
      lang === LANG_ENUM.AR
        ? {
            title: "تم قبول طلب الصداقة",
            body: `قبل ${handle} طلب صداقتك`,
          }
        : {
            title: "Friend request accepted",
            body: `${handle} accepted your friend request`,
          },
  });
};

export const notifyNewFollower = async ({
  recipientId,
  actorId,
}: {
  recipientId: string;
  actorId: string;
}): Promise<void> => {
  const actor = await resolveActorSummary(actorId);

  if (!actor) {
    return;
  }

  const handle = formatActorHandle(actor);

  await notifyUser({
    recipientId,
    senderId: actorId,
    type: NOTIFICATION_TYPE_ENUM.NEW_FOLLOWER,
    entityType: "user",
    entityId: actorId,
    actionUrl: `/user/${actorId}`,
    localizedCopy: (lang) =>
      lang === LANG_ENUM.AR
        ? {
            title: "متابع جديد",
            body: `بدأ ${handle} بمتابعتك`,
          }
        : {
            title: "New follower",
            body: `${handle} started following you`,
          },
  });
};

export const sendTestNotification = async ({
  userId,
  fcmToken,
  title = "Social Media Push Test",
  body = "Firebase Admin SDK push notification delivered!",
}: {
  userId: string;
  fcmToken?: string | undefined;
  title?: string | undefined;
  body?: string | undefined;
}): Promise<{
  notification: INotificationDocument | null;
  push: PushDeliverySummary;
}> => {
  if (fcmToken?.trim()) {
    await registerDeviceToken({
      userId,
      fcmToken: fcmToken.trim(),
      platform: "web",
    });
  }

  const created = await notifyUser({
    recipientId: userId,
    senderId: userId,
    type: NOTIFICATION_TYPE_ENUM.SYSTEM,
    title,
    body,
    entityType: "system",
    actionUrl: "/",
    allowSelf: true,
    deduplicateWindowSeconds: 0,
  });

  const push: PushDeliverySummary = created.push ?? {
    configured: isPushConfigured(),
    targetedTokens: 0,
    successCount: 0,
    failureCount: 0,
    invalidTokens: [],
    errors: isPushConfigured()
      ? ["No registered FCM device tokens found for this user"]
      : ["Firebase Admin credentials are not configured"],
  };

  return {
    notification: created.notification,
    push,
  };
};

export const getUnreadCount = async (userId: string): Promise<number> => {
  return await Notification.countDocuments({
    recipient: toObjectId(userId),
    isRead: false,
  });
};

export const listUserNotifications = async ({
  userId,
  page,
  limit,
  unreadOnly = false,
}: ListNotificationsParams): Promise<PaginatedNotificationsResult> => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;
  const recipientObjectId = toObjectId(userId);

  const filter: QueryFilter<INotification> = {
    recipient: recipientObjectId,
    ...(unreadOnly ? { isRead: false } : {}),
  };

  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate({ path: "sender", select: SENDER_POPULATE_SELECT }),
    Notification.countDocuments(filter),
    Notification.countDocuments({
      recipient: recipientObjectId,
      isRead: false,
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / safeLimit));

  return {
    items,
    unreadCount,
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

export const markNotificationRead = async ({
  userId,
  notificationId,
}: {
  userId: string;
  notificationId: string;
}): Promise<INotificationDocument> => {
  const updated = await Notification.findOneAndUpdate(
    {
      _id: toObjectId(notificationId),
      recipient: toObjectId(userId),
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    },
    { returnDocument: "after" },
  ).populate({ path: "sender", select: SENDER_POPULATE_SELECT });

  if (!updated) {
    throw new NotFoundException("notification:not_found");
  }

  return updated;
};

export const markAllNotificationsRead = async (
  userId: string,
): Promise<{ modifiedCount: number }> => {
  const res = await Notification.updateMany(
    {
      recipient: toObjectId(userId),
      isRead: false,
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    },
  );

  return { modifiedCount: res.modifiedCount };
};

export const deleteNotification = async ({
  userId,
  notificationId,
}: {
  userId: string;
  notificationId: string;
}): Promise<{ id: string }> => {
  const deleted = await Notification.findOneAndDelete({
    _id: toObjectId(notificationId),
    recipient: toObjectId(userId),
  });

  if (!deleted) {
    throw new NotFoundException("notification:not_found");
  }

  return { id: notificationId };
};

export const clearAllNotifications = async (
  userId: string,
): Promise<{ deletedCount: number }> => {
  const res = await Notification.deleteMany({
    recipient: toObjectId(userId),
  });

  return { deletedCount: res.deletedCount };
};

export const notificationService = {
  isPushConfigured,
  getFirebaseApp,
  getFirebaseMessaging,
  registerDeviceToken,
  unregisterDeviceToken,
  getUserDeviceTokens,
  pruneInvalidTokens,
  sendPushToTokens,
  sendPushToUser,
  sendPushToTopic,
  subscribeToTopic,
  unsubscribeFromTopic,
  notifyUser,
  notifyCommentCreated,
  notifyPostReacted,
  notifyPostLiked,
  notifyPostShared,
  notifyPostMentions,
  notifyFriendRequest,
  notifyFriendAccepted,
  notifyNewFollower,
  sendTestNotification,
  getUnreadCount,
  listUserNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
  clearAllNotifications,
} as const;
