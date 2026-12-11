import type { NextFunction, Request, Response } from "express";
import type { SignupBody } from "./authentication.validation";

export class AuthenticationService {
    constructor() {

    }
    sginup(data: SignupBody){
        console.log({
            this: this
        })
    }
}




export const authenticationService = new AuthenticationService();