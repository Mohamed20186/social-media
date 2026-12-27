import type { HydratedDocument, Types } from "mongoose";
import type { POST_PRIVACY_ENUM } from "../enum";
import type { IReactionsSummary } from "./reaction.interface";

export interface IPostAttachment {
  key: string;
  url?: string;
  mimeType: string;
  size?: number;
}

export interface IPost {
  author: Types.ObjectId;
  content?: string;
  attachments: IPostAttachment[];
  privacy: POST_PRIVACY_ENUM;

  hashtags: string[];
  mentions: Types.ObjectId[];
  sharedPost?: Types.ObjectId;

  likes: Types.ObjectId[];
  savedBy: Types.ObjectId[];

  allowComments: boolean;
  isPinned: boolean;

  likesCount: number;
  reactionsCount: number;
  reactionsSummary: IReactionsSummary;
  commentsCount: number;
  sharesCount: number;

  editedAt?: Date;
  frozenAt?: Date;
  frozenBy?: Types.ObjectId;
  deletedAt?: Date;
  deletedBy?: Types.ObjectId;

  createdAt: Date;
  updatedAt: Date;
}

export type IPostDocument = HydratedDocument<IPost>;
