import { NextResponse, type NextRequest } from "next/server";

/** Turns the multi-select checkbox form into a shareable ?compare=a,b URL. */
export function GET(req: NextRequest) {
  const url = req.nextUrl.clone();
  const ids = url.searchParams.getAll("compareId").slice(0, 4);
  url.searchParams.delete("compareId");
  url.pathname = "/app/discovery";
  if (ids.length) url.searchParams.set("compare", ids.join(","));
  return NextResponse.redirect(url);
}
