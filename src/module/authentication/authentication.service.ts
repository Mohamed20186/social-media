import type { NextFunction, Request, Response } from "express";

export class AuthenticationService {
    constructor() {

    }
    sginup(){
        console.log({
            this: this
        })
    }
}




export const authenticationService = new AuthenticationService();