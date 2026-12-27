import { Router } from "express";
import type { Request, Response, Router as RouterType } from "express";
import { UnauthorizedException } from "../../common/exceptions/appException";
import { authenticationMiddleware } from "../../common/middleware/authentication.middleware";
import { responseFormatterMiddeware } from "../../common/middleware/response.formatter.middeware";
import {
  getValidated,
  validationMiddleware,
} from "../../common/middleware/validation.middleware";
import { makeTranslator, type Translator } from "../../common/utils";
import type { ReactionMutationAction } from "../../repository/reaction.repository";
import { reactionService, type ReactionViewer } from "./reaction.service";
import {
  listMyReactionsSchema,
  listPostReactionsSchema,
  postReactionBodySchema,
  removePostReactionSchema,
} from "./reaction.validation";

export const reactionRouter: RouterType = Router();

const translator = (res: Response): Translator =>
  makeTranslator(
    typeof res.locals.language === "string" ? res.locals.language : "en",
  );

const currentViewer = (req: Request): ReactionViewer => {
  const user = req.user;

  if (!user?.id) {
    throw new UnauthorizedException("errors:unauthorized");
  }

  return {
    id: user.id,
    role: user.role,
  };
};

export const reactionMessageKeyFor = (action: ReactionMutationAction): string => {
  switch (action) {
    case "added":
      return "post:reaction_added";
    case "updated":
    case "unchanged":
      return "post:reaction_updated";
    case "removed":
      return "post:reaction_removed";
  }
};

reactionRouter.get(
  "/types",
  responseFormatterMiddeware((_req: Request, res: Response) => {
    return {
      status: 200,
      message: translator(res)("post:reactions_fetched"),
      data: { items: reactionService.getAvailableReactions() },
    };
  }),
);

reactionRouter.use(authenticationMiddleware);

reactionRouter.get(
  "/me",
  validationMiddleware(listMyReactionsSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { query } = getValidated<typeof listMyReactionsSchema>(req);

    const result = await reactionService.listMyReactions({
      viewerId: currentViewer(req).id,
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

reactionRouter.patch(
  "/post/:postId",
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

const setReactionHandler = responseFormatterMiddeware(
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

reactionRouter.post(
  "/post/:postId",
  validationMiddleware(postReactionBodySchema),
  setReactionHandler,
);

reactionRouter.put(
  "/post/:postId",
  validationMiddleware(postReactionBodySchema),
  setReactionHandler,
);

reactionRouter.delete(
  "/post/:postId",
  validationMiddleware(removePostReactionSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof removePostReactionSchema>(req);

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

reactionRouter.get(
  "/post/:postId",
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
