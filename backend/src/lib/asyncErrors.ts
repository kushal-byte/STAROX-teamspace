// ============================================================================
// Express 4 async-error safety net.
//
// Express 4 ignores the promise an async handler returns, so a rejection that
// isn't caught inside the handler (an `await` outside its try, a returned
// promise that isn't awaited) never reaches next(err). Node then sees an
// unhandled rejection and, by default, exits the whole process: one bad
// request takes every user's session down with it.
//
// This patches Layer.handle_request (the one place Express calls request
// handlers and middleware) so a rejected promise is passed to next(err),
// where the normal error handlers answer it. Imported first in app.ts; it
// patches the shared prototype, so routers created before or after are
// covered alike. Express 5 does this natively; remove this when upgrading.
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-var-requires
const Layer = require("express/lib/router/layer");

const original = Layer.prototype.handle_request;

if (!original.__asyncSafe) {
  const patched = function handle(this: any, req: any, res: any, next: (err?: unknown) => void) {
    const fn = this.handle;
    if (fn.length > 3) return next(); // error handler; Express calls it via handle_error
    let ret: unknown;
    try {
      ret = fn(req, res, next);
    } catch (err) {
      return next(err);
    }
    if (ret && typeof (ret as Promise<unknown>).then === "function") {
      (ret as Promise<unknown>).then(undefined, (err) => {
        if (res.headersSent) {
          console.error("[async handler] error after response was sent:", err);
          return;
        }
        next(err ?? new Error("Request handler rejected"));
      });
    }
  };
  (patched as any).__asyncSafe = true;
  Layer.prototype.handle_request = patched;
}

export {};
