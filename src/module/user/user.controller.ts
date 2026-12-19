import { Router } from "express";
import type { NextFunction, Request, Response, Router as RouterType } from "express";
import { UnauthorizedException } from "../../common/exceptions/appException";
import { authenticationMiddleware } from "../../common/middleware/authentication.middleware";
import { responseFormatterMiddeware } from "../../common/middleware/response.formatter.middeware";
import {
  discardUploadedFiles,
  FILE_TYPES,
  processFile,
  publicUrlOf,
  uploadSingle,
} from "../../common/middleware/upload.middleware";
import {
  getValidated,
  validationMiddleware,
} from "../../common/middleware/validation.middleware";
import { makeTranslator, type Translator } from "../../common/utils";
import { userService } from "./user.service";
import { uploadImageSchema } from "./user.validation";

export const userRouter: RouterType = Router();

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

const validateImage = (req: Request, res: Response, next: NextFunction): void => {
  validationMiddleware(uploadImageSchema)(req, res, (error?: unknown): void => {
    if (!error) {
      next();
      return;
    }

    void discardUploadedFiles(req).then(() => next(error));
  });
};

userRouter.post(
  "/image",
  authenticationMiddleware,
  uploadSingle("image", { folder: "users", types: FILE_TYPES.images }),
  processFile({ types: FILE_TYPES.images }),
  validateImage,
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { file } = getValidated<typeof uploadImageSchema>(req);

    const user = await userService.uploadImage({
      userId: currentUserId(req),
      image: publicUrlOf(file),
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
  authenticationMiddleware,
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const user = await userService.removeImage(currentUserId(req));

    return {
      status: 200,
      message: translator(res)("user:avatar_deleted"),
      data: { image: user.image ?? null },
    };
  }),
);
