import type { HydratedDocument, Types } from "mongoose";
import type { FRIENDSHIP_STATUS_ENUM } from "../enum";

export interface IFriendship {
  requester: Types.ObjectId;
  recipient: Types.ObjectId;
  pairKey: string;
  status: FRIENDSHIP_STATUS_ENUM;
  actionBy?: Types.ObjectId;

  acceptedAt?: Date;
  respondedAt?: Date;
  blockedAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}

export type IFriendshipDocument = HydratedDocument<IFriendship>;
