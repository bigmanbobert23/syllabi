import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { DEFAULT_ICON } from "./icons";

// On Vercel the project folder is read-only; only /tmp can be written.
const ON_VERCEL = Boolean(process.env.VERCEL);
export const ROOT = ON_VERCEL ? process.cwd() : join(import.meta.dir, "..");

// Production uses a hosted Turso database (TURSO_DATABASE_URL).
// Local development uses a SQLite file in data/app.db.
const TURSO_URL = process.env.TURSO_DATABASE_URL;

type Args = (string | number | null)[];
type RunResult = { lastInsertRowid: number; rowsAffected: number };

export interface Db {
  all<T>(sql: string, args?: Args): Promise<T[]>;
  get<T>(sql: string, args?: Args): Promise<T | null>;
  run(sql: string, args?: Args): Promise<RunResult>;
  exec(sql: string): Promise<void>;
  batch(stmts: { sql: string; args?: Args }[]): Promise<void>;
}

async function openLocalDb(): Promise<Db> {
  const { Database } = await import("bun:sqlite");
  const DATA_DIR = ON_VERCEL ? join(tmpdir(), "syllabi") : join(ROOT, "data");
  mkdirSync(DATA_DIR, { recursive: true });
  const raw = new Database(join(DATA_DIR, "app.db"), { create: true });
  raw.exec("PRAGMA journal_mode = WAL");
  raw.exec("PRAGMA foreign_keys = ON");
  return {
    async all<T>(sql: string, args: Args = []) {
      return raw.query(sql).all(...args) as T[];
    },
    async get<T>(sql: string, args: Args = []) {
      return (raw.query(sql).get(...args) as T | null) ?? null;
    },
    async run(sql: string, args: Args = []) {
      const r = raw.query(sql).run(...args);
      return { lastInsertRowid: Number(r.lastInsertRowid), rowsAffected: Number(r.changes) };
    },
    async exec(sql: string) {
      raw.exec(sql);
    },
    async batch(stmts) {
      raw.exec("BEGIN");
      try {
        for (const s of stmts) raw.query(s.sql).run(...(s.args ?? []));
        raw.exec("COMMIT");
      } catch (err) {
        raw.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

function openTursoDb(url: string): Db {
  const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  return {
    async all<T>(sql: string, args: Args = []) {
      const res = await client.execute({ sql, args });
      return res.rows as unknown as T[];
    },
    async get<T>(sql: string, args: Args = []) {
      const res = await client.execute({ sql, args });
      return (res.rows[0] as unknown as T) ?? null;
    },
    async run(sql: string, args: Args = []) {
      const res = await client.execute({ sql, args });
      return { lastInsertRowid: Number(res.lastInsertRowid ?? 0), rowsAffected: Number(res.rowsAffected ?? 0) };
    },
    async exec(sql: string) {
      await client.executeMultiple(sql);
    },
    async batch(stmts) {
      const list = stmts.map((s) => ({ sql: s.sql, args: s.args ?? [] }));
      for (let i = 0; i < list.length; i += 80) {
        await client.batch(list.slice(i, i + 80), "write");
      }
    },
  };
}

export const db: Db = TURSO_URL ? openTursoDb(TURSO_URL) : await openLocalDb();

const DAY = 86_400_000;

export const CATEGORIES = ["AI", "Content", "Design", "Business", "Marketing", "Development", "Other"] as const;
export const LEVELS = ["All levels", "Beginner", "Intermediate", "Advanced"] as const;

export type TierKey = "starter" | "growth" | "spotlight";

export const TIERS: Record<TierKey, { name: string; days: number; price_cents: number; weight: number; blurb: string }> = {
  starter: {
    name: "Starter",
    days: 7,
    price_cents: 900,
    weight: 1,
    blurb: "Featured placement for one week.",
  },
  growth: {
    name: "Growth",
    days: 14,
    price_cents: 1900,
    weight: 2,
    blurb: "Higher placement for two weeks.",
  },
  spotlight: {
    name: "Spotlight",
    days: 30,
    price_cents: 3900,
    weight: 3,
    blurb: "Top placement on the home page for one month.",
  },
};

export const TIER_ORDER: TierKey[] = ["starter", "growth", "spotlight"];

export type CourseCard = {
  id: number;
  user_id: number;
  title: string;
  category: string;
  level: string;
  summary: string;
  description: string;
  lessons: string;
  icon: string;
  price_cents: number;
  views: number;
  created_at: number;
  instructor: string;
  students: number;
  boost_tier: string | null;
  boost_ends_at: number | null;
};

export type UserRecord = { id: number; name: string; email: string; password_hash: string };

export type Payment = {
  id: string;
  user_id: number;
  kind: "boost" | "enroll";
  course_id: number;
  tier: string | null;
  amount_cents: number;
  status: "pending" | "paid" | "cancelled";
  created_at: number;
  paid_at: number | null;
};

await db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'All levels',
  summary TEXT NOT NULL,
  description TEXT NOT NULL,
  lessons TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'book',
  price_cents INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS enrollments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_enrollments_course ON enrollments(course_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_user ON enrollments(user_id);
CREATE TABLE IF NOT EXISTS boosts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  tier TEXT NOT NULL,
  days INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  tier TEXT,
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  paid_at INTEGER
);
`);

// Older databases were created before courses had an icon column.
const courseColumns = await db.all<{ name: string }>("PRAGMA table_info(courses)");
if (!courseColumns.some((col) => col.name === "icon")) {
  await db.exec(`ALTER TABLE courses ADD COLUMN icon TEXT NOT NULL DEFAULT '${DEFAULT_ICON}'`);
}

/* ------------------------------------------------------------------ */
/* Ranking                                                             */
/* ------------------------------------------------------------------ */

export function boostWeight(tier: string | null): number {
  return tier === "spotlight" ? 3 : tier === "growth" ? 2 : tier === "starter" ? 1 : 0;
}

/** Popularity score: students count most, page views help. */
export function hotScore(c: { students: number; views: number }): number {
  return c.students * 12 + c.views * 0.4;
}

function rankCompare(a: CourseCard, b: CourseCard): number {
  const sa = boostWeight(a.boost_tier) * 1_000_000 + hotScore(a);
  const sb = boostWeight(b.boost_tier) * 1_000_000 + hotScore(b);
  return sb - sa;
}

/* ------------------------------------------------------------------ */
/* Users                                                               */
/* ------------------------------------------------------------------ */

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  return await db.get<UserRecord>("SELECT * FROM users WHERE email = ?", [email]);
}

export async function createUser(name: string, email: string, passwordHash: string): Promise<number> {
  const res = await db.run(
    "INSERT INTO users (name, email, password_hash, created_at) VALUES (?,?,?,?)",
    [name, email, passwordHash, Date.now()],
  );
  return res.lastInsertRowid;
}

/* ------------------------------------------------------------------ */
/* Courses                                                             */
/* ------------------------------------------------------------------ */

export async function listCourses(): Promise<CourseCard[]> {
  const now = Date.now();
  const rows = await db.all<CourseCard>(
      `SELECT c.id, c.user_id, c.title, c.category, c.level, c.summary, c.description, c.lessons, c.icon,
        c.price_cents, c.views, c.created_at, u.name AS instructor,
        (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS students,
        (SELECT b.tier FROM boosts b WHERE b.course_id = c.id AND b.ends_at > ?
           ORDER BY CASE b.tier WHEN 'spotlight' THEN 3 WHEN 'growth' THEN 2 ELSE 1 END DESC LIMIT 1) AS boost_tier,
        (SELECT MAX(b.ends_at) FROM boosts b WHERE b.course_id = c.id AND b.ends_at > ?) AS boost_ends_at
      FROM courses c JOIN users u ON u.id = c.user_id`,
      [now, now],
    );
  return rows.sort(rankCompare);
}

export async function getCourse(id: number): Promise<CourseCard | null> {
  return (await listCourses()).find((c) => c.id === id) ?? null;
}

export async function listCoursesByUser(userId: number): Promise<CourseCard[]> {
  return (await listCourses()).filter((c) => c.user_id === userId);
}

export async function incrementViews(id: number): Promise<void> {
  await db.run("UPDATE courses SET views = views + 1 WHERE id = ?", [id]);
}

export type CourseInput = {
  title: string;
  category: string;
  level: string;
  summary: string;
  description: string;
  lessons: string;
  icon: string;
  price_cents: number;
};

export async function createCourse(userId: number, data: CourseInput): Promise<number> {
  const res = await db.run(
    `INSERT INTO courses (user_id, title, category, level, summary, description, lessons, icon, price_cents, views, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,0,?)`,
    [
      userId,
      data.title,
      data.category,
      data.level,
      data.summary,
      data.description,
      data.lessons,
      data.icon,
      data.price_cents,
      Date.now(),
    ],
  );
  return res.lastInsertRowid;
}

export async function updateCourse(id: number, data: CourseInput): Promise<void> {
  await db.run(
    `UPDATE courses SET title = ?, category = ?, level = ?, summary = ?, description = ?, lessons = ?, icon = ?, price_cents = ?
     WHERE id = ?`,
    [data.title, data.category, data.level, data.summary, data.description, data.lessons, data.icon, data.price_cents, id],
  );
}

export async function deleteCourse(id: number): Promise<void> {
  await db.run("DELETE FROM courses WHERE id = ?", [id]);
}

/* ------------------------------------------------------------------ */
/* Enrollments                                                         */
/* ------------------------------------------------------------------ */

export async function hasEnrollment(courseId: number, userId: number): Promise<boolean> {
  const row = await db.get<{ x: number }>("SELECT 1 AS x FROM enrollments WHERE course_id = ? AND user_id = ? LIMIT 1", [courseId, userId]);
  return row !== null;
}

export async function addEnrollment(courseId: number, userId: number, amountCents: number): Promise<void> {
  if (await hasEnrollment(courseId, userId)) return;
  await db.run("INSERT INTO enrollments (course_id, user_id, amount_cents, created_at) VALUES (?,?,?,?)", [
    courseId,
    userId,
    amountCents,
    Date.now(),
  ]);
}

/* ------------------------------------------------------------------ */
/* Boosts & payments                                                   */
/* ------------------------------------------------------------------ */

export async function getActiveBoost(courseId: number): Promise<{ tier: string; ends_at: number } | null> {
  return await db.get<{ tier: string; ends_at: number }>(
    `SELECT tier, ends_at FROM boosts WHERE course_id = ? AND ends_at > ?
     ORDER BY CASE tier WHEN 'spotlight' THEN 3 WHEN 'growth' THEN 2 ELSE 1 END DESC, ends_at DESC LIMIT 1`,
    [courseId, Date.now()],
  );
}

export async function createPayment(p: { userId: number; kind: "boost" | "enroll"; courseId: number; tier: string | null; amountCents: number }): Promise<Payment> {
  const id = crypto.randomUUID();
  await db.run(
    "INSERT INTO payments (id, user_id, kind, course_id, tier, amount_cents, status, created_at) VALUES (?,?,?,?,?,?,'pending',?)",
    [id, p.userId, p.kind, p.courseId, p.tier, p.amountCents, Date.now()],
  );
  return (await getPayment(id))!;
}

export async function getPayment(id: string): Promise<Payment | null> {
  return await db.get<Payment>("SELECT * FROM payments WHERE id = ?", [id]);
}

export async function cancelPayment(id: string): Promise<void> {
  await db.run("UPDATE payments SET status = 'cancelled' WHERE id = ? AND status = 'pending'", [id]);
}

/**
 * Demo checkout settlement: marks the payment as paid and applies it.
 * Swap this function for a real provider webhook when payments go live.
 */
export async function settlePayment(p: Payment): Promise<void> {
  if (p.status !== "pending") return;
  const now = Date.now();

  if (p.kind === "boost") {
    const tierKey = (p.tier ?? "starter") as TierKey;
    const tier = TIERS[tierKey] ?? TIERS.starter;
    const last = await db.get<{ ends_at: number | null }>("SELECT MAX(ends_at) AS ends_at FROM boosts WHERE course_id = ?", [p.course_id]);
    const start = Math.max(now, last?.ends_at ?? 0);
    await db.run(
      "INSERT INTO boosts (course_id, tier, days, price_cents, starts_at, ends_at, created_at) VALUES (?,?,?,?,?,?,?)",
      [p.course_id, tierKey, tier.days, p.amount_cents, start, start + tier.days * DAY, now],
    );
  } else if (p.kind === "enroll") {
    await addEnrollment(p.course_id, p.user_id, p.amount_cents);
  }

  await db.run("UPDATE payments SET status = 'paid', paid_at = ? WHERE id = ?", [now, p.id]);
}

/* ------------------------------------------------------------------ */
/* Dashboard stats                                                     */
/* ------------------------------------------------------------------ */

export async function instructorStats(userId: number): Promise<{ courses: number; students: number; earnings_cents: number }> {
  const row = await db.get<{ courses: number; students: number; earnings_cents: number }>(
    `SELECT
         COUNT(*) AS courses,
         COALESCE(SUM((SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id)), 0) AS students,
         COALESCE(SUM((SELECT COALESCE(SUM(e.amount_cents), 0) FROM enrollments e WHERE e.course_id = c.id)), 0) AS earnings_cents
       FROM courses c WHERE c.user_id = ?`,
    [userId],
  );
  return row!;
}

/* ------------------------------------------------------------------ */
/* Seed data                                                           */
/* ------------------------------------------------------------------ */

type SeedCourse = {
  title: string;
  icon: string;
  category: string;
  level: string;
  price: number; // dollars
  students: number;
  views: number;
  summary: string;
  description: string;
  lessons: string[];
};

const SEED_USERS: { name: string; email: string; courses: SeedCourse[] }[] = [
  {
    name: "Mara Ellison",
    email: "mara@example.com",
    courses: [
      {
        title: "AI Workflows for Five-Person Companies",
        icon: "clock",
        category: "AI",
        level: "Beginner",
        price: 49,
        students: 38,
        views: 1240,
        summary: "Put AI to work on invoices, reports and follow-ups in a team of five, with no data hire.",
        description:
          "Small companies lose hours to work that repeats: quotes, weekly reports, follow-up emails. This course shows a five-person team how to hand those jobs to AI tools in a careful, simple way.\n\nYou will pick two tasks, map them step by step, and write short briefs that give good output. Every lesson ends with an exercise you can finish in under 30 minutes. No coding is needed.",
        lessons: [
          "Where AI actually saves time",
          "Choosing the right tools for a small team",
          "Writing briefs that get good output",
          "Automating reports and follow-ups",
          "Keeping data safe and private",
          "A 30-day plan for your team",
        ],
      },
      {
        title: "Pricing Freelance Work Without the Guesswork",
        icon: "tag",
        category: "Business",
        level: "All levels",
        price: 34,
        students: 26,
        views: 990,
        summary: "Turn your hours into a clear price, and say that price out loud without flinching.",
        description:
          "Most freelancers pick a number that feels safe, then work twice as long to earn it. This course replaces that habit with a method: count your real costs, choose a model, and build packages that clients find easy to say yes to.\n\nYou will also get word-for-word scripts for the hard moments: quoting, handling a pushback, and raising your rate with a client you already have.",
        lessons: [
          "The cost of guessing your price",
          "Hourly, project and value pricing",
          "Building a package that sells",
          "Scripts for saying your price",
          "Raising rates with current clients",
        ],
      },
    ],
  },
  {
    name: "Lena Ortiz",
    email: "lena@example.com",
    courses: [
      {
        title: "The Skim Test: Writing That Gets Read to the End",
        icon: "pen",
        category: "Content",
        level: "Beginner",
        price: 24,
        students: 57,
        views: 2010,
        summary: "Write posts for people in a hurry, and still reward the ones who stay to the last line.",
        description:
          "Readers do not read your post from top to bottom. They scan, then decide. This course teaches you to pass the skim test: every heading, first line and paragraph break should pull the reader one step deeper.\n\nYou will practice three opening patterns, a story shape that holds attention, and a cutting habit that works on any draft. Bring one piece of writing; you will leave with a better one.",
        lessons: [
          "Why readers stop",
          "Openings that earn the next line",
          "Structure for skimmers",
          "Editing: cut the first third",
          "A repeatable writing routine",
        ],
      },
      {
        title: "The First 500 Subscribers: A Newsletter Launch Plan",
        icon: "mail",
        category: "Content",
        level: "All levels",
        price: 19,
        students: 14,
        views: 640,
        summary: "Pick a narrow topic, set up in one afternoon, and earn your first 500 readers in 12 issues.",
        description:
          "An email list is the one audience you own, and you do not need a big following to start one. This course narrows your topic until people know exactly why they should subscribe, then sets up your sending tool in a single afternoon.\n\nYou get a launch checklist, a growth plan that relies on small weekly steps, and a full outline for your first 12 issues so you never open a blank page.",
        lessons: [
          "Pick a topic people will pay attention to",
          "Tools and setup in one afternoon",
          "The first 500 readers",
          "Writing subject lines that get opened",
          "A 12-issue plan",
        ],
      },
    ],
  },
  {
    name: "Jonah Pike",
    email: "jonah@example.com",
    courses: [
      {
        title: "Prompt Design That Ships",
        icon: "spark",
        category: "AI",
        level: "Intermediate",
        price: 29,
        students: 21,
        views: 870,
        summary: "Turn loose prompts into reliable tools that give the same good answer every time.",
        description:
          "Anyone can write a prompt once. The hard part is writing one that works on the fiftieth try, with a different input, on a busy day. This course teaches a short structure: role, task, format, and one clear example.\n\nYou will test prompts like a product, note what breaks, and leave with a small library for writing, research and planning tasks that your team can reuse.",
        lessons: [
          "Why prompts fail",
          "The role, task, format structure",
          "Giving examples that guide output",
          "Testing prompts like a product",
          "Building your prompt library",
        ],
      },
      {
        title: "Three Sentences to a Reply: Cold Email",
        icon: "plane",
        category: "Marketing",
        level: "Beginner",
        price: 27,
        students: 7,
        views: 300,
        summary: "Short, honest emails that start real talks, with no tricks and no fake familiarity.",
        description:
          "Cold email fails when it reads like a mail merge. It works when one person writes to one person about one thing. This course shows a three-sentence structure that fits in a glance and still gives the reader a reason to answer.\n\nYou will learn five-minute research, subject lines that do not sound like marketing, and follow-ups that feel polite rather than pushy. Real examples included.",
        lessons: [
          "Who to email and why",
          "Research in five minutes",
          "A three-sentence structure",
          "Follow-ups that are not annoying",
          "Tracking replies without being pushy",
        ],
      },
    ],
  },
  {
    name: "Priya Nair",
    email: "priya@example.com",
    courses: [
      {
        title: "Ten Components: A Design System in Figma",
        icon: "layers",
        category: "Design",
        level: "Intermediate",
        price: 59,
        students: 12,
        views: 410,
        summary: "Build a small component library your team will really use, without over-engineering it.",
        description:
          "Most design systems die under their own weight. This course takes the opposite path: one color scale, one type scale, and exactly ten components that cover almost every screen a small team builds.\n\nYou will set up variables and styles in Figma, learn naming rules that stick, write short docs other designers can follow, and hand your file to developers without a long briefing.",
        lessons: [
          "Start with what you repeat",
          "Variables, styles and tokens",
          "Building your first ten components",
          "Naming rules that stick",
          "Documenting for other designers",
          "Hand-off to developers",
        ],
      },
      {
        title: "Ship One Small Web App This Weekend",
        icon: "code",
        category: "Development",
        level: "Beginner",
        price: 69,
        students: 19,
        views: 1105,
        summary: "Choose one feature, build it, and put it online before Monday. No big scope.",
        description:
          "You do not need a year to build something real. You need one small app and a weekend. This course helps you cut a big idea down to a single feature, then walks you from an empty folder to a live link you can share.\n\nYou will set up pages and routes, use an AI coding assistant well, store data in a database, and deploy. The scope stays tiny on purpose: finishing teaches more than starting.",
        lessons: [
          "Cut the idea down to one feature",
          "Pages, data and routes",
          "Building with an AI coding assistant",
          "Storing data in a database",
          "Putting your app online",
          "What to build next",
        ],
      },
    ],
  },
  {
    name: "Theo Marsh",
    email: "theo@example.com",
    courses: [
      {
        title: "Short Video Without a Studio",
        icon: "video",
        category: "Content",
        level: "All levels",
        price: 0,
        students: 9,
        views: 520,
        summary: "Film clear, useful short videos with a phone, a window and a quiet room.",
        description:
          "A studio is not what makes a video good. Light, clear sound and one useful idea do the work. This free course sets up a one-person filming corner by a window, with gear you already own.\n\nYou will learn where to stand, how to frame yourself, how to write a 60-second script, and how to cut a finished clip in about twenty minutes. All lessons use a phone only.",
        lessons: [
          "Light from a window",
          "Sound: the part that matters",
          "Framing and setups for one person",
          "Scripts for 60 seconds",
          "Editing in 20 minutes",
        ],
      },
      {
        title: "Three Small AI Agents for Boring Tasks",
        icon: "bolt",
        category: "AI",
        level: "Intermediate",
        price: 44,
        students: 4,
        views: 260,
        summary: "Connect the apps you already use, and let tiny agents sort, summarize and move data for you.",
        description:
          "AI agents sound like science fiction. In practice, the useful ones do small, dull jobs: sort the inbox, summarize a thread, copy a row from one app to another.\n\nYou will build three simple agents without writing code, add a check before each one runs, and learn the tasks where an agent is the wrong tool. Every example uses tools you likely already pay for.",
        lessons: [
          "What an agent can and cannot do",
          "Mapping one task step by step",
          "Connecting apps without code",
          "Adding checks before it goes live",
          "Three agents to copy",
        ],
      },
    ],
  },
];

async function seedIfEmpty(): Promise<void> {
  const row = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users");
  if ((row?.n ?? 0) > 0) return;

  const hash = Bun.password.hashSync("demo1234");
  const now = Date.now();
  const day = DAY;
  const stmts: { sql: string; args: Args }[] = [];

  let nextCourseId = 1;
  let boostedId: number | null = null;

  SEED_USERS.forEach((u, i) => {
    const userId = i + 1;
    stmts.push({
      sql: "INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?,?,?,?,?)",
      args: [userId, u.name, u.email, hash, now - (SEED_USERS.length - i) * 9 * day],
    });

    u.courses.forEach((c, j) => {
      const courseId = nextCourseId++;
      if (c.title === "Short Video Without a Studio") boostedId = courseId;
      stmts.push({
        sql: `INSERT INTO courses (id, user_id, title, category, level, summary, description, lessons, icon, price_cents, views, created_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        args: [
          courseId,
          userId,
          c.title,
          c.category,
          c.level,
          c.summary,
          c.description,
          c.lessons.join("\n"),
          c.icon,
          c.price * 100,
          c.views,
          now - (SEED_USERS.length - i + j) * 2 * day,
        ],
      });

      // Seeded students are represented as anonymous enrollment rows.
      for (let k = 0; k < c.students; k++) {
        stmts.push({
          sql: "INSERT INTO enrollments (course_id, user_id, amount_cents, created_at) VALUES (?, NULL, ?, ?)",
          args: [courseId, c.price * 100, now - Math.floor(((k + 1) / c.students) * 30 * day)],
        });
      }
    });
  });

  // One active boost so the Featured section is visible from the start.
  if (boostedId !== null) {
    stmts.push({
      sql: "INSERT INTO boosts (course_id, tier, days, price_cents, starts_at, ends_at, created_at) VALUES (?,?,?,?,?,?,?)",
      args: [boostedId, "starter", 7, 900, now - 2 * day, now + 5 * day, now - 2 * day],
    });
  }

  try {
    await db.batch(stmts);
  } catch (err) {
    // Another instance may have seeded at the same time.
    const check = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users");
    if ((check?.n ?? 0) > 0) return;
    throw err;
  }
}

await seedIfEmpty();
