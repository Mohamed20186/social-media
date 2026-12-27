import type { HydratedDocument, Types } from "mongoose";
import type { REACTION_TARGET_ENUM, REACTION_TYPE_ENUM } from "../enum";

export interface IReactionsSummary {
  like: number;
  love: number;
  care: number;
  haha: number;
  wow: number;
  sad: number;
  angry: number;
}

export interface IReaction {
  user: Types.ObjectId;
  targetType: REACTION_TARGET_ENUM;
  targetId: Types.ObjectId;
  type: REACTION_TYPE_ENUM;

  createdAt: Date;
  updatedAt: Date;
}

export type IReactionDocument = HydratedDocument<IReaction>;
