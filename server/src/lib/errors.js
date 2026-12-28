export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details) {
    super(422, 'VALIDATION_ERROR', message, details);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends AppError {
  constructor(entity = 'Resource') {
    super(404, 'NOT_FOUND', `${entity} not found.`);
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends AppError {
  constructor(message) {
    super(409, 'CONFLICT', message);
    this.name = 'ConflictError';
  }
}

export class ProviderNotConfiguredError extends AppError {
  constructor(message = 'The device management provider is not configured.') {
    super(503, 'PROVIDER_NOT_CONFIGURED', message);
    this.name = 'ProviderNotConfiguredError';
  }
}

export class ProviderApiError extends AppError {
  constructor(message, providerStatus = null, providerBody = null) {
    super(502, 'PROVIDER_API_ERROR', message);
    this.name = 'ProviderApiError';
    this.providerStatus = providerStatus;
    this.providerBody = providerBody;
  }
}
