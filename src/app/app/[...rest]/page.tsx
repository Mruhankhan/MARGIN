import { notFound } from "next/navigation";

/** Any unknown address inside the app gets the in-app "not found" page, inside the app layout. */
export default function UnknownAppPage(): never {
  notFound();
}
