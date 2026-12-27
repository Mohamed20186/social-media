import { Router } from "express";
import type {
  Request,
  RequestHandler,
  Response,
  Router as RouterType,
} from "express";
import { UnauthorizedException } from "../../common/exceptions/appException";
import { authenticationMiddleware } from "../../common/middleware/authentication.middleware";
import { responseFormatterMiddeware } from "../../common/middleware/response.formatter.middeware";
import {
  getValidated,
  validationMiddleware,
} from "../../common/middleware/validation.middleware";
import { makeTranslator, type Translator } from "../../common/utils";
import { commentService, type CommentViewer } from "./comment.service";
import {
  createCommentReplySchema,
  createPostCommentSchema,
  deleteCommentSchema,
  listCommentRepliesSchema,
  listPostCommentsSchema,
  updateCommentSchema,
} from "./comment.validation";

export const commentRouter: RouterType = Router();

const translator = (res: Response): Translator =>
  makeTranslator(
    typeof res.locals.language === "string" ? res.locals.language : "en",
  );

const currentViewer = (req: Request): CommentViewer => {
  const user = req.user;

  if (!user?.id) {
    throw new UnauthorizedException("errors:unauthorized");
  }

  return {
    id: user.id,
    role: user.role,
  };
};

export const createPostCommentMiddlewares: RequestHandler[] = [
  validationMiddleware(createPostCommentSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof createPostCommentSchema>(req);

    const comment = await commentService.createPostComment({
      viewer: currentViewer(req),
      postId: params.postId,
      content: body.content,
      mentions: body.mentions,
    });

    return {
      status: 201,
      message: translator(res)("comment:created"),
      data: { comment },
    };
  }),
];

export const listPostCommentsMiddlewares: RequestHandler[] = [
  validationMiddleware(listPostCommentsSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, query } = getValidated<typeof listPostCommentsSchema>(req);

    const result = await commentService.listPostComments({
      viewer: currentViewer(req),
      postId: params.postId,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
    });

    return {
      status: 200,
      message: translator(res)("comment:fetched"),
      data: result,
    };
  }),
];

commentRouter.use(authenticationMiddleware);

commentRouter.post(
  "/:commentId/replies",
  validationMiddleware(createCommentReplySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof createCommentReplySchema>(req);

    const reply = await commentService.createReply({
      viewer: currentViewer(req),
      commentId: params.commentId,
      content: body.content,
      mentions: body.mentions,
    });

    return {
      status: 201,
      message: translator(res)("comment:reply_created"),
      data: { comment: reply },
    };
  }),
);

commentRouter.get(
  "/:commentId/replies",
  validationMiddleware(listCommentRepliesSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, query } = getValidated<typeof listCommentRepliesSchema>(
      req,
    );

    const result = await commentService.listReplies({
      viewer: currentViewer(req),
      commentId: params.commentId,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
    });

    return {
      status: 200,
      message: translator(res)("comment:replies_fetched"),
      data: result,
    };
  }),
);

commentRouter.patch(
  "/:commentId",
  validationMiddleware(updateCommentSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, body } = getValidated<typeof updateCommentSchema>(req);

    const comment = await commentService.updateComment({
      viewer: currentViewer(req),
      commentId: params.commentId,
      content: body.content,
      mentions: body.mentions,
    });

    return {
      status: 200,
      message: translator(res)("comment:updated"),
      data: { comment },
    };
  }),
);

commentRouter.delete(
  "/:commentId",
  validationMiddleware(deleteCommentSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof deleteCommentSchema>(req);

    const result = await commentService.deleteComment({
      viewer: currentViewer(req),
      commentId: params.commentId,
    });

    return {
      status: 200,
      message: translator(res)("comment:deleted"),
      data: result,
    };
  }),
);
