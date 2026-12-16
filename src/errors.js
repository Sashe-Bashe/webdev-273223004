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

/** An id from a URL or a tool argument: a positive whole number, or the thing does not exist. */
export function toId(value, what = 'That') {
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) throw notFound(`${what} does not exist.`);
  return id;
}

/** Missing optional text defaults to empty. Structured values are never coerced. */
export function textField(value = '') {
  if (typeof value !== 'string') throw badRequest('Expected a text value.');
  return value;
}
