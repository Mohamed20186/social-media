import mongoose from "mongoose";
import type { InferSchemaType } from "mongoose";
import { NOTIFICATION_TYPE_ENUM } from "../../common/enum";
import type { INotification } from "../../common/interface/notification.interface";

const enumValues = (source: object): number[] =>
  Object.values(source).filter((value): value is number => typeof value === "number");

const notificationSchema: mongoose.Schema<INotification> =
  new mongoose.Schema<INotification>(
    {
      recipient: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: [true, "Notification recipient is required"],
      },

      sender: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },

      type: {
        type: Number,
        required: true,
        enum: enumValues(NOTIFICATION_TYPE_ENUM),
      },

      title: {
        type: String,
        required: [true, "Notification title is required"],
        trim: true,
        maxlength: [140, "Notification title cannot exceed 140 characters"],
      },

      body: {
        type: String,
        required: [true, "Notification body is required"],
        trim: true,
        maxlength: [500, "Notification body cannot exceed 500 characters"],
      },

      entityType: {
        type: String,
        enum: ["post", "user", "comment", "system"],
      },

      entityId: {
        type: mongoose.Schema.Types.ObjectId,
      },

      actionUrl: {
        type: String,
        trim: true,
        maxlength: [300, "Action URL cannot exceed 300 characters"],
      },

      metadata: {
        type: Map,
        of: String,
        default: {},
      },

      isRead: {
        type: Boolean,
        default: false,
      },

      readAt: {
        type: Date,
      },

      pushDelivered: {
        type: Boolean,
        default: false,
      },
    },
    {
      timestamps: true,
      strict: true,
      strictQuery: true,
      toJSON: {
        virtuals: true,
        versionKey: false,
        transform: (_doc, ret) => {
          if (ret.metadata instanceof Map) {
            ret.metadata = Object.fromEntries(ret.metadata);
          }

          return ret;
        },
      },
      toObject: { virtuals: true },
    },
  );

notificationSchema.index(
  { recipient: 1, createdAt: -1 },
  { name: "recipient_notifications" },
);
notificationSchema.index(
  { recipient: 1, isRead: 1, createdAt: -1 },
  { name: "recipient_unread_notifications" },
);
notificationSchema.index(
  { recipient: 1, sender: 1, type: 1, entityId: 1, createdAt: -1 },
  { name: "notification_dedup" },
);

export type NotificationDocument = InferSchemaType<typeof notificationSchema>;

export const Notification = mongoose.model<INotification>(
  "Notification",
  notificationSchema,
);
