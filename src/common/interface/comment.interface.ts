import type { HydratedDocument, Types } from "mongoose";

export interface IComment {
  post: Types.ObjectId;
  author: Types.ObjectId;
  parentComment?: Types.ObjectId;
  content: string;
  mentions: Types.ObjectId[];
  repliesCount: number;

  editedAt?: Date;
  frozenAt?: Date;
  frozenBy?: Types.ObjectId;
  deletedAt?: Date;
  deletedBy?: Types.ObjectId;

  createdAt: Date;
  updatedAt: Date;
}

export type ICommentDocument = HydratedDocument<IComment>;
