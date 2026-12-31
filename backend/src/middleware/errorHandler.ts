import type { NextFunction, Request, Response } from "express";
import { LimitError } from "../stubs/limits";

// A Mongoose ValidationError's own .message is an internal implementation
// detail ("PmxExecutionTask validation failed: description: Path
// `description` is required.") — useful in logs, not to a user. Detected by
// `.name` rather than `instanceof mongoose.Error.ValidationError` so this
// file doesn't need a mongoose import just to check a shape.
function isMongooseValidationError(err: unknown): err is { name: string; errors: Record<string, { path: string }> } {
  return !!err && typeof err === "object" && (err as any).name === "ValidationError" && !!(err as any).errors;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  // Limits (stubs/limits.ts) are checked from routers all over the app, so the
  // 402 shape the frontend reads is produced here.
  if (err instanceof LimitError) {
    res.status(402).json({ success: false, code: err.code, error: err.userMessage, meta: err.meta });
    return;
  }

  if (isMongooseValidationError(err)) {
    console.error("[Validation error]", err);
    const fields = Object.keys(err.errors);
    const friendly = fields.includes("title")
      ? "Please add a title."
      : fields.length > 0
      ? `Please check the "${fields[0]}" field and try again.`
      : "Please check your input and try again.";
    res.status(400).json({ success: false, error: `Couldn't save. ${friendly}` });
    return;
  }

  const msg = err instanceof Error ? err.message : "INTERNAL_ERROR";
  res.status(500).json({ success: false, error: msg });
}
