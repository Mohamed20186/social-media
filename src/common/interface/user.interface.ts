import type { HydratedDocument } from "mongoose";
import type {
  ACCOUNT_STATUS_ENUM,
  GENDER_ENUM,
  LANG_ENUM,
  ROLE_ENUM,
} from "../../common/enum";
import type { IFcmDeviceToken } from "./notification.interface";

export interface IUser {
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  phone?: string;
  password: string;
  role: ROLE_ENUM;
  gender: GENDER_ENUM;
  preferredLanguage?: LANG_ENUM;

  bio?: string;
  image?: string;
  coverImage?: string;
  location?: string;
  website?: string;
  dateOfBirth?: Date;
  interests: string[];

  isPrivate: boolean;
  status: ACCOUNT_STATUS_ENUM;
  deletedAt?: Date;
  isVerified: boolean;
  isBlueVerified: boolean;
  lastActiveAt?: Date;

  followersCount: number;
  followingCount: number;
  postsCount: number;

  tokenVersion: number;
  fcmTokens?: IFcmDeviceToken[];

  createdAt: Date;
  updatedAt: Date;
}

export type IUserDocument = HydratedDocument<IUser>;
