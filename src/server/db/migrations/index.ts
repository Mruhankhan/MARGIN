import { sql as initial } from "./0001_initial";
import { sql as tutorials } from "./0002_tutorials";

/**
 * Ordered list of schema migrations. Never edit a migration that has shipped:
 * add a new file (0002_...) and append it here.
 */
export const MIGRATIONS: { id: string; sql: string }[] = [
  { id: "0001_initial", sql: initial },
  { id: "0002_tutorials", sql: tutorials },
];
