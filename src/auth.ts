import { db } from "./db";

export type User = { id: number; name: string; email: string };

const COOKIE = "syllabi_sid";
const SESSION_MS = 30 * 86_400_000;

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export function currentUser(req: Request): User | null {
  const token = parseCookies(req.headers.get("cookie"))[COOKIE];
  if (!token) return null;
  const row = db
    .query(
      `SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`,
    )
    .get(token, Date.now()) as User | null;
  return row ?? null;
}

export function startSession(userId: number): string {
  const token = crypto.randomUUID();
  db.query("INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)").run(token, userId, Date.now() + SESSION_MS);
  return token;
}

export function endSession(req: Request): void {
  const token = parseCookies(req.headers.get("cookie"))[COOKIE];
  if (token) db.query("DELETE FROM sessions WHERE token = ?").run(token);
}

export function sessionCookie(token: string): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_MS / 1000)}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function safeNext(next: string | null): string {
  if (next && next.startsWith("/") && !next.startsWith("//")) return next;
  return "/dashboard";
}
