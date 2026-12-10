import { sql as initial } from "./0001_initial";
import { sql as tutorials } from "./0002_tutorials";
import { sql as orders } from "./0003_orders_and_attachments";
import { sql as integrity } from "./0004_integrity_indexes";
import { sql as memberActivity } from "./0005_member_activity";

/**
 * Ordered list of schema migrations. Never edit a migration that has shipped:
 * add a new file (0002_...) and append it here.
 */
export const MIGRATIONS: { id: string; sql: string }[] = [
  { id: "0001_initial", sql: initial },
  { id: "0002_tutorials", sql: tutorials },
  { id: "0003_orders_and_attachments", sql: orders },
  { id: "0004_integrity_indexes", sql: integrity },
  { id: "0005_member_activity", sql: memberActivity },
];
