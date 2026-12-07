import { Request, Response, NextFunction } from "express";

const supported = ["en", "ar"];

export const languageMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const fromQuery = typeof req.query.lang === "string" ? req.query.lang : undefined;
  const fromHeader = req.headers["accept-language"]?.split(",")[0]?.split("-")[0];

  res.locals.language =
    [fromQuery, fromHeader].find((l) => l && supported.includes(l)) ?? "en";

  next();
};