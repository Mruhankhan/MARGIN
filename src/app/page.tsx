import { DatabaseSync } from "node:sqlite";
export const dynamic = "force-dynamic";
export default function Page() {
  const db = new DatabaseSync(":memory:");
  const r = db.prepare("select sqlite_version() as v").get() as { v: string };
  return <p>sqlite {r.v}</p>;
}
