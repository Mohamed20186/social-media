import { Router } from "express";
import type { Request, Response, Router as RouterType } from "express";
import { authenticationMiddleware } from "../../common/middleware/authentication.middleware";
import { responseFormatterMiddeware } from "../../common/middleware/response.formatter.middeware";
import {
  getValidated,
  validationMiddleware,
} from "../../common/middleware/validation.middleware";
import { makeTranslator, type Translator } from "../../common/utils";
import { authenticationService } from "./authentication.service";
import { loginSchema, signupSchema } from "./authentication.validation";

export const authenticationRouter: RouterType = Router();


const translator = (res: Response): Translator =>
  makeTranslator(
    typeof res.locals.language === "string" ? res.locals.language : "en",
  );

authenticationRouter.get(
  "/health",
  responseFormatterMiddeware(() => {
    return {
      status: 200,
      message: "welcom to authentication social-media API",
      data: {},
    };
  }),
);

authenticationRouter.post(
  "/signup",
  validationMiddleware(signupSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { body } = getValidated<typeof signupSchema>(req);

    const user = await authenticationService.signup(body);

    return { status: 201, message: translator(res)("auth:signup_success"), data: user };
  }),
);

authenticationRouter.post(
  "/login",
  validationMiddleware(loginSchema),
  responseFormatterMiddeware(async (req: Request, res: Response) => {
    const { body } = getValidated<typeof loginSchema>(req);

    const result = await authenticationService.login(body);

    return { status: 200, message: translator(res)("auth:login_success"), data: result };
  }),
);

authenticationRouter.get(
  "/me",
  authenticationMiddleware,
  responseFormatterMiddeware((req: Request, res: Response) => {
    return {
      status: 200,
      message: translator(res)("user:profile_fetched"),
      data: req.user,
    };
  }),
);