import type { HydratedDocument, Types } from "mongoose";
import type { NOTIFICATION_TYPE_ENUM } from "../enum";

export type NotificationEntityType = "post" | "user" | "comment" | "system";
export type DevicePlatform = "web" | "android" | "ios";

export interface IFcmDeviceToken {
  token: string;
  platform: DevicePlatform;
  userAgent?: string;
  updatedAt: Date;
}

export interface INotification {
  recipient: Types.ObjectId;
  sender?: Types.ObjectId;
  type: NOTIFICATION_TYPE_ENUM;
  title: string;
  body: string;

  entityType?: NotificationEntityType;
  entityId?: Types.ObjectId;
  actionUrl?: string;
  metadata: Record<string, string>;

  isRead: boolean;
  readAt?: Date;
  pushDelivered: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type INotificationDocument = HydratedDocument<INotification>;
