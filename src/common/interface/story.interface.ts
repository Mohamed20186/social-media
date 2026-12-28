import type { HydratedDocument, Types } from "mongoose";
import type { POST_PRIVACY_ENUM } from "../enum";
import type { IPostAttachment } from "./post.interface";

export type StoryType = "text" | "image";

export type IStoryMedia = IPostAttachment;

export interface IStory {
  author: Types.ObjectId;
  type: StoryType;
  content?: string;
  media?: IStoryMedia;
  backgroundColor?: string;
  privacy: POST_PRIVACY_ENUM;
  mentions: Types.ObjectId[];

  viewsCount: number;
  reactionsCount: number;
  repliesCount: number;

  expiresAt: Date;
  deletedAt?: Date;
  deletedBy?: Types.ObjectId;

  createdAt: Date;
  updatedAt: Date;
}

export type IStoryDocument = HydratedDocument<IStory>;

export interface IStoryView {
  story: Types.ObjectId;
  viewer: Types.ObjectId;
  viewedAt: Date;
}

export type IStoryViewDocument = HydratedDocument<IStoryView>;
