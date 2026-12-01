/**
 * Validation shared by the agent routes and the forms, so the client and the
 * server can never disagree about what a valid agent looks like.
 */

export const MAX_NAME = 80;
export const MAX_DESCRIPTION = 500;

export type FieldError = { message: string; field: string };

export function validateName(value: string): FieldError | null {
  if (!value) {
    return { message: "Agent name is required.", field: "name" };
  }

  if (value.length > MAX_NAME) {
    return {
      message: `Agent name must be ${MAX_NAME} characters or fewer.`,
      field: "name",
    };
  }

  return null;
}

export function validateDescription(value: string): FieldError | null {
  if (value.length > MAX_DESCRIPTION) {
    return {
      message: `Description must be ${MAX_DESCRIPTION} characters or fewer.`,
      field: "description",
    };
  }

  return null;
}

/** Postgres throws on a malformed uuid cast, so check the shape first. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: string) => UUID_PATTERN.test(value);
