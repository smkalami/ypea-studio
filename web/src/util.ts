// Two small helpers that many modules share. No browser code.

/** The words of an error, for a message to the user. */
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** True for a plain object, not null and not a list. */
export const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
