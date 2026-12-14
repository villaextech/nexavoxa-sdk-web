export { startCall, Call } from "./call";
export type {
  AgentState,
  CallEnded,
  CallEvents,
  CallStatus,
  EndReason,
  StartCallOptions,
} from "./call";
export { createCall, DEFAULT_BASE_URL } from "./api";
export type { CreateCallOptions, WebCall } from "./api";
export type { Transcript, TranscriptRole } from "./transcripts";
export type { Listener } from "./emitter";
export {
  NexaVoxaError,
  APIError,
  BadRequestError,
  AuthenticationError,
  InsufficientBalanceError,
  PermissionDeniedError,
  CaptchaFailedError,
  NotFoundError,
  ConflictError,
  UnprocessableEntityError,
  RateLimitError,
  InternalServerError,
  APIResponseValidationError,
  APIConnectionError,
  OriginNotAllowedError,
  MicrophoneError,
  CallConnectionError,
  BrowserRequiredError,
} from "./errors";
export type { ErrorBody, FieldError, MicrophoneErrorReason } from "./errors";
export { VERSION } from "./version";
