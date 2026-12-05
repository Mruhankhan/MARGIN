import "server-only";
import { notFound } from "next/navigation";
import { NotFoundError } from "@/server/services/context";

/** Runs a loader; a missing or other-tenant record renders the 404 page. */
export function loadOr404<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}
