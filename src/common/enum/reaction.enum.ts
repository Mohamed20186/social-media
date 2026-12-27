export enum REACTION_TYPE_ENUM {
  LIKE = 0,
  LOVE = 1,
  CARE = 2,
  HAHA = 3,
  WOW = 4,
  SAD = 5,
  ANGRY = 6,
}

export enum REACTION_TARGET_ENUM {
  POST = "Post",
  COMMENT = "Comment",
}

export type ReactionLabel =
  | "like"
  | "love"
  | "care"
  | "haha"
  | "wow"
  | "sad"
  | "angry";

export const REACTION_META: Readonly<
  Record<
    REACTION_TYPE_ENUM,
    { label: ReactionLabel; emoji: string; enName: string; arName: string }
  >
> = {
  [REACTION_TYPE_ENUM.LIKE]: {
    label: "like",
    emoji: "👍",
    enName: "Like",
    arName: "إعجاب",
  },
  [REACTION_TYPE_ENUM.LOVE]: {
    label: "love",
    emoji: "❤️",
    enName: "Love",
    arName: "حب",
  },
  [REACTION_TYPE_ENUM.CARE]: {
    label: "care",
    emoji: "🤗",
    enName: "Care",
    arName: "دعم",
  },
  [REACTION_TYPE_ENUM.HAHA]: {
    label: "haha",
    emoji: "😂",
    enName: "Haha",
    arName: "ضحك",
  },
  [REACTION_TYPE_ENUM.WOW]: {
    label: "wow",
    emoji: "😮",
    enName: "Wow",
    arName: "دهشة",
  },
  [REACTION_TYPE_ENUM.SAD]: {
    label: "sad",
    emoji: "😢",
    enName: "Sad",
    arName: "حزن",
  },
  [REACTION_TYPE_ENUM.ANGRY]: {
    label: "angry",
    emoji: "😡",
    enName: "Angry",
    arName: "غضب",
  },
};

export const REACTION_LABEL_TO_ENUM: Readonly<
  Record<ReactionLabel, REACTION_TYPE_ENUM>
> = {
  like: REACTION_TYPE_ENUM.LIKE,
  love: REACTION_TYPE_ENUM.LOVE,
  care: REACTION_TYPE_ENUM.CARE,
  haha: REACTION_TYPE_ENUM.HAHA,
  wow: REACTION_TYPE_ENUM.WOW,
  sad: REACTION_TYPE_ENUM.SAD,
  angry: REACTION_TYPE_ENUM.ANGRY,
};
