export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'DOMAIN_RULE_VIOLATION'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface FieldError {
  field: string;
  message: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: ApiErrorCode;
    message: string;
    requestId: string;
    fieldErrors?: FieldError[];
  };
}

export class DomainError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly fieldErrors?: FieldError[];

  constructor(
    code: ApiErrorCode,
    message: string,
    status = 400,
    fieldErrors?: FieldError[],
  ) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

export function createApiErrorEnvelope(
  code: ApiErrorCode,
  message: string,
  requestId: string,
  fieldErrors?: FieldError[],
): ApiErrorEnvelope {
  return {
    error: {
      code,
      message,
      requestId,
      ...(fieldErrors && fieldErrors.length > 0 ? { fieldErrors } : {}),
    },
  };
}
