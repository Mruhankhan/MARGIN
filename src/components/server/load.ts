import "server-only";
import { notFound } from "next/navigation";
import { NotFoundError } from "@/server/services/context";

/** Runs a loader; a missing or other-tenant record renders the 404 page. */
export async function loadOr404<T>(fn: () => T | Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}
