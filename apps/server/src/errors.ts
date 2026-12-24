/** Fehler, deren Text der Nutzer sehen darf. */
export class UserError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export const notFound = () => new UserError(404, 'nicht_gefunden', 'Das wurde nicht gefunden.');
