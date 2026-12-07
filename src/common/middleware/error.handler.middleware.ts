
import type { NextFunction, Request, Response } from "express";
import { AppException } from "../exceptions/appException";

export const errorHandlerMiddleware = (
  err: AppException,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const key = err.message || "errors:intrnal_server_error"
  res.status(err.statusCode || 500).json({
    message: req.t(key),
    ...(process.env.NODE_ENV !== "production"
      ? { stack: err.stack }
      : {}),
  });
};
