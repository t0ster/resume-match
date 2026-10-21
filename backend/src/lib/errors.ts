/** A requested resource is missing or unavailable to the caller; HTTP maps this to 404. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}
