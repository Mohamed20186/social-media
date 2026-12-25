import { Router } from "express";
import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
  Router as RouterType,
} from "express";
import { ROLE_ENUM, STORAGE_APPROACH_ENUM } from "../../common/enum";
import { UnauthorizedException } from "../../common/exceptions/appException";
import { authenticationMiddleware } from "../../common/middleware/authentication.middleware";
import { authorize } from "../../common/middleware/authorization.middleware";
import { responseFormatterMiddeware } from "../../common/middleware/response.formatter.middeware";
import {
  discardUploadedFiles,
  FILE_TYPES,
  processFile,
  uploadSingle,
} from "../../common/middleware/upload.middleware";
import {
  getValidated,
  validationMiddleware,
} from "../../common/middleware/validation.middleware";
import { makeTranslator, type Translator } from "../../common/utils";
import { userService, type UserActor } from "./user.service";
import {
  adminBlueVerifySchema,
  adminUpdateRoleSchema,
  adminUpdateStatusSchema,
  deleteAccountSchema,
  searchUsersSchema,
  suggestionsQuerySchema,
  updateProfileSchema,
  updateUserLanguageSchema,
  updateUserPrivacySchema,
  uploadImageSchema,
  userIdParamSchema,
  userIdWithPaginationSchema,
  usernameParamSchema,
  userPaginationQuerySchema,
} from "./user.validation";

export const userRouter: RouterType = Router();

const translator = (res: Response): Translator =>
  makeTranslator(
    typeof res.locals.language === "string" ? res.locals.language : "en",
  );

const currentActor = (req: Request): UserActor => {
  const user = req.user;

  if (!user?.id) {
    throw new UnauthorizedException("errors:unauthorized");
  }

  return {
    id: user.id,
    role: user.role,
  };
};

const validateImage: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  validationMiddleware(uploadImageSchema)(req, res, (error?: unknown): void => {
    if (!error) {
      next();
      return;
    }

    void discardUploadedFiles(req).then(() => next(error));
  });
};

const singleImageUpload = (field: string): RequestHandler[] => [
  uploadSingle(field, {
    storageApproach: STORAGE_APPROACH_ENUM.memory,
    types: FILE_TYPES.images,
  }),
  processFile({ types: FILE_TYPES.images }),
  validateImage,
];

userRouter.use(authenticationMiddleware);

const getMyProfileHandler = responseFormatterMiddeware(
  async (req: Request, res: Response) => {
    const profile = await userService.getMyProfile(currentActor(req).id);

    return {
      status: 200,
      message: translator(res)("user:profile_fetched"),
      data: { user: profile },
    };
  },
);

userRouter.get("/profile", getMyProfileHandler);
userRouter.get("/me", getMyProfileHandler);

userRouter.patch(
  "/profile",
  validationMiddleware(updateProfileSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { body } = getValidated<typeof updateProfileSchema>(req);

    const result = await userService.updateProfile(currentActor(req).id, body);

    return {
      status: 200,
      message: translator(res)("user:profile_updated"),
      data: result,
    };
  }),
);

userRouter.patch(
  "/privacy",
  validationMiddleware(updateUserPrivacySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { body } = getValidated<typeof updateUserPrivacySchema>(req);

    const result = await userService.updatePrivacy({
      userId: currentActor(req).id,
      isPrivate: body.isPrivate,
      autoAcceptPending: body.autoAcceptPending,
    });

    return {
      status: 200,
      message: translator(res)("user:privacy_updated"),
      data: result,
    };
  }),
);

userRouter.patch(
  "/language",
  validationMiddleware(updateUserLanguageSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { body } = getValidated<typeof updateUserLanguageSchema>(req);

    const result = await userService.updateLanguage({
      userId: currentActor(req).id,
      preferredLanguage: body.preferredLanguage,
    });

    return {
      status: 200,
      message: translator(res)("user:language_updated"),
      data: result,
    };
  }),
);

userRouter.post(
  "/image",
  ...singleImageUpload("image"),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    if (!req.file) {
      throw new UnauthorizedException("upload:no_file");
    }

    const user = await userService.uploadImage({
      userId: currentActor(req).id,
      file: req.file,
    });

    return {
      status: 200,
      message: translator(res)("user:avatar_updated"),
      data: { image: user.image ?? null },
    };
  }),
);

userRouter.delete(
  "/image",
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const user = await userService.removeImage(currentActor(req).id);

    return {
      status: 200,
      message: translator(res)("user:avatar_deleted"),
      data: { image: user.image ?? null },
    };
  }),
);

userRouter.post(
  "/cover-image",
  ...singleImageUpload("coverImage"),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    if (!req.file) {
      throw new UnauthorizedException("upload:no_file");
    }

    const user = await userService.uploadCoverImage({
      userId: currentActor(req).id,
      file: req.file,
    });

    return {
      status: 200,
      message: translator(res)("user:cover_updated"),
      data: { coverImage: user.coverImage ?? null },
    };
  }),
);

userRouter.delete(
  "/cover-image",
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const user = await userService.removeCoverImage(currentActor(req).id);

    return {
      status: 200,
      message: translator(res)("user:cover_deleted"),
      data: { coverImage: user.coverImage ?? null },
    };
  }),
);

userRouter.patch(
  "/deactivate",
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    await userService.deactivateAccount(currentActor(req).id);

    return {
      status: 200,
      message: translator(res)("user:account_deactivated"),
      data: {},
    };
  }),
);

userRouter.delete(
  "/account",
  validationMiddleware(deleteAccountSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { body } = getValidated<typeof deleteAccountSchema>(req);

    await userService.deleteAccount({
      userId: currentActor(req).id,
      password: body.password,
    });

    return {
      status: 200,
      message: translator(res)("user:account_deleted"),
      data: {},
    };
  }),
);

userRouter.get(
  "/search",
  validationMiddleware(searchUsersSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof searchUsersSchema>(req);

    const result = await userService.searchUsers({
      viewer: currentActor(req),
      q: query.q,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("user:users_fetched"),
      data: result,
    };
  }),
);

userRouter.get(
  "/suggestions",
  validationMiddleware(suggestionsQuerySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof suggestionsQuerySchema>(req);

    const users = await userService.getSuggestedUsers({
      viewer: currentActor(req),
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("user:suggestions_fetched"),
      data: { items: users },
    };
  }),
);

userRouter.get(
  "/friends",
  validationMiddleware(userPaginationQuerySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof userPaginationQuerySchema>(req);
    const actor = currentActor(req);

    const result = await userService.getUserFriends({
      viewer: actor,
      targetUserId: actor.id,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("follow:friends_fetched"),
      data: result,
    };
  }),
);

userRouter.get(
  "/blocked",
  validationMiddleware(userPaginationQuerySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof userPaginationQuerySchema>(req);

    const result = await userService.getBlockedUsers({
      viewerId: currentActor(req).id,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("user:blocked_list_fetched"),
      data: result,
    };
  }),
);

userRouter.get(
  "/friend-requests/incoming",
  validationMiddleware(userPaginationQuerySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof userPaginationQuerySchema>(req);

    const result = await userService.getIncomingRequests({
      viewerId: currentActor(req).id,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("follow:requests_fetched"),
      data: result,
    };
  }),
);

userRouter.get(
  "/friend-requests/outgoing",
  validationMiddleware(userPaginationQuerySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof userPaginationQuerySchema>(req);

    const result = await userService.getOutgoingRequests({
      viewerId: currentActor(req).id,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("follow:requests_fetched"),
      data: result,
    };
  }),
);

userRouter.patch(
  "/friend-requests/:userId/accept",
  validationMiddleware(userIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof userIdParamSchema>(req);

    const friendship = await userService.acceptFriendRequest({
      viewerId: currentActor(req).id,
      requesterUserId: params.userId,
    });

    return {
      status: 200,
      message: translator(res)("follow:request_accepted"),
      data: { friendship },
    };
  }),
);

userRouter.patch(
  "/friend-requests/:userId/reject",
  validationMiddleware(userIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof userIdParamSchema>(req);

    const friendship = await userService.rejectFriendRequest({
      viewerId: currentActor(req).id,
      requesterUserId: params.userId,
    });

    return {
      status: 200,
      message: translator(res)("follow:request_rejected"),
      data: { friendship },
    };
  }),
);

userRouter.delete(
  "/friend-requests/:userId",
  validationMiddleware(userIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof userIdParamSchema>(req);

    await userService.cancelFriendRequest({
      viewerId: currentActor(req).id,
      recipientUserId: params.userId,
    });

    return {
      status: 200,
      message: translator(res)("follow:request_cancelled"),
      data: {},
    };
  }),
);

userRouter.get(
  "/username/:username",
  validationMiddleware(usernameParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof usernameParamSchema>(req);

    const user = await userService.getProfileByUsername({
      viewer: currentActor(req),
      username: params.username,
    });

    return {
      status: 200,
      message: translator(res)("user:profile_fetched"),
      data: { user },
    };
  }),
);

userRouter.get(
  "/:userId",
  validationMiddleware(userIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof userIdParamSchema>(req);

    const user = await userService.getProfileById({
      viewer: currentActor(req),
      targetUserId: params.userId,
    });

    return {
      status: 200,
      message: translator(res)("user:profile_fetched"),
      data: { user },
    };
  }),
);

userRouter.get(
  "/:userId/friends",
  validationMiddleware(userIdWithPaginationSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, query } = getValidated<typeof userIdWithPaginationSchema>(
      req,
    );

    const result = await userService.getUserFriends({
      viewer: currentActor(req),
      targetUserId: params.userId,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("follow:friends_fetched"),
      data: result,
    };
  }),
);

userRouter.post(
  "/:userId/friend-request",
  validationMiddleware(userIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof userIdParamSchema>(req);

    const result = await userService.connectWithUser({
      viewerId: currentActor(req).id,
      targetUserId: params.userId,
      instantOnPublic: false,
    });

    return {
      status: result.state === "pending" ? 201 : 200,
      message: translator(res)(
        result.state === "accepted"
          ? "follow:request_accepted"
          : "follow:request_sent",
      ),
      data: result,
    };
  }),
);

userRouter.post(
  "/:userId/follow",
  validationMiddleware(userIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof userIdParamSchema>(req);

    const result = await userService.connectWithUser({
      viewerId: currentActor(req).id,
      targetUserId: params.userId,
      instantOnPublic: true,
    });

    return {
      status: result.state === "pending" ? 201 : 200,
      message: translator(res)(
        result.state === "accepted"
          ? "follow:follow_success"
          : "follow:request_sent",
      ),
      data: result,
    };
  }),
);

const disconnectHandler = responseFormatterMiddeware(
  async (req: Request, res: Response) => {
    const { params } = getValidated<typeof userIdParamSchema>(req);

    const result = await userService.disconnectFromUser({
      viewerId: currentActor(req).id,
      targetUserId: params.userId,
    });

    return {
      status: 200,
      message: translator(res)(
        result.removedState === "pending"
          ? "follow:request_cancelled"
          : "follow:unfollow_success",
      ),
      data: result,
    };
  },
);

userRouter.delete(
  "/:userId/friend",
  validationMiddleware(userIdParamSchema),
  disconnectHandler,
);

userRouter.delete(
  "/:userId/follow",
  validationMiddleware(userIdParamSchema),
  disconnectHandler,
);

userRouter.post(
  "/:userId/block",
  validationMiddleware(userIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof userIdParamSchema>(req);

    await userService.blockUser({
      viewerId: currentActor(req).id,
      targetUserId: params.userId,
    });

    return {
      status: 200,
      message: translator(res)("user:block_success"),
      data: {},
    };
  }),
);

userRouter.delete(
  "/:userId/block",
  validationMiddleware(userIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof userIdParamSchema>(req);

    await userService.unblockUser({
      viewerId: currentActor(req).id,
      targetUserId: params.userId,
    });

    return {
      status: 200,
      message: translator(res)("user:unblock_success"),
      data: {},
    };
  }),
);

userRouter.patch(
  "/:userId/status",
  authorize(ROLE_ENUM.ADMIN),
  validationMiddleware(adminUpdateStatusSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof adminUpdateStatusSchema>(req);

    const user = await userService.adminUpdateStatus({
      adminId: currentActor(req).id,
      targetUserId: params.userId,
      status: body.status,
    });

    return {
      status: 200,
      message: translator(res)("user:status_updated"),
      data: { user },
    };
  }),
);

userRouter.patch(
  "/:userId/role",
  authorize(ROLE_ENUM.ADMIN),
  validationMiddleware(adminUpdateRoleSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof adminUpdateRoleSchema>(req);

    const user = await userService.adminUpdateRole({
      adminId: currentActor(req).id,
      targetUserId: params.userId,
      role: body.role,
    });

    return {
      status: 200,
      message: translator(res)("user:role_updated"),
      data: { user },
    };
  }),
);

userRouter.patch(
  "/:userId/blue-verify",
  authorize(ROLE_ENUM.ADMIN),
  validationMiddleware(adminBlueVerifySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof adminBlueVerifySchema>(req);

    const user = await userService.adminUpdateBlueVerify({
      targetUserId: params.userId,
      isBlueVerified: body.isBlueVerified,
    });

    return {
      status: 200,
      message: translator(res)("user:verification_badge_updated"),
      data: { user },
    };
  }),
);
