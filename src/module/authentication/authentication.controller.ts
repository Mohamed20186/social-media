import { type Router as routerType } from "express";
import { NextFunction, Request, Response, Router } from "express";
import { authenticationService } from "./authentication.service";
import { responseFormatterMiddeware } from "../../common/middleware/response.formatter.middeware";

export const authenticationRouter: routerType = Router()
authenticationRouter.get("/health",responseFormatterMiddeware((req: Request, res: Response, next: NextFunction) => {
        res.status(200).json({
            status: 200,
            success: "true",
            message: " welcom to authentication social-media API"
        })

    }))

authenticationRouter.post("/signup",
     responseFormatterMiddeware ((req: Request, res: Response, next: NextFunction) => {
        let data = authenticationService.sginup(req.body.data)
        
    })) 


    