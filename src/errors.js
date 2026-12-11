// The one error type services throw. `status` is the HTTP status the route should send and
// `message` is a sentence a person can read. The HTTP layer and the MCP layer both turn it
// into their own shape; neither ever shows a stack trace.
export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (m) => new AppError(400, m);
export const unauthorized = (m = 'Please sign in first.') => new AppError(401, m);
export const forbidden = (m) => new AppError(403, m);
export const notFound = (m) => new AppError(404, m);
export const conflict = (m) => new AppError(409, m);
