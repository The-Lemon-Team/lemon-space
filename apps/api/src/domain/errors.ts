export type DomainErrorCode =
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'FORBIDDEN'
  | 'CONFLICT'
  | 'TASK_CLOSED'
  | 'NO_FREE_SLOT'
  | 'ALREADY_DONE_TODAY'
  | 'CHARACTER_BUSY'
  | 'CHARACTER_STATIONED'
  | 'BREAKER_OPEN'
  | 'BAD_STATE';

const STATUS: Record<DomainErrorCode, number> = {
  NOT_FOUND: 404,
  VALIDATION: 400,
  FORBIDDEN: 403,
  CONFLICT: 409,
  TASK_CLOSED: 409,
  NO_FREE_SLOT: 409,
  ALREADY_DONE_TODAY: 409,
  CHARACTER_BUSY: 409,
  CHARACTER_STATIONED: 409,
  BREAKER_OPEN: 429,
  BAD_STATE: 409,
};

export class DomainError extends Error {
  readonly httpStatus: number;
  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
    this.httpStatus = STATUS[code];
  }
}
