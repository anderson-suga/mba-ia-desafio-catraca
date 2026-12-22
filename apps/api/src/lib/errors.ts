export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly error: string,
    message?: string,
  ) {
    super(message ?? error);
    this.name = 'HttpError';
  }
}

export const unauthorized = () => new HttpError(401, 'unauthorized');
export const forbidden = () => new HttpError(403, 'forbidden');
export const notFound = (error = 'not_found') => new HttpError(404, error);
export const conflict = (error = 'conflict') => new HttpError(409, error);
export const invalidRequest = () => new HttpError(422, 'invalid_request');
