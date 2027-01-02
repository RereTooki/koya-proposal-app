/** Codes raised by the database functions, with what the user should be told. */
const messages = {
  NOT_AUTHENTICATED: "Your session has ended. Sign in again to continue.",
  NOT_ALLOWED: "Your account does not have permission to do this.",
  NOT_FOUND: "This proposal does not exist, or you do not have access to it.",
  VERSION_CONFLICT: "Someone saved a newer version. Your changes were not saved. Compare them with the current version, then save again.",
  STALE_VERSION: "This proposal changed after you opened it. Nothing was approved. Reload and review the current version.",
  SELF_APPROVAL: "You cannot decide on a proposal that you own or edited. Ask another approver.",
  ALREADY_DECIDED: "A decision has already been recorded for this version. Nothing was changed.",
  ALREADY_SUBMITTED: "This version has already been submitted for approval.",
  NOT_READY: "This proposal still has unresolved items, so it was not submitted.",
  CHECKLIST_INCOMPLETE: "Confirm every commercial term before submitting.",
  COMMENT_REQUIRED: "Add a comment explaining the rejection.",
  COMMENT_TOO_SHORT: "Say what has to change, in a few words, so that the salesperson can correct it.",
  FILES_CHANGED: "The supporting files have changed since they were compared. Nothing was changed. Reload the page. The salesperson must compare them again and submit a new version.",
  FILES_NOT_COMPARED: "Confirm that you have compared the supporting files with the form before submitting.",
  ALREADY_WITHDRAWN: "This approval has already been withdrawn. Nothing was changed.",
  ALREADY_EMAILED: "An email with this version may already have reached the client, and an email cannot be recalled. The approval was not withdrawn. Contact the client instead.",
  INVALID_DECISION: "Choose approve or reject.",
  INVALID_INTAKE: "Client name and company name are required.",
  KEY_REUSED: "This form was already submitted with different content. Reload the page and try again.",
  GENERATION_ACTIVE: "Text is already being generated for this proposal. Wait for it to finish.",
  DETAILS_NEEDED: "Add the summary of the client's needs and the project scope before generating text.",
  SCREENING_NEEDED: "The details have not passed the check of their meaning, so nothing was generated or submitted. Try again, and the check will run first.",
  CONTRADICTION_OPEN: "Two of the call details contradict each other, and nobody has settled it. Nothing was generated or submitted. Reload the page to see both statements.",
  SCREENING_LIMIT: "The limit for checking details has been reached: 30 an hour for each person, and a daily limit for the team. Nothing was generated or submitted. Try again later.",
  INVALID_SCREENING: "The check of these details could not be accepted. Try again.",
  CONFIRM_REPLACE: "Some of this text was edited by hand. Confirm that you want to replace it.",
  LIMIT_HOURLY: "You have reached the limit of 10 generations in an hour. Try again later.",
  LIMIT_DAILY: "The team has reached the limit of 100 generations in 24 hours. Try again later.",
  LIMIT_SPEND: "The team has reached the daily spending limit for text generation. Try again later.",
  TEXT_NEEDED: "Generate the proposal text first.",
  INVALID_SECTIONS: "The text could not be accepted.",
  NO_CHANGES: "This is already saved, so there is nothing to change.",
  TERM_CHANGED: "The recorded value has changed or is missing, so it was not confirmed. Reload the page and check it.",
  REASON_REQUIRED: "Write a reason of at least 10 characters.",
  FLAG_NOT_OPEN: "This statement is no longer waiting for a decision. Reload the page.",
  INVALID_FLAGS: "The checks on this text could not be saved.",
  NOT_APPROVED: "Only the current, approved version can have a final document or a new client link. Reload the page.",
  FILE_LIMIT: "This proposal already has five files. Remove one first.",
  FILE_TOO_LARGE: "The file is larger than 4 MB.",
  FILE_EMPTY: "The file is empty.",
  RECIPIENT_CHANGED: "The client's email address is not the one you checked. Reload the page. Nothing was sent.",
  DOCUMENT_CHANGED: "The PDF is not the one you checked. Reload the page. Nothing was sent.",
  LIMIT_SEND_HOURLY: "You have reached the limit of 10 emails in an hour. Try again later.",
  LIMIT_SEND_DAILY: "The team has reached the limit of 90 emails in 24 hours. Try again later.",
  DELIVERY_SETTLED: "This delivery is no longer waiting for that. Reload the page.",
  RETRY_CLOSED: "More than 23 hours have passed, so retrying could send it twice. Check Resend and record what you find.",
  LINK_WITHDRAWN: "The link in this email has been withdrawn or has expired, so it was not sent again.",
  CONTENT_CHANGED: "The email would no longer be identical, so it was not sent again. Check Resend and record what you find.",
  TOO_SOON: "A retry is still safe, so “never sent” cannot be recorded yet. Retry, or check again after 23 hours.",
  HISTORY_IS_PERMANENT: "Saved history cannot be changed.",
} as const;

export type AppErrorCode = keyof typeof messages | "UNEXPECTED";

export class AppError extends Error {
  constructor(readonly code: AppErrorCode, message: string, readonly detail?: string) {
    super(message);
    this.name = "AppError";
  }
}

type DatabaseError = { code?: string; message: string; details?: string | null };

export const messageOf = (code: keyof typeof messages): string => messages[code];

/** Turns a Supabase error into something safe to show. Unknown errors stay generic. */
export function toAppError(error: DatabaseError): AppError {
  if (error.code === "P0001" && Object.hasOwn(messages, error.message)) {
    const code = error.message as keyof typeof messages;
    return new AppError(code, messages[code], error.details ?? undefined);
  }
  return new AppError("UNEXPECTED", "Something went wrong and the change was not confirmed. Reload to see what was saved before trying again.");
}
