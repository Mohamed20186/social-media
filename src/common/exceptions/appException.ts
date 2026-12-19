
export class AppException extends Error {
  public readonly statusCode: number;

  constructor(
    message: string,
    statusCode: number = 500,
    options?: ErrorOptions
  ) {
    super(message, options);

    this.name = new.target.name;
    this.statusCode = statusCode;

    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// 400
export class BadRequestException extends AppException {
  constructor(message = "errors:bad_request", options?: ErrorOptions) {
    super(message, 400, options);
  }
}

// 401
export class UnauthorizedException extends AppException {
  constructor(message = "errors:unauthorized", options?: ErrorOptions) {
    super(message, 401, options);
  }
}

// 403
export class ForbiddenException extends AppException {
  constructor(message = "errors:forbidden", options?: ErrorOptions) {
    super(message, 403, options);
  }
}

// 404
export class NotFoundException extends AppException {
  constructor(message = "errors:not_found", options?: ErrorOptions) {
    super(message, 404, options);
  }
}

// 409
export class ConflictException extends AppException {
  constructor(message = "errors:conflict", options?: ErrorOptions) {
    super(message, 409, options);
  }
}

// 413
export class PayloadTooLargeException extends AppException {
  constructor(message = "errors:payload_too_large", options?: ErrorOptions) {
    super(message, 413, options);
  }
}

// 422
export class UnprocessableEntityException extends AppException {
  constructor(
    message = "errors:validation_failed",
    options?: ErrorOptions
  ) {
    super(message, 422, options);
  }
}

// 500
export class InternalServerErrorException extends AppException {
  constructor(
    message = "errors:internal_server_error",
    options?: ErrorOptions
  ) {
    super(message, 500, options);
  }
}
