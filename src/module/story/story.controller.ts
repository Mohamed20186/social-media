import { Router } from "express";
import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
  Router as RouterType,
} from "express";
import { MulterError } from "multer";
import type { z } from "zod";
import { STORAGE_APPROACH_ENUM } from "../../common/enum";
import {
  AppException,
  BadRequestException,
  InternalServerErrorException,
  PayloadTooLargeException,
  UnauthorizedException,
} from "../../common/exceptions/appException";
import { authenticationMiddleware } from "../../common/middleware/authentication.middleware";
import { responseFormatterMiddeware } from "../../common/middleware/response.formatter.middeware";
import {
  createUploader,
  discardUploadedFiles,
  FILE_TYPES,
  processFile,
  uploadedFiles,
} from "../../common/middleware/upload.middleware";
import {
  getValidated,
  validationMiddleware,
} from "../../common/middleware/validation.middleware";
import { makeTranslator, type Translator } from "../../common/utils";
import { MAX_FILE_SIZE_MB } from "../../config";
import { storyService } from "./story.service";
import {
  createStorySchema,
  storyIdParamSchema,
  storyViewersQuerySchema,
  userStoriesParamSchema,
} from "./story.validation";

export const storyRouter: RouterType = Router();

const translator = (res: Response): Translator =>
  makeTranslator(
    typeof res.locals.language === "string" ? res.locals.language : "en",
  );

const currentUserId = (req: Request): string => {
  const userId = req.user?.id;

  if (!userId) {
    throw new UnauthorizedException("errors:unauthorized");
  }

  return userId;
};

const rawStoryImageHandler = createUploader({
  storageApproach: STORAGE_APPROACH_ENUM.memory,
  types: FILE_TYPES.images,
  maxFileSizeMb: MAX_FILE_SIZE_MB,
}).fields([
  { name: "media", maxCount: 1 },
  { name: "image", maxCount: 1 },
]);

const uploadStoryImageField: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  rawStoryImageHandler(req, res, (error?: unknown): void => {
    const t = translator(res);

    if (error) {
      if (error instanceof AppException) {
        next(error);
        return;
      }

      if (error instanceof MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          next(
            new PayloadTooLargeException(
              t("upload:too_large", { size: `${MAX_FILE_SIZE_MB} MB` }),
            ),
          );
          return;
        }

        if (
          error.code === "LIMIT_UNEXPECTED_FILE" &&
          (error.field === "media" || error.field === "image")
        ) {
          next(
            new BadRequestException(
              t("upload:too_many_files", { max: 1 }),
            ),
          );
          return;
        }

        if (error.code === "LIMIT_UNEXPECTED_FILE") {
          next(
            new BadRequestException(
              t("upload:unexpected_file", { field: error.field ?? "" }),
            ),
          );
          return;
        }

        next(new BadRequestException("upload:invalid_form"));
        return;
      }

      next(
        error instanceof Error
          ? error
          : new InternalServerErrorException("upload:upload_failed"),
      );
      return;
    }

    const files = uploadedFiles(req);

    if (files.length > 1) {
      void discardUploadedFiles(req).then(() =>
        next(
          new BadRequestException(
            t("upload:too_many_files", { max: 1 }),
          ),
        ),
      );
      return;
    }

    req.file = files[0];
    req.files = undefined;
    next();
  });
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

storyRouter.use(authenticationMiddleware);

storyRouter.post(
  "/",
  uploadStoryImageField,
  processFile({ types: FILE_TYPES.images, required: false }),
  validateWithCleanup(createStorySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { body } = getValidated<typeof createStorySchema>(req);

    const story = await storyService.createStory({
      viewerId: currentUserId(req),
      type: body.type,
      content: body.content,
      backgroundColor: body.backgroundColor,
      privacy: body.privacy,
      mentions: body.mentions,
      file: req.file,
    });

    return {
      status: 201,
      message: translator(res)("story:created"),
      data: { story },
    };
  }),
);

storyRouter.get(
  "/tray",
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const tray = await storyService.getStoryTray(currentUserId(req));

    return {
      status: 200,
      message: translator(res)("story:tray_fetched"),
      data: { items: tray },
    };
  }),
);

storyRouter.get(
  "/me",
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const stories = await storyService.getMyStories(currentUserId(req));

    return {
      status: 200,
      message: translator(res)("story:list_fetched"),
      data: { items: stories, storyCount: stories.length },
    };
  }),
);

storyRouter.get(
  "/user/:userId",
  validationMiddleware(userStoriesParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof userStoriesParamSchema>(req);

    const stories = await storyService.getUserStories({
      viewerId: currentUserId(req),
      targetUserId: params.userId,
    });

    return {
      status: 200,
      message: translator(res)("story:list_fetched"),
      data: { items: stories, storyCount: stories.length },
    };
  }),
);

storyRouter.get(
  "/:storyId",
  validationMiddleware(storyIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof storyIdParamSchema>(req);

    const story = await storyService.getStoryById({
      viewerId: currentUserId(req),
      storyId: params.storyId,
    });

    return {
      status: 200,
      message: translator(res)("story:fetched"),
      data: { story },
    };
  }),
);

storyRouter.post(
  "/:storyId/view",
  validationMiddleware(storyIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof storyIdParamSchema>(req);

    const result = await storyService.recordStoryView({
      viewerId: currentUserId(req),
      storyId: params.storyId,
    });

    return {
      status: 200,
      message: translator(res)("story:viewed"),
      data: result,
    };
  }),
);

storyRouter.get(
  "/:storyId/viewers",
  validationMiddleware(storyViewersQuerySchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params, query } = getValidated<typeof storyViewersQuerySchema>(req);

    const result = await storyService.listStoryViewers({
      viewerId: currentUserId(req),
      storyId: params.storyId,
      page: query.page,
      limit: query.limit,
    });

    return {
      status: 200,
      message: translator(res)("story:viewers_fetched"),
      data: result,
    };
  }),
);

storyRouter.delete(
  "/:storyId",
  validationMiddleware(storyIdParamSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { params } = getValidated<typeof storyIdParamSchema>(req);

    const result = await storyService.deleteStory({
      viewerId: currentUserId(req),
      storyId: params.storyId,
    });

    return {
      status: 200,
      message: translator(res)("story:deleted"),
      data: result,
    };
  }),
);
