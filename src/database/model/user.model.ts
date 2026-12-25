import mongoose from "mongoose";
import type { InferSchemaType } from "mongoose";
import {
  ACCOUNT_STATUS_ENUM,
  GENDER_ENUM,
  LANG_ENUM,
  ROLE_ENUM,
} from "../../common/enum";
import { IUser, IUserDocument } from "../../common/interface/user.interface";
import type { IFcmDeviceToken } from "../../common/interface/notification.interface";
import { hashPassword } from "../../common/security/hash";
import { sendWelcomeMail } from "../../common/service/mail.service";

const enumValues = (source: object): number[] =>
  Object.values(source).filter((value): value is number => typeof value === "number");

const fcmDeviceTokenSchema = new mongoose.Schema<IFcmDeviceToken>(
  {
    token: {
      type: String,
      required: true,
      trim: true,
    },
    platform: {
      type: String,
      enum: ["web", "android", "ios"],
      default: "web",
    },
    userAgent: {
      type: String,
      trim: true,
      maxlength: 300,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false },
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// argon2 hashes start with `$argon2id$`, `$argon2i$` or `$argon2d$`;
// bcrypt hashes with `$2a$`, `$2b$` or `$2y$`.
const isPasswordHash = (value: string): boolean =>
  /^\$argon2(id|i|d)\$/.test(value) || /^\$2[aby]\$/.test(value);

// Hashes a password carried by an update query, in either shape Mongoose accepts
// (a plain object or an operator object with `$set`), so callers pass plain text.
// A value that already looks like a hash is left alone, so nothing is hashed twice.
const hashPasswordInUpdate = async (update: Record<string, unknown>): Promise<void> => {
  const set = update.$set;

  if (isRecord(set) && typeof set.password === "string") {
    if (!isPasswordHash(set.password)) {
      set.password = await hashPassword({ plainText: set.password });
    }

    return;
  }

  if (typeof update.password === "string" && !isPasswordHash(update.password)) {
    update.password = await hashPassword({ plainText: update.password });
  }
};

const userSchema: mongoose.Schema<IUser> = new mongoose.Schema<IUser>(
  {
    firstName: {
      type: String,
      required: [true, "First name is required"],
      minlength: [3, "First name must be at least 3 characters"],
      maxlength: [50, "First name cannot exceed 50 characters"],
      trim: true,
    },

    lastName: {
      type: String,
      required: [true, "Last name is required"],
      minlength: [3, "Last name must be at least 3 characters"],
      maxlength: [50, "Last name cannot exceed 50 characters"],
      trim: true,
    },

    username: {
      type: String,
      required: [true, "Username is required"],
      unique: true,
      lowercase: true,
      trim: true,
      minlength: [3, "Username must be at least 3 characters"],
      maxlength: [30, "Username cannot exceed 30 characters"],
      match: [
        /^[a-z0-9._]+$/,
        "Username can only contain letters, numbers, dots and underscores",
      ],
    },

    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Invalid email address"],
    },

    phone: {
      type: String,
    },

    password: {
      type: String,
      required: [true, "Password is required"],
      select: false,
    },

    role: {
      type: Number,
      required: true,
      enum: enumValues(ROLE_ENUM),
      default: ROLE_ENUM.USER,
    },

    gender: {
      type: Number,
      required: true,
      enum: enumValues(GENDER_ENUM),
      default: GENDER_ENUM.Male,
    },

    preferredLanguage: {
      type: Number,
      enum: enumValues(LANG_ENUM),
      default: LANG_ENUM.EN,
    },
    bio: {
      type: String,
      maxlength: [160, "Bio cannot exceed 160 characters"],
      trim: true,
      default: "",
    },
    image: {
      type: String,
    },
    coverImage: {
      type: String,
    },

    location: {
      type: String,
      maxlength: [100, "Location cannot exceed 100 characters"],
      trim: true,
    },

    website: {
      type: String,
      maxlength: [200, "Website cannot exceed 200 characters"],
      trim: true,
      match: [/^https?:\/\/\S+\.\S+$/, "Website must be a valid URL"],
    },

    dateOfBirth: {
      type: Date,
      validate: {
        validator: (value: Date) => value.getTime() < Date.now(),
        message: "Date of birth must be in the past",
      },
    },

    interests: {
      type: [{ type: String, trim: true, lowercase: true }],
      default: [],
      validate: {
        validator: (values: string[]) => values.length <= 10,
        message: "You can pick at most 10 interests",
      },
    },

    isPrivate: {
      type: Boolean,
      default: false,
    },

    status: {
      type: Number,
      enum: enumValues(ACCOUNT_STATUS_ENUM),
      default: ACCOUNT_STATUS_ENUM.ACTIVE,
    },

    deletedAt: {
      type: Date,
    },

    isVerified: {
      type: Boolean,
      default: false,
    },

    isBlueVerified: {
      type: Boolean,
      default: false,
    },

    lastActiveAt: {
      type: Date,
    },

    followersCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    followingCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    postsCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    tokenVersion: {
      type: Number,
      default: 0,
    },

    fcmTokens: {
      type: [fcmDeviceTokenSchema],
      default: [],
      select: false,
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
        delete (ret as { password?: string }).password;
        delete (ret as { fcmTokens?: unknown }).fcmTokens;
        return ret;
      },
    },

    toObject: {
      virtuals: true,
    },
  }
);


userSchema.pre("save", async function (this : IUserDocument & {wasNew : boolean}) {
if (this.isModified("password")) {
this.password = await hashPassword({ plainText: this.password });
}
});


userSchema.pre("findOneAndUpdate", async function () {
  const update: unknown = this.getUpdate();

  if (!isRecord(update)) {
    return;
  }

  await hashPasswordInUpdate(update);
});

userSchema.pre("save", function () {
  this.$locals.wasNew = this.isNew;
});


userSchema.post("save", async function () {
  if (this.$locals.wasNew !== true) {
    return;
  }

  try {
    await sendWelcomeMail({ to: this.email, firstName: this.firstName });
  } catch (error) {
    console.error("user: could not send the welcome email", error);
  }
});

userSchema.virtual("userName").set(function (value) {
  const parts = String(value).trim().split(/\s+/);
  this.firstName = parts[0] ?? "";
  this.lastName = parts.slice(1).join(" ");
}).get(function () {
  return `${this.firstName} ${this.lastName}`.trim();
})

userSchema.index(
  { username: "text", firstName: "text", lastName: "text", bio: "text" },
  { name: "user_search" }
);

userSchema.index({ status: 1, followersCount: -1 }, { name: "active_by_followers" });

userSchema.index({ createdAt: -1 }, { name: "newest_users" });

export type UserDocument = InferSchemaType<typeof userSchema>;

export const User = mongoose.model<IUser>("User", userSchema);
