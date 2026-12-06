import type { NextFunction, Request, Response } from "express";

export class AuthenticationService {
    constructor() {

    }
    sginup = (req: Request, res: Response, next: NextFunction) => {
        console.log({
            this: this
        })
    }
}




export const authenticationService = new AuthenticationService();