import mongoose from "mongoose";
import type { InferSchemaType, Types } from "mongoose";
import { FRIENDSHIP_STATUS_ENUM } from "../../common/enum";
import type { IFriendship } from "../../common/interface/friendship.interface";

const enumValues = (source: object): number[] =>
  Object.values(source).filter((value): value is number => typeof value === "number");

export const buildFriendshipPairKey = (
  firstUserId: Types.ObjectId | string,
  secondUserId: Types.ObjectId | string,
): string => {
  const first = String(firstUserId).trim();
  const second = String(secondUserId).trim();

  return first < second ? `${first}:${second}` : `${second}:${first}`;
};

const friendshipSchema: mongoose.Schema<IFriendship> = new mongoose.Schema<IFriendship>(
  {
    requester: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Friendship requester is required"],
    },

    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Friendship recipient is required"],
    },

    pairKey: {
      type: String,
      required: true,
      trim: true,
    },

    status: {
      type: Number,
      required: true,
      enum: enumValues(FRIENDSHIP_STATUS_ENUM),
      default: FRIENDSHIP_STATUS_ENUM.PENDING,
    },

    actionBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    acceptedAt: {
      type: Date,
    },

    respondedAt: {
      type: Date,
    },

    blockedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    strict: true,
    strictQuery: true,
    toJSON: { virtuals: true, versionKey: false },
    toObject: { virtuals: true },
  },
);

friendshipSchema.pre("validate", function () {
  if (!this.requester || !this.recipient) {
    return;
  }

  if (this.requester.equals(this.recipient)) {
    this.invalidate("recipient", "Users cannot create a friendship with themselves");
    return;
  }

  this.pairKey = buildFriendshipPairKey(this.requester, this.recipient);
});

friendshipSchema.pre("save", function () {
  if (this.isNew && !this.actionBy) {
    this.actionBy = this.requester;
  }

  if (!this.isModified("status")) {
    return;
  }

  const now = new Date();

  switch (this.status) {
    case FRIENDSHIP_STATUS_ENUM.ACCEPTED:
      this.acceptedAt ??= now;
      this.respondedAt = now;
      this.set("blockedAt", undefined);
      break;

    case FRIENDSHIP_STATUS_ENUM.REJECTED:
      this.respondedAt = now;
      this.set("acceptedAt", undefined);
      this.set("blockedAt", undefined);
      break;

    case FRIENDSHIP_STATUS_ENUM.BLOCKED:
      this.blockedAt = now;
      this.set("acceptedAt", undefined);
      break;

    case FRIENDSHIP_STATUS_ENUM.PENDING:
      this.set("acceptedAt", undefined);
      this.set("respondedAt", undefined);
      this.set("blockedAt", undefined);
      break;
  }
});

friendshipSchema.virtual("isPending").get(function () {
  return this.status === FRIENDSHIP_STATUS_ENUM.PENDING;
});

friendshipSchema.virtual("isAccepted").get(function () {
  return this.status === FRIENDSHIP_STATUS_ENUM.ACCEPTED;
});

friendshipSchema.virtual("isBlocked").get(function () {
  return this.status === FRIENDSHIP_STATUS_ENUM.BLOCKED;
});

friendshipSchema.index({ pairKey: 1 }, { unique: true, name: "unique_friendship_pair" });
friendshipSchema.index(
  { recipient: 1, status: 1, createdAt: -1 },
  { name: "incoming_friendships" },
);
friendshipSchema.index(
  { requester: 1, status: 1, createdAt: -1 },
  { name: "outgoing_friendships" },
);

export type FriendshipDocument = InferSchemaType<typeof friendshipSchema>;

export const Friendship = mongoose.model<IFriendship>("Friendship", friendshipSchema);
