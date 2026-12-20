import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type DeleteObjectCommandOutput,
  type GetObjectCommandOutput,
  type ListObjectsV2CommandOutput,
  type ObjectCannedACL,
  type PutObjectCommandInput,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createReadStream, promises as fileSystem, type ReadStream } from "node:fs";
import { basename, extname } from "node:path";
import {
  AWS_ACCESS_KEY_ID,
  AWS_REGION,
  AWS_S3_BUCKET_NAME,
  AWS_S3_KEY_PREFIX,
  AWS_S3_PRESIGNED_EXPIRES_IN,
  AWS_S3_PUBLIC_BASE_URL,
  AWS_SECRET_ACCESS_KEY,
} from "../../config";
import { STORAGE_APPROACH_ENUM } from "../enum";
import {
  BadRequestException,
  InternalServerErrorException,
} from "../exceptions/appException";
import type { UploadedFile } from "../middleware/upload.middleware";

const S3_DELETE_BATCH_LIMIT = 1000;
const MIN_MULTIPART_SIZE_MB = 5;

const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/svg+xml": ".svg",
  "application/pdf": ".pdf",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "audio/mpeg": ".mp3",
  "audio/wav": ".wav",
};

export interface UploadSingleFileParams {
  file: UploadedFile;
  folder?: string;
  bucket?: string;
  acl?: ObjectCannedACL;
  storageApproach?: STORAGE_APPROACH_ENUM;
  cleanupLocal?: boolean;
}

export interface UploadLargeFileParams extends UploadSingleFileParams {
  partSizeMb?: number;
  queueSize?: number;
}

export interface UploadMultipleFilesParams {
  files: UploadedFile[];
  folder?: string;
  bucket?: string;
  acl?: ObjectCannedACL;
  storageApproach?: STORAGE_APPROACH_ENUM;
  useLargeUpload?: boolean;
  cleanupLocal?: boolean;
}

export interface CreatePresignedUploadUrlParams {
  contentType: string;
  originalname?: string;
  folder?: string;
  bucket?: string;
  expiresInSeconds?: number;
}

export interface PresignedUploadUrlResult {
  url: string;
  key: string;
}

export interface CreatePresignedGetUrlParams {
  key: string;
  bucket?: string;
  expiresInSeconds?: number;
  download?: boolean;
  downloadName?: string;
}

export interface GetS3FileParams {
  key: string;
  bucket?: string;
}

export interface DeleteS3FileParams {
  key: string;
  bucket?: string;
}

export interface DeleteS3FilesParams {
  keys: string[];
  bucket?: string;
  quiet?: boolean;
}

export interface ListS3FilesParams {
  folder?: string;
  bucket?: string;
  maxKeys?: number;
  continuationToken?: string;
}

export interface DeleteS3FolderParams {
  folder: string;
  bucket?: string;
  quiet?: boolean;
}

let s3Client: S3Client | null = null;

const readS3Credentials = (): {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
} => {
  if (!AWS_REGION || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
    throw new Error(
      "AWS_REGION, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY are missing from the environment",
    );
  }

  return {
    region: AWS_REGION,
    accessKeyId: AWS_ACCESS_KEY_ID,
    secretAccessKey: AWS_SECRET_ACCESS_KEY,
  };
};

const resolveBucket = (bucket?: string): string => {
  const resolved = (bucket ?? AWS_S3_BUCKET_NAME)?.trim();

  if (!resolved) {
    throw new Error("AWS_S3_BUCKET_NAME is missing from the environment");
  }

  return resolved;
};

export const getS3Client = (): S3Client => {
  if (s3Client) {
    return s3Client;
  }

  const { region, accessKeyId, secretAccessKey } = readS3Credentials();

  s3Client = new S3Client({
    region,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });

  return s3Client;
};

const normalizePathSegments = (input: string, allowEmpty = false): string => {
  const normalized = input
    .replace(/\\/g, "/")
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/{2,}/g, "/");

  if (!normalized) {
    if (allowEmpty) {
      return "";
    }

    throw new BadRequestException("upload:invalid_form");
  }

  const segments = normalized.split("/");

  if (
    segments.some(
      (segment) =>
        segment.length === 0 ||
        segment === "." ||
        segment === ".." ||
        /[\u0000-\u001F\u007F]/.test(segment),
    )
  ) {
    throw new BadRequestException("upload:invalid_form");
  }

  return segments.join("/");
};

const resolveExtension = (
  contentType: string,
  originalname?: string,
): string => {
  const mapped = MIME_EXTENSIONS[contentType.toLowerCase()];

  if (mapped) {
    return mapped;
  }

  if (originalname) {
    const rawExt = extname(originalname).toLowerCase();

    if (/^\.[a-z0-9]{1,10}$/.test(rawExt)) {
      return rawExt;
    }
  }

  return "";
};

const buildObjectKey = ({
  folder = "general",
  contentType,
  originalname,
}: {
  folder?: string;
  contentType: string;
  originalname?: string;
}): string => {
  const cleanPrefix = AWS_S3_KEY_PREFIX
    ? normalizePathSegments(AWS_S3_KEY_PREFIX, true)
    : "";
  const cleanFolder = normalizePathSegments(folder, true);
  const extension = resolveExtension(contentType, originalname);
  const fileName = `${randomUUID()}${extension}`;

  return [cleanPrefix, cleanFolder, fileName].filter(Boolean).join("/");
};

const withPrefix = (folder: string): string => {
  const cleanPrefix = AWS_S3_KEY_PREFIX
    ? normalizePathSegments(AWS_S3_KEY_PREFIX, true)
    : "";
  const cleanFolder = normalizePathSegments(folder, true);

  return [cleanPrefix, cleanFolder].filter(Boolean).join("/");
};

const openFileBody = (
  file: UploadedFile,
  storageApproach: STORAGE_APPROACH_ENUM,
): { body: Buffer | ReadStream; stream: ReadStream | null } => {
  switch (storageApproach) {
    case STORAGE_APPROACH_ENUM.memory: {
      if (file.buffer) {
        return { body: file.buffer, stream: null };
      }

      if (file.path) {
        const stream = createReadStream(file.path);
        return { body: stream, stream };
      }

      throw new BadRequestException("upload:no_file");
    }

    case STORAGE_APPROACH_ENUM.disk: {
      if (file.path) {
        const stream = createReadStream(file.path);
        return { body: stream, stream };
      }

      if (file.buffer) {
        return { body: file.buffer, stream: null };
      }

      throw new BadRequestException("upload:no_file");
    }

    default: {
      const unreachable: never = storageApproach;
      throw new InternalServerErrorException(
        `Unsupported storage approach: ${String(unreachable)}`,
      );
    }
  }
};

const releaseAndCleanupFile = async (
  file: UploadedFile,
  stream: ReadStream | null,
  cleanupLocal: boolean,
): Promise<void> => {
  if (stream && !stream.closed) {
    stream.destroy();
    await once(stream, "close").catch((): void => undefined);
  }

  if (cleanupLocal && file.path) {
    await fileSystem.unlink(file.path).catch((): void => undefined);
  }
};

const buildPutInput = ({
  bucket,
  key,
  body,
  file,
  acl,
}: {
  bucket: string;
  key: string;
  body: Buffer | ReadStream;
  file: UploadedFile;
  acl?: ObjectCannedACL;
}): PutObjectCommandInput => {
  const contentType =
    file.detectedMimeType ?? (file.mimetype || "application/octet-stream");
  const contentLength = Buffer.isBuffer(body) ? body.byteLength : file.size;

  return {
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentType: contentType,
    ...(typeof contentLength === "number" && contentLength >= 0
      ? { ContentLength: contentLength }
      : {}),
    ...(acl ? { ACL: acl } : {}),
  };
};

export const s3PublicUrl = (key: string, bucket?: string): string => {
  const normalizedKey = normalizePathSegments(key);
  const encodedKey = normalizedKey
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  if (AWS_S3_PUBLIC_BASE_URL?.trim()) {
    const base = AWS_S3_PUBLIC_BASE_URL.trim().replace(/\/+$/, "");
    return `${base}/${encodedKey}`;
  }

  const resolvedBucket = resolveBucket(bucket);
  const region = AWS_REGION?.trim();

  if (!region) {
    throw new Error("AWS_REGION is missing from the environment");
  }

  return `https://${resolvedBucket}.s3.${region}.amazonaws.com/${encodedKey}`;
};

export const extractS3Key = (keyOrUrl: string, bucket?: string): string => {
  const trimmed = keyOrUrl.trim();

  if (!/^https?:\/\//i.test(trimmed)) {
    return normalizePathSegments(trimmed);
  }

  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException("upload:invalid_form");
  }

  if (AWS_S3_PUBLIC_BASE_URL?.trim()) {
    const base = new URL(AWS_S3_PUBLIC_BASE_URL.trim().replace(/\/+$/, ""));

    if (parsed.origin === base.origin) {
      const basePath = base.pathname.replace(/\/+$/, "");
      const relativePath = parsed.pathname.startsWith(`${basePath}/`)
        ? parsed.pathname.slice(basePath.length + 1)
        : parsed.pathname;

      return normalizePathSegments(
        relativePath
          .split("/")
          .filter(Boolean)
          .map((segment) => decodeURIComponent(segment))
          .join("/"),
      );
    }
  }

  const resolvedBucket = (bucket ?? AWS_S3_BUCKET_NAME)?.trim();
  const decodedSegments = parsed.pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => decodeURIComponent(segment));

  if (
    resolvedBucket &&
    !parsed.hostname.startsWith(`${resolvedBucket}.`) &&
    decodedSegments[0] === resolvedBucket
  ) {
    decodedSegments.shift();
  }

  return normalizePathSegments(decodedSegments.join("/"));
};

export const uploadFile = async ({
  file,
  folder = "general",
  bucket,
  acl,
  storageApproach = STORAGE_APPROACH_ENUM.memory,
  cleanupLocal = true,
}: UploadSingleFileParams): Promise<string> => {
  const client = getS3Client();
  const resolvedBucket = resolveBucket(bucket);
  const contentType =
    file.detectedMimeType ?? (file.mimetype || "application/octet-stream");
  const key = buildObjectKey({
    folder,
    contentType,
    originalname: file.originalname,
  });

  const { body, stream } = openFileBody(file, storageApproach);

  try {
    const command = new PutObjectCommand(
      buildPutInput({
        bucket: resolvedBucket,
        key,
        body,
        file,
        ...(acl ? { acl } : {}),
      }),
    );

    await client.send(command);

    return key;
  } finally {
    await releaseAndCleanupFile(file, stream, cleanupLocal);
  }
};

export const uploadLargeFile = async ({
  file,
  folder = "general",
  bucket,
  acl,
  storageApproach = STORAGE_APPROACH_ENUM.disk,
  cleanupLocal = true,
  partSizeMb = MIN_MULTIPART_SIZE_MB,
  queueSize = 4,
}: UploadLargeFileParams): Promise<string> => {
  const client = getS3Client();
  const resolvedBucket = resolveBucket(bucket);
  const contentType =
    file.detectedMimeType ?? (file.mimetype || "application/octet-stream");
  const key = buildObjectKey({
    folder,
    contentType,
    originalname: file.originalname,
  });
  const effectivePartSizeMb = Math.max(MIN_MULTIPART_SIZE_MB, partSizeMb);

  const { body, stream } = openFileBody(file, storageApproach);

  try {
    const uploader = new Upload({
      client,
      partSize: effectivePartSizeMb * 1024 * 1024,
      queueSize: Math.max(1, Math.floor(queueSize)),
      leavePartsOnError: false,
      params: buildPutInput({
        bucket: resolvedBucket,
        key,
        body,
        file,
        ...(acl ? { acl } : {}),
      }),
    });

    const result = await uploader.done();

    if (!result.Key) {
      throw new InternalServerErrorException("upload:upload_failed");
    }

    return result.Key;
  } finally {
    await releaseAndCleanupFile(file, stream, cleanupLocal);
  }
};

export const uploadFiles = async ({
  files,
  folder = "general",
  bucket,
  acl,
  storageApproach = STORAGE_APPROACH_ENUM.memory,
  useLargeUpload = false,
  cleanupLocal = true,
}: UploadMultipleFilesParams): Promise<string[]> => {
  if (files.length === 0) {
    throw new BadRequestException("upload:no_file");
  }

  const uploadOne = useLargeUpload ? uploadLargeFile : uploadFile;

  const outcomes = await Promise.allSettled(
    files.map((file) =>
      uploadOne({
        file,
        folder,
        storageApproach,
        cleanupLocal,
        ...(bucket ? { bucket } : {}),
        ...(acl ? { acl } : {}),
      }),
    ),
  );

  const uploadedKeys: string[] = [];
  let firstError: unknown = null;

  for (const outcome of outcomes) {
    if (outcome.status === "fulfilled") {
      uploadedKeys.push(outcome.value);
    } else if (firstError === null) {
      firstError = outcome.reason;
    }
  }

  if (firstError !== null) {
    if (uploadedKeys.length > 0) {
      await deleteFiles({
        keys: uploadedKeys,
        quiet: true,
        ...(bucket ? { bucket } : {}),
      }).catch((): string[] => []);
    }

    throw firstError instanceof Error
      ? firstError
      : new InternalServerErrorException("upload:upload_failed");
  }

  return uploadedKeys;
};

export const createPresignedUploadUrl = async ({
  contentType,
  originalname,
  folder = "general",
  bucket,
  expiresInSeconds = AWS_S3_PRESIGNED_EXPIRES_IN,
}: CreatePresignedUploadUrlParams): Promise<PresignedUploadUrlResult> => {
  const trimmedType = contentType.trim();

  if (!trimmedType) {
    throw new BadRequestException("upload:invalid_type");
  }

  const client = getS3Client();
  const resolvedBucket = resolveBucket(bucket);
  const key = buildObjectKey({
    folder,
    contentType: trimmedType,
    ...(originalname ? { originalname } : {}),
  });

  const command = new PutObjectCommand({
    Bucket: resolvedBucket,
    Key: key,
    ContentType: trimmedType,
  });

  const url = await getSignedUrl(client, command, {
    expiresIn: expiresInSeconds,
  });

  return { url, key };
};

const buildDownloadDisposition = (downloadName: string): string => {
  const safeBase = basename(downloadName)
    .replace(/[\r\n"\\]/g, "_")
    .trim();
  const fallback = safeBase.replace(/[^\x20-\x7E]/g, "_") || "download";

  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(safeBase || fallback)}`;
};

export const createPresignedGetUrl = async ({
  key,
  bucket,
  expiresInSeconds = AWS_S3_PRESIGNED_EXPIRES_IN,
  download = false,
  downloadName,
}: CreatePresignedGetUrlParams): Promise<string> => {
  const client = getS3Client();
  const resolvedBucket = resolveBucket(bucket);
  const normalizedKey = normalizePathSegments(key);

  const effectiveDownloadName =
    downloadName?.trim() || (download ? basename(normalizedKey) : undefined);

  const command = new GetObjectCommand({
    Bucket: resolvedBucket,
    Key: normalizedKey,
    ...(effectiveDownloadName
      ? {
          ResponseContentDisposition: buildDownloadDisposition(
            effectiveDownloadName,
          ),
        }
      : {}),
  });

  return await getSignedUrl(client, command, {
    expiresIn: expiresInSeconds,
  });
};

export const getFile = async ({
  key,
  bucket,
}: GetS3FileParams): Promise<GetObjectCommandOutput> => {
  const client = getS3Client();
  const resolvedBucket = resolveBucket(bucket);
  const normalizedKey = normalizePathSegments(key);

  return await client.send(
    new GetObjectCommand({
      Bucket: resolvedBucket,
      Key: normalizedKey,
    }),
  );
};

export const deleteFile = async ({
  key,
  bucket,
}: DeleteS3FileParams): Promise<DeleteObjectCommandOutput> => {
  const client = getS3Client();
  const resolvedBucket = resolveBucket(bucket);
  const normalizedKey = extractS3Key(key, resolvedBucket);

  return await client.send(
    new DeleteObjectCommand({
      Bucket: resolvedBucket,
      Key: normalizedKey,
    }),
  );
};

export const deleteFiles = async ({
  keys,
  bucket,
  quiet = false,
}: DeleteS3FilesParams): Promise<string[]> => {
  if (keys.length === 0) {
    return [];
  }

  const client = getS3Client();
  const resolvedBucket = resolveBucket(bucket);
  const normalizedKeys = Array.from(
    new Set(keys.map((item) => extractS3Key(item, resolvedBucket))),
  );

  const deletedKeys: string[] = [];

  for (
    let offset = 0;
    offset < normalizedKeys.length;
    offset += S3_DELETE_BATCH_LIMIT
  ) {
    const batch = normalizedKeys.slice(offset, offset + S3_DELETE_BATCH_LIMIT);

    const response = await client.send(
      new DeleteObjectsCommand({
        Bucket: resolvedBucket,
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: quiet,
        },
      }),
    );

    if (quiet) {
      const failedKeys = new Set(
        (response.Errors ?? [])
          .map((err) => err.Key)
          .filter((item): item is string => typeof item === "string"),
      );

      for (const batchKey of batch) {
        if (!failedKeys.has(batchKey)) {
          deletedKeys.push(batchKey);
        }
      }
    } else {
      for (const entry of response.Deleted ?? []) {
        if (entry.Key) {
          deletedKeys.push(entry.Key);
        }
      }
    }
  }

  return deletedKeys;
};

export const listDirectoryFiles = async ({
  folder = "",
  bucket,
  maxKeys,
  continuationToken,
}: ListS3FilesParams = {}): Promise<ListObjectsV2CommandOutput> => {
  const client = getS3Client();
  const resolvedBucket = resolveBucket(bucket);
  const prefix = folder ? `${withPrefix(folder)}/` : withPrefix("");

  return await client.send(
    new ListObjectsV2Command({
      Bucket: resolvedBucket,
      ...(prefix ? { Prefix: prefix } : {}),
      ...(typeof maxKeys === "number" && maxKeys > 0
        ? { MaxKeys: maxKeys }
        : {}),
      ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
    }),
  );
};

export const deleteFolderByPrefix = async ({
  folder,
  bucket,
  quiet = false,
}: DeleteS3FolderParams): Promise<string[]> => {
  const cleanFolder = normalizePathSegments(folder);
  const resolvedBucket = resolveBucket(bucket);
  const deletedKeys: string[] = [];
  let continuationToken: string | undefined;

  do {
    const page = await listDirectoryFiles({
      folder: cleanFolder,
      bucket: resolvedBucket,
      ...(continuationToken ? { continuationToken } : {}),
    });

    const pageKeys = (page.Contents ?? [])
      .map((item) => item.Key)
      .filter((item): item is string => typeof item === "string");

    if (pageKeys.length > 0) {
      const removed = await deleteFiles({
        keys: pageKeys,
        bucket: resolvedBucket,
        quiet,
      });
      deletedKeys.push(...removed);
    }

    continuationToken = page.IsTruncated
      ? page.NextContinuationToken
      : undefined;
  } while (continuationToken);

  return deletedKeys;
};

export const cloudService = {
  getS3Client,
  s3PublicUrl,
  extractS3Key,
  uploadFile,
  uploadLargeFile,
  uploadFiles,
  createPresignedUploadUrl,
  createPresignedGetUrl,
  getFile,
  deleteFile,
  deleteFiles,
  listDirectoryFiles,
  deleteFolderByPrefix,
} as const;
