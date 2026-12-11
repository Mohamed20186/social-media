import type { NextFunction, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { UnprocessableEntityException } from "../exceptions/appException";
import { makeTranslator, type Translator } from "../utils";

declare global {
  namespace Express {
    interface Request {
      validate?: unknown;
    }
  }
}

export type ValidationIssue = {
  field: string;
  message: string;
};

export class ValidationException extends UnprocessableEntityException {
  public readonly errors: ValidationIssue[];

  constructor(errors: ValidationIssue[], message?: string) {
    super(message ?? ValidationException.toMessage(errors));
    this.errors = errors;
  }

  private static toMessage(errors: ValidationIssue[]): string {
    return errors
      .map((issue) =>
        issue.field ? `${issue.message} (${issue.field})` : issue.message,
      )
      .join("; ");
  }
}

type RequestWithFiles = Request & {
  files?: unknown;
  file?: unknown;
};

export const validationMiddleware = <S extends z.ZodType>(
  schemaFactory: (t: Translator) => S
): RequestHandler => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const language =
      typeof res.locals.language === "string" ? res.locals.language : "en";

    const t = makeTranslator(language);
    const schema = schemaFactory(t);
    const { files, file } = req as RequestWithFiles;

    const result = schema.safeParse({
      params: req.params,
      body: req.body,
      query: req.query,
      headers: req.headers,
      files,
      file,
    });

    if (!result.success) {
      const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }));

      next(
        new ValidationException(
          issues,
          issues.length > 0 ? undefined : t("errors:validation_failed"),
        ),
      );
      return;
    }

    req.validate = result.data;
    next();
  };
};

export const getValidated = <F extends (t: Translator) => z.ZodType>(
  req: Request,
): z.infer<ReturnType<F>> => req.validate as z.infer<ReturnType<F>>;
