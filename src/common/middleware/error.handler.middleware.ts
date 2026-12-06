
import type { NextFunction, Request, Response } from "express";
import { AppException } from "../exceptions/appException";

export const errorHandlerMiddleware = (
  err: AppException,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  res.status(err.statusCode || 500).json({
    message: err.message || "Internal Server Error",
    ...(process.env.NODE_ENV !== "production"
      ? { stack: err.stack }
      : {}),
  });
};
