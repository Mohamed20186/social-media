import type { NextFunction, Request, Response } from "express";
import { AppException } from "../exceptions/appException";
import i18next from "../../config/i18n";
import { ZodError } from "zod";

export const errorHandlerMiddleware = (
  err: AppException,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const key = err.message || "errors:internal_server_error";
  if (err instanceof ZodError) {
    err.message = JSON.parse(err.message)
  }
  res.status(err.statusCode || 500).json({
    message: i18next.t(key, { lng: res.locals.language }),
    ...(process.env.NODE_ENV !== "production" ? { stack: err.stack } : {}),
  });
};