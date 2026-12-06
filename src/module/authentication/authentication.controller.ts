import { type Router as routerType } from "express";
import { NextFunction, Request, Response, Router } from "express";
import { authenticationService } from "./authentication.service";

export const authenticationRouter: routerType = Router()
authenticationRouter.get("/health",
    (req: Request, res: Response, next: NextFunction) => {
        res.status(200).json({
            status: 200,
            success: "true",
            message: " welcom to authentication social-media API"
        })

    })

// authenticationRouter.get("/signup",
//     async (req: Request, res: Response, next: NextFunction) => {
//         let data = authenticationService.sginup()
//         res.status(200).json({
//             data: data
//         })
//     })

    authenticationRouter.get("/signup",authenticationService.sginup)

    