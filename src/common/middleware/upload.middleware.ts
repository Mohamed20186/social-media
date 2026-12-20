
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { randomUUID } from "node:crypto";
import { mkdirSync, promises as fileSystem } from "node:fs";
import { relative, resolve, sep } from "node:path";
import multer, { MulterError } from "multer";
import { MAX_FILE_SIZE_MB, UPLOAD_DIR } from "../../config/config.service";
import { STORAGE_APPROACH_ENUM } from "../enum";
import {
  AppException,
  BadRequestException,
  InternalServerErrorException,
  PayloadTooLargeException,
} from "../exceptions/appException";
import { makeTranslator } from "../utils";

declare global {
  namespace Express {
    namespace Multer {
      interface File {
        detectedMimeType?: string;
      }
    }
  }
}

export type UploadedFile = Express.Multer.File;

export const FILE_TYPES = {
  images: ["image/jpeg", "image/png"],
  pdf: ["application/pdf"],
} as const satisfies Record<string, readonly string[]>;

export const ATTACHMENT_TYPES: readonly string[] = [
  ...FILE_TYPES.images,
  ...FILE_TYPES.pdf,
];

export const UPLOAD_URL_PREFIX = "/uploads";

const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "application/pdf": ".pdf",
};

export interface UploadOptions {
  folder?: string;
  types?: readonly string[];
  maxFileSizeMb?: number;
  storageApproach?: STORAGE_APPROACH_ENUM;
}

export interface ProcessOptions {
  types?: readonly string[];
  required?: boolean;
}

const uploadRoot: string = resolve(UPLOAD_DIR);

const destinationFor = (folder: string): string => {
  const destination = resolve(uploadRoot, folder);

  if (destination !== uploadRoot && !destination.startsWith(uploadRoot + sep)) {
    throw new InternalServerErrorException("upload:upload_failed");
  }

  return destination;
};

const languageOf = (req: Request): string => {
  const language = req.res?.locals.language;

  return typeof language === "string" ? language : "en";
};


const translate = (
  req: Request,
  key: string,
  params?: Record<string, unknown>,
): string => makeTranslator(languageOf(req))(key, params);

const toUploadException = (
  error: unknown,
  req: Request,
  limits: { field: string; maxFileSizeMb: number; maxFiles: number },
): Error => {
  if (error instanceof AppException) {
    return error;
  }

  if (!(error instanceof MulterError)) {
    return error instanceof Error
      ? error
      : new InternalServerErrorException("upload:upload_failed");
  }

  switch (error.code) {
    case "LIMIT_FILE_SIZE":
      return new PayloadTooLargeException(
        translate(req, "upload:too_large", { size: `${limits.maxFileSizeMb} MB` }),
      );

    case "LIMIT_FILE_COUNT":
      return new BadRequestException(
        translate(req, "upload:too_many_files", { max: limits.maxFiles }),
      );

    case "LIMIT_UNEXPECTED_FILE":
      if (error.field === limits.field) {
        return new BadRequestException(
          translate(req, "upload:too_many_files", { max: limits.maxFiles }),
        );
      }

      return new BadRequestException(
        translate(req, "upload:unexpected_file", { field: error.field ?? "" }),
      );

    case "LIMIT_PART_COUNT":
    case "LIMIT_FIELD_KEY":
    case "LIMIT_FIELD_VALUE":
    case "LIMIT_FIELD_COUNT":
    case "MISSING_FIELD_NAME":
      return new BadRequestException("upload:invalid_form");

    default:
      return new BadRequestException("upload:upload_failed");
  }
};

const buildStorage = (
  storageApproach: STORAGE_APPROACH_ENUM,
  folder: string,
): multer.StorageEngine => {
  switch (storageApproach) {
    case STORAGE_APPROACH_ENUM.memory:
      return multer.memoryStorage();

    case STORAGE_APPROACH_ENUM.disk: {
      const destination = destinationFor(folder);

      return multer.diskStorage({
        destination: (
          req: Request,
          file: Express.Multer.File,
          callback: (error: Error | null, destination: string) => void,
        ): void => {
          try {
            mkdirSync(destination, { recursive: true });
            callback(null, destination);
          } catch (error) {
            callback(
              error instanceof Error
                ? error
                : new InternalServerErrorException("upload:upload_failed"),
              "",
            );
          }
        },

        filename: (
          req: Request,
          file: Express.Multer.File,
          callback: (error: Error | null, filename: string) => void,
        ): void => {
          const extension = MIME_EXTENSIONS[file.mimetype] ?? "";
          callback(null, `${randomUUID()}${extension}`);
        },
      });
    }

    default: {
      const unreachable: never = storageApproach;
      throw new InternalServerErrorException(
        `Unsupported storage approach: ${String(unreachable)}`,
      );
    }
  }
};

export const createUploader = ({
  folder = "general",
  types = FILE_TYPES.images,
  maxFileSizeMb = MAX_FILE_SIZE_MB,
  storageApproach = STORAGE_APPROACH_ENUM.disk,
}: UploadOptions = {}): multer.Multer => {
  const storage = buildStorage(storageApproach, folder);

  const fileFilter = (
    req: Request,
    file: Express.Multer.File,
    callback: multer.FileFilterCallback,
  ): void => {
    if (!types.includes(file.mimetype)) {
      callback(new BadRequestException("upload:invalid_type"));
      return;
    }

    callback(null, true);
  };

  return multer({
    storage,
    fileFilter,
    limits: {
      fileSize: maxFileSizeMb * 1024 * 1024,
    },
  });
};

const guard = (
  handler: RequestHandler,
  limits: { field: string; maxFileSizeMb: number; maxFiles: number },
): RequestHandler => {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res, (error?: unknown): void => {
      if (!error) {
        next();
        return;
      }

      next(toUploadException(error, req, limits));
    });
  };
};

export const uploadSingle = (
  field: string,
  { maxFileSizeMb = MAX_FILE_SIZE_MB, ...options }: UploadOptions = {},
): RequestHandler =>
  guard(createUploader({ ...options, maxFileSizeMb }).single(field), {
    field,
    maxFileSizeMb,
    maxFiles: 1,
  });

export const uploadArray = (
  field: string,
  maxFiles: number,
  { maxFileSizeMb = MAX_FILE_SIZE_MB, ...options }: UploadOptions = {},
): RequestHandler =>
  guard(createUploader({ ...options, maxFileSizeMb }).array(field, maxFiles), {
    field,
    maxFiles,
    maxFileSizeMb,
  });

export const uploadedFiles = (req: Request): UploadedFile[] => {
  if (req.file) {
    return [req.file];
  }

  const files = req.files;

  if (!files) {
    return [];
  }

  if (Array.isArray(files)) {
    return files;
  }

  return Object.values(files).flat();
};

export const publicUrlOf = (file: { path: string }): string => {
  const pathFromRoot = relative(uploadRoot, resolve(file.path)).split(sep).join("/");

  return `${UPLOAD_URL_PREFIX}/${pathFromRoot}`;
};

export const removeUploadedFile = async (url: string): Promise<void> => {
  const fileName = url.startsWith(`${UPLOAD_URL_PREFIX}/`)
    ? url.slice(UPLOAD_URL_PREFIX.length + 1)
    : null;

  if (!fileName) {
    return;
  }

  const filePath = resolve(uploadRoot, fileName);

  if (!filePath.startsWith(uploadRoot + sep)) {
    return;
  }

  await fileSystem.unlink(filePath).catch((): void => undefined);
};

const checkFile = async (
  file: UploadedFile,
  types: readonly string[],
): Promise<{ mime: string; ext: string }> => {
  if (!file.path && !file.buffer) {
    throw new BadRequestException("upload:no_file");
  }

  const { fileTypeFromBuffer, fileTypeFromFile } = await import("file-type");
  const detected = file.path
    ? await fileTypeFromFile(file.path)
    : await fileTypeFromBuffer(file.buffer);

  if (
    !detected ||
    !types.includes(detected.mime) ||
    detected.mime !== file.mimetype
  ) {
    throw new BadRequestException("upload:invalid_type");
  }

  return detected;
};

export const processFile = ({
  types = FILE_TYPES.images,
  required = true,
}: ProcessOptions = {}): RequestHandler => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const files = uploadedFiles(req);

    if (files.length === 0) {
      if (required) {
        next(new BadRequestException("upload:no_file"));
        return;
      }

      next();
      return;
    }

    try {
      const detected = await Promise.all(
        files.map((file) => checkFile(file, types)),
      );

      for (const [index, file] of files.entries()) {
        const real = detected[index];

        if (!real) {
          continue;
        }

        file.detectedMimeType = real.mime;

        if (file.path && file.filename && file.destination) {
          const base = file.filename.replace(/\.[^.]+$/, "");
          const realName = `${base}.${real.ext}`;

          if (file.filename !== realName) {
            const realPath = resolve(file.destination, realName);
            await fileSystem.rename(file.path, realPath);
            file.filename = realName;
            file.path = realPath;
          }
        }
      }

      next();
    } catch (error) {
      await discardUploadedFiles(req);
      next(
        error instanceof Error
          ? error
          : new BadRequestException("upload:invalid_type"),
      );
    }
  };
};

export const discardUploadedFiles = async (req: Request): Promise<void> => {
  await Promise.all(
    uploadedFiles(req).map((file) => {
      if (!file.path) {
        return Promise.resolve();
      }

      return fileSystem.unlink(file.path).catch((): void => undefined);
    }),
  );

  req.file = undefined;
  req.files = undefined;
};
