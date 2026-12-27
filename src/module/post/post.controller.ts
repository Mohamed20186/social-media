import { Router } from "express";
import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
  Router as RouterType,
} from "express";
import type { z } from "zod";
import { STORAGE_APPROACH_ENUM } from "../../common/enum";
import { UnauthorizedException } from "../../common/exceptions/appException";
import { authenticationMiddleware } from "../../common/middleware/authentication.middleware";
import { responseFormatterMiddeware } from "../../common/middleware/response.formatter.middeware";
import {
  ATTACHMENT_TYPES,
  discardUploadedFiles,
  processFile,
  uploadArray,
  uploadedFiles,
} from "../../common/middleware/upload.middleware";
import {
  getValidated,
  validationMiddleware,
} from "../../common/middleware/validation.middleware";
import { makeTranslator, type Translator } from "../../common/utils";
import { MAX_POST_ATTACHMENTS } from "../../database/model/post.model";
import {
  createPostCommentMiddlewares,
  listPostCommentsMiddlewares,
} from "../comment/comment.controller";
import { reactionMessageKeyFor } from "../reaction/reaction.controller";
import { reactionService } from "../reaction/reaction.service";
import {
  listPostReactionsSchema,
  postReactionBodySchema,
} from "../reaction/reaction.validation";
import { postService, type ViewerActor } from "./post.service";
import {
  archivedPostsQuerySchema,
  createPostSchema,
  exploreQuerySchema,
  feedQuerySchema,
  hashtagPostsSchema,
  postIdParamSchema,
  postLikesListSchema,
  searchPostsSchema,
  sharePostSchema,
  togglePostCommentsSchema,
  togglePostPinSchema,
  updatePostPrivacySchema,
  updatePostSchema,
  userPostsSchema,
} from "./post.validation";

export const postRouter: RouterType = Router();

const translator = (res: Response): Translator =>
  makeTranslator(
    typeof res.locals.language === "string" ? res.locals.language : "en",
  );

const currentViewer = (req: Request): ViewerActor => {
  const user = req.user;

  if (!user?.id) {
    throw new UnauthorizedException("errors:unauthorized");
  }

  return {
    id: user.id,
    role: user.role,
  };
};

const validateWithCleanup = <S extends z.ZodType>(
  schemaFactory: (t: Translator) => S,
): RequestHandler => {
  return (req: Request, res: Response, next: NextFunction): void => {
    validationMiddleware(schemaFactory)(req, res, (error?: unknown): void => {
      if (!error) {
        next();
        return;
      }

      void discardUploadedFiles(req).then(() => next(error));
    });
  };
};

const uploadPostAttachments: RequestHandler[] = [
  uploadArray("attachments", MAX_POST_ATTACHMENTS, {
    storageApproach: STORAGE_APPROACH_ENUM.memory,
    types: ATTACHMENT_TYPES,
  }),
  processFile({
    types: ATTACHMENT_TYPES,
    required: false,
  }),
];

postRouter.use(authenticationMiddleware);

postRouter.post(
  "/",
  ...uploadPostAttachments,
  validateWithCleanup(createPostSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { body } = getValidated<typeof createPostSchema>(req);

    const post = await postService.createPost({
      viewer: currentViewer(req),
      content: body.content,
      privacy: body.privacy,
      mentions: body.mentions,
      allowComments: body.allowComments,
      files: uploadedFiles(req),
    });

    return {
      status: 201,
      message: translator(res)("post:created"),
      data: { post },
    };
  }),
);

postRouter.get(
  "/feed",
  validationMiddleware(feedQuerySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof feedQuerySchema>(req);

    const result = await postService.getHomeFeed({
      viewer: currentViewer(req),
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("post:list_fetched"),
      data: result,
    };
  }),
);

postRouter.get(
  "/explore",
  validationMiddleware(exploreQuerySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof exploreQuerySchema>(req);

    const result = await postService.getExploreFeed({
      viewer: currentViewer(req),
      page: query.page,
      limit: query.limit,
      sort: query.sort,
      hashtag: query.hashtag,
    });

    return {
      status: 200,
      message: translator(res)("post:list_fetched"),
      data: result,
    };
  }),
);

postRouter.get(
  "/search",
  validationMiddleware(searchPostsSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof searchPostsSchema>(req);

    const result = await postService.searchPosts({
      viewer: currentViewer(req),
      q: query.q,
      hashtag: query.hashtag,
      authorId: query.authorId,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("post:list_fetched"),
      data: result,
    };
  }),
);

postRouter.get(
  "/saved",
  validationMiddleware(feedQuerySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof feedQuerySchema>(req);

    const result = await postService.getSavedPosts({
      viewer: currentViewer(req),
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("post:list_fetched"),
      data: result,
    };
  }),
);

postRouter.get(
  "/mentions",
  validationMiddleware(feedQuerySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof feedQuerySchema>(req);

    const result = await postService.getMentionedPosts({
      viewer: currentViewer(req),
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("post:list_fetched"),
      data: result,
    };
  }),
);

postRouter.get(
  "/archived",
  validationMiddleware(archivedPostsQuerySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof archivedPostsQuerySchema>(req);

    const result = await postService.getArchivedPosts({
      viewer: currentViewer(req),
      page: query.page,
      limit: query.limit,
      state: query.state,
    });

    return {
      status: 200,
      message: translator(res)("post:list_fetched"),
      data: result,
    };
  }),
);

postRouter.get(
  "/hashtag/:tag",
  validationMiddleware(hashtagPostsSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, query } = getValidated<typeof hashtagPostsSchema>(req);

    const result = await postService.getHashtagPosts({
      viewer: currentViewer(req),
      tag: params.tag,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("post:list_fetched"),
      data: result,
    };
  }),
);

postRouter.get(
  "/user/:userId",
  validationMiddleware(userPostsSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, query } = getValidated<typeof userPostsSchema>(req);

    const result = await postService.getUserPosts({
      viewer: currentViewer(req),
      targetUserId: params.userId,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("post:list_fetched"),
      data: result,
    };
  }),
);

postRouter.get(
  "/:postId",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const post = await postService.getPostById({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)("post:fetched"),
      data: { post },
    };
  }),
);

postRouter.patch(
  "/:postId",
  ...uploadPostAttachments,
  validateWithCleanup(updatePostSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof updatePostSchema>(req);

    const post = await postService.updatePost({
      viewer: currentViewer(req),
      postId: params.postId,
      content: body.content,
      privacy: body.privacy,
      mentions: body.mentions,
      allowComments: body.allowComments,
      removeAttachmentKeys: body.removeAttachmentKeys,
      files: uploadedFiles(req),
    });

    return {
      status: 200,
      message: translator(res)("post:updated"),
      data: { post },
    };
  }),
);

postRouter.patch(
  "/:postId/privacy",
  validationMiddleware(updatePostPrivacySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof updatePostPrivacySchema>(req);

    const post = await postService.updatePrivacy({
      viewer: currentViewer(req),
      postId: params.postId,
      privacy: body.privacy,
    });

    return {
      status: 200,
      message: translator(res)("post:privacy_updated"),
      data: { post },
    };
  }),
);

postRouter.post("/:postId/comments", ...createPostCommentMiddlewares);

postRouter.get("/:postId/comments", ...listPostCommentsMiddlewares);

postRouter.patch(
  "/:postId/comments",
  validationMiddleware(togglePostCommentsSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof togglePostCommentsSchema>(req);

    const result = await postService.toggleComments({
      viewer: currentViewer(req),
      postId: params.postId,
      allowComments: body.allowComments,
    });

    return {
      status: 200,
      message: translator(res)(
        result.allowComments ? "post:comments_enabled" : "post:comments_disabled",
      ),
      data: result,
    };
  }),
);

postRouter.patch(
  "/:postId/pin",
  validationMiddleware(togglePostPinSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof togglePostPinSchema>(req);

    const result = await postService.togglePin({
      viewer: currentViewer(req),
      postId: params.postId,
      isPinned: body.isPinned,
    });

    return {
      status: 200,
      message: translator(res)(
        result.isPinned ? "post:pinned" : "post:unpinned",
      ),
      data: result,
    };
  }),
);

postRouter.post(
  "/:postId/share",
  validationMiddleware(sharePostSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof sharePostSchema>(req);

    const post = await postService.sharePost({
      viewer: currentViewer(req),
      postId: params.postId,
      content: body.content,
      privacy: body.privacy,
      mentions: body.mentions,
      allowComments: body.allowComments,
    });

    return {
      status: 201,
      message: translator(res)("post:shared"),
      data: { post },
    };
  }),
);

postRouter.patch(
  "/:postId/like",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const result = await postService.toggleLike({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)(result.liked ? "post:liked" : "post:unliked"),
      data: result,
    };
  }),
);

postRouter.post(
  "/:postId/like",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const result = await postService.likePost({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)("post:liked"),
      data: result,
    };
  }),
);

postRouter.delete(
  "/:postId/like",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const result = await postService.unlikePost({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)("post:unliked"),
      data: result,
    };
  }),
);

postRouter.get(
  "/:postId/likes",
  validationMiddleware(postLikesListSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, query } = getValidated<typeof postLikesListSchema>(req);

    const result = await postService.getPostLikes({
      viewer: currentViewer(req),
      postId: params.postId,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("post:likes_fetched"),
      data: result,
    };
  }),
);

postRouter.patch(
  "/:postId/reaction",
  validationMiddleware(postReactionBodySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof postReactionBodySchema>(req);

    const result = await reactionService.reactToPost({
      viewer: currentViewer(req),
      postId: params.postId,
      type: body.type,
      toggleIfSame: true,
    });

    return {
      status: 200,
      message: translator(res)(reactionMessageKeyFor(result.action)),
      data: result,
    };
  }),
);

const setPostReactionHandler = responseFormatterMiddeware(
  async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof postReactionBodySchema>(req);

    const result = await reactionService.reactToPost({
      viewer: currentViewer(req),
      postId: params.postId,
      type: body.type,
      toggleIfSame: false,
    });

    return {
      status: result.action === "added" ? 201 : 200,
      message: translator(res)(reactionMessageKeyFor(result.action)),
      data: result,
    };
  },
);

postRouter.post(
  "/:postId/reaction",
  validationMiddleware(postReactionBodySchema),
  setPostReactionHandler,
);

postRouter.put(
  "/:postId/reaction",
  validationMiddleware(postReactionBodySchema),
  setPostReactionHandler,
);

postRouter.delete(
  "/:postId/reaction",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const result = await reactionService.removePostReaction({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)("post:reaction_removed"),
      data: result,
    };
  }),
);

postRouter.get(
  "/:postId/reactions",
  validationMiddleware(listPostReactionsSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, query } = getValidated<typeof listPostReactionsSchema>(req);

    const result = await reactionService.listPostReactions({
      viewer: currentViewer(req),
      postId: params.postId,
      type: query.type,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("post:reactions_fetched"),
      data: result,
    };
  }),
);

postRouter.patch(
  "/:postId/save",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const result = await postService.toggleSave({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)(result.saved ? "post:saved" : "post:unsaved"),
      data: result,
    };
  }),
);

postRouter.post(
  "/:postId/save",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const result = await postService.savePost({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)("post:saved"),
      data: result,
    };
  }),
);

postRouter.delete(
  "/:postId/save",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const result = await postService.unsavePost({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)("post:unsaved"),
      data: result,
    };
  }),
);

postRouter.patch(
  "/:postId/freeze",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const post = await postService.freezePost({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)("post:frozen"),
      data: { post },
    };
  }),
);

postRouter.patch(
  "/:postId/unfreeze",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const post = await postService.unfreezePost({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)("post:unfrozen"),
      data: { post },
    };
  }),
);

postRouter.delete(
  "/:postId",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const result = await postService.softDeletePost({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)("post:deleted"),
      data: result,
    };
  }),
);

postRouter.patch(
  "/:postId/restore",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const post = await postService.restorePost({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)("post:restored"),
      data: { post },
    };
  }),
);

postRouter.delete(
  "/:postId/permanent",
  validationMiddleware(postIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof postIdParamSchema>(req);

    const result = await postService.permanentDeletePost({
      viewer: currentViewer(req),
      postId: params.postId,
    });

    return {
      status: 200,
      message: translator(res)("post:permanently_deleted"),
      data: result,
    };
  }),
);
