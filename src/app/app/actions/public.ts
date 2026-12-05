"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { signIn } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { newId } from "@/shared/ids";

export interface PublicResult {
  ok: boolean;
  error?: string;
  message?: string;
}

function safeNext(v: string) {
  return v.startsWith("/app") && !v.startsWith("//") ? v : "/app";
}

export async function signInAction(_: PublicResult | null, fd: FormData): Promise<PublicResult> {
  const r = await signIn(String(fd.get("email") ?? ""), String(fd.get("password") ?? ""));
  if (!r.ok) return { ok: false, error: r.error };
  redirect(safeNext(String(fd.get("next") ?? "/app")));
}

const DemoInput = z.object({
  name: z.string().trim().min(2, "Enter your name").max(100),
  company: z.string().trim().min(2, "Enter your company").max(120),
  email: z.string().trim().email("Enter a valid work email").max(200),
  companySize: z.string().max(40).optional(),
  message: z.string().max(2000).optional(),
});

const recent = new Map<string, number>();

export async function requestDemoAction(_: PublicResult | null, fd: FormData): Promise<PublicResult> {
  const parsed = DemoInput.safeParse({
    name: fd.get("name"),
    company: fd.get("company"),
    email: fd.get("email"),
    companySize: fd.get("companySize") || undefined,
    message: fd.get("message") || undefined,
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const key = parsed.data.email.toLowerCase();
  if (Date.now() - (recent.get(key) ?? 0) < 60_000) return { ok: false, error: "We already have your request. We'll be in touch." };
  recent.set(key, Date.now());
  const d = parsed.data;
  db().run("INSERT INTO demo_requests (id, name, company, email, company_size, message, created_at) VALUES (?,?,?,?,?,?,?)", [newId("dem"), d.name, d.company, d.email, d.companySize ?? null, d.message ?? null, new Date().toISOString()]);
  return { ok: true, message: "Request received. It is stored in this deployment's database; no email is sent automatically." };
}
