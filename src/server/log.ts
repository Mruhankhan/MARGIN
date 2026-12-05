/**
 * Structured JSON logs (one line per event), with secrets redacted. Vercel and most
 * hosts collect stdout/stderr; point a log drain or error tracker at them.
 */
const SECRET_KEYS = /(token|secret|password|authorization|cookie|code_verifier|api[-_]?key|refresh|access)/i;
const SECRET_VALUES = [
  /\b(ya29\.[\w-]+)/g, // Google access tokens
  /\b(1\/\/[\w-]{20,})/g, // Google refresh tokens
  /\b(eyJ[\w-]+\.[\w-]+\.[\w-]+)/g, // JWTs
  /\b(sk-ant-[\w-]+)/g,
  /(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+@/g,
];

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[depth]";
  if (typeof value === "string") {
    let s = value;
    for (const re of SECRET_VALUES) s = s.replace(re, (_m, p1: string) => (p1.startsWith("postgres") ? `${p1}[redacted]@` : "[redacted]"));
    return s.length > 2000 ? `${s.slice(0, 2000)}…` : s;
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEYS.test(k) ? "[redacted]" : redact(v, depth + 1);
    return out;
  }
  return value;
}

function errorInfo(err: unknown) {
  if (err instanceof Error) return { name: err.name, message: redact(err.message), stack: process.env.NODE_ENV === "production" ? undefined : err.stack };
  return { message: redact(String(err)) };
}

function write(level: "info" | "warn" | "error", msg: string, extra?: Record<string, unknown>) {
  const line = JSON.stringify({ level, msg, time: new Date().toISOString(), ...(redact(extra ?? {}) as object) });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const log = {
  info: (msg: string, extra?: Record<string, unknown>) => write("info", msg, extra),
  warn: (msg: string, extra?: Record<string, unknown>) => write("warn", msg, extra),
  error: (msg: string, err?: unknown, extra?: Record<string, unknown>) => write("error", msg, { ...extra, error: err === undefined ? undefined : errorInfo(err) }),
};
