/** Throws for a stored record that an earlier step must have written. */
export function requireStored<T>(value: T | undefined, description: string): T {
  if (value === undefined) throw new Error(`Match store is missing ${description}`);
  return value;
}
