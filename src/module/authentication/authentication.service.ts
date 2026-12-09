import type { NextFunction, Request, Response } from "express";
import { signupDto } from "../dto/sginup.dto";

export class AuthenticationService {
    constructor() {

    }
    sginup(data: signupDto){
        console.log({
            this: this
        })
    }
}




export const authenticationService = new AuthenticationService();