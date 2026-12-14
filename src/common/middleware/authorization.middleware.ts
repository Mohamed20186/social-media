import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ROLE_ENUM } from "../enum";
import {
ForbiddenException,
InternalServerErrorException,
} from "../exceptions/appException";

export const authorize = (...allowedRoles: ROLE_ENUM[]): RequestHandler => {
if (allowedRoles.length === 0) {
throw new Error("authorize() needs at least one role");
}

return (req: Request, res: Response, next: NextFunction): void => {
if (!req.auth || !req.user) {
next(new InternalServerErrorException("errors:internal_server_error"));
return;
}

if (!allowedRoles.includes(req.user.role)) {
next(new ForbiddenException("errors:forbidden"));
return;
}

next();
};
};