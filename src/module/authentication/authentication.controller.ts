
import { type Router as routerType } from "express";
import { NextFunction, Request, Response, Router } from "express";
import { authenticationService } from "./authentication.service";
import { signupSchema } from "./authentication.validation";
import { responseFormatterMiddeware } from "../../common/middleware/response.formatter.middeware";
import {
  getValidated,
  validationMiddleware,
} from "../../common/middleware/validation.middleware";

export const authenticationRouter: routerType = Router()
authenticationRouter.get("/health",responseFormatterMiddeware((req: Request, res: Response, next: NextFunction) => {
        res.status(200).json({
            status: 200,
            success: "true",
            message: " welcom to authentication social-media API"
        })

    }))

authenticationRouter.post("/signup",
     validationMiddleware(signupSchema),
     responseFormatterMiddeware ((req: Request, res: Response, next: NextFunction) => {
        const { body } = getValidated<typeof signupSchema>(req)

        authenticationService.sginup(body)
    })) 