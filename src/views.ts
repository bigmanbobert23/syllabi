import { CATEGORIES, LEVELS, TIERS, TIER_ORDER, type CourseCard, type Payment, type TierKey } from "./db";
import type { User } from "./auth";
import { ICONS, ICON_KEYS, iconSvg } from "./icons";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

export function money(cents: number): string {
  if (cents === 0) return "Free";
  return "$" + (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
}

export function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function paragraphs(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

export function lessonList(course: Pick<CourseCard, "lessons">): string[] {
  return course.lessons
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

function query(params: Record<string, string | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? "?" + s : "";
}

export const NOTICES: Record<string, string> = {
  "course-created": "Your course is live.",
  "course-updated": "Course changes saved.",
  "course-deleted": "Course deleted.",
  "boost-active": "Your boost is active. Your course now ranks higher.",
  enrolled: "You are enrolled. Enjoy the course.",
  "payment-cancelled": "Checkout cancelled. You were not charged.",
};

function flash(notice?: string | null, error?: string | null): string {
  let out = "";
  if (notice) out += `<div class="flash" role="status">${esc(notice)}</div>`;
  if (error) out += `<div class="flash flash-error" role="alert">${esc(error)}</div>`;
  return out;
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

export function layout(opts: { title: string; user: User | null; body: string; notice?: string | null; error?: string | null }): string {
  const { title, user, body } = opts;
  const nav = user
    ? `<a href="/">Explore</a>
       <a href="/dashboard">Your courses</a>
       <a href="/dashboard/new" class="nav-cta">Sell a course</a>
       <span class="nav-user" title="${esc(user.email)}">${esc(user.name)}</span>
       <form method="post" action="/logout"><button class="linklike" type="submit">Sign out</button></form>`
    : `<a href="/">Explore</a>
       <a href="/login">Log in</a>
       <a href="/register" class="nav-cta">Start selling</a>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Syllabi</title>
<link rel="stylesheet" href="/styles.css">
<link rel="icon" href="/favicon.png" type="image/png">
</head>
<body>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/" aria-label="Syllabi home"><img class="brand-mark" src="/logo.png" alt="" width="28" height="28">Syllabi</a>
    <nav class="nav" aria-label="Main">${nav}</nav>
  </div>
</header>
<main>
${flash(opts.notice, opts.error)}${body}
</main>
<footer class="site-footer">
  <div class="wrap footer-inner">
    <span>© 2026 Syllabi</span>
    <span>A quiet marketplace for people who know things.</span>
  </div>
</footer>
</body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */

/** A course counts as trending once it has this many students. */
const TRENDING_MIN = 15;

function courseCard(c: CourseCard): string {
  const tag = c.boost_tier
    ? `<span class="tag tag-sponsored">Sponsored</span>`
    : c.students >= TRENDING_MIN
      ? `<span class="tag">Trending</span>`
      : "";
  return `<a class="card" href="/courses/${c.id}">
    <div class="card-top"><span class="card-cat"><span class="icon-badge">${iconSvg(c.icon)}</span>${esc(c.category)}</span>${tag}</div>
    <h3>${esc(c.title)}</h3>
    <p class="summary">${esc(c.summary)}</p>
    <div class="card-foot">
      <span class="byline">${esc(c.instructor)} · ${c.students} ${c.students === 1 ? "student" : "students"}</span>
      <span class="price">${money(c.price_cents)}</span>
    </div>
  </a>`;
}

function grid(courses: CourseCard[]): string {
  return `<div class="grid">${courses.map(courseCard).join("")}</div>`;
}

export function renderHome(opts: {
  user: User | null;
  q: string;
  cat: string;
  featured: CourseCard[];
  rest: CourseCard[];
  notice?: string | null;
}): string {
  const { q, cat, featured, rest } = opts;
  const filtering = Boolean(q || cat);

  const chips = [`<a class="chip${cat ? "" : " is-active"}" href="/${query({ q })}">All</a>`]
    .concat(
      CATEGORIES.map(
        (c) => `<a class="chip${cat === c ? " is-active" : ""}" href="/${query({ q, cat: c })}">${esc(c)}</a>`,
      ),
    )
    .join("");

  let listing = "";
  if (featured.length) {
    listing += `<div class="section-head">
        <h2 class="section-title">Featured</h2>
        <span class="section-note">Boosted by instructors</span>
      </div>${grid(featured)}`;
  }
  if (rest.length) {
    listing += `<div class="section-head">
        <h2 class="section-title">${filtering ? "Results" : "Popular now"}</h2>
        <span class="section-note">${rest.length} ${rest.length === 1 ? "course" : "courses"}${filtering ? "" : " · ranked by students and interest"}</span>
      </div>${grid(rest)}`;
  }
  if (!featured.length && !rest.length) {
    listing = `<div class="empty">
      <h3>No courses match that search.</h3>
      <p>Try a different word, or browse all categories.</p>
      <a class="btn btn-ghost" href="/">Clear search</a>
    </div>`;
  }

  const body = `
<section class="hero wrap">
  <p class="eyebrow">A course marketplace for independent experts</p>
  <h1>Sell what you know.</h1>
  <p class="lede">Publish a course on the thing you do best. Learners find it, and the courses that help people most rise to the top.</p>
  <form class="search" method="get" action="/" role="search">
    <input type="search" name="q" value="${esc(q)}" placeholder="Search courses, topics, instructors" aria-label="Search courses">
    ${cat ? `<input type="hidden" name="cat" value="${esc(cat)}">` : ""}
    <button class="btn" type="submit">Search</button>
  </form>
  <div class="chips" aria-label="Categories">${chips}</div>
</section>

<section class="wrap steps" aria-label="How it works">
  <div class="step"><span class="step-no">01</span><h2>Publish</h2><p>Write your lessons, set a price, and go live in a few minutes.</p></div>
  <div class="step"><span class="step-no">02</span><h2>Get found</h2><p>Courses with more students move up the page. Good teaching does the marketing.</p></div>
  <div class="step"><span class="step-no">03</span><h2>Boost</h2><p>Want faster results? Pay to feature your course at the top for 7 to 30 days.</p></div>
</section>

<section class="wrap listing" aria-label="Courses">
  ${listing}
</section>`;

  return layout({ title: "Sell what you know", user: opts.user, body, notice: opts.notice });
}

/* ------------------------------------------------------------------ */
/* Course detail                                                       */
/* ------------------------------------------------------------------ */

export function renderCourse(opts: {
  user: User | null;
  course: CourseCard;
  enrolled: boolean;
  notice?: string | null;
}): string {
  const { user, course, enrolled } = opts;
  const lessons = lessonList(course);
  const isOwner = user?.id === course.user_id;
  const isFree = course.price_cents === 0;

  let action = "";
  if (isOwner) {
    action = `<p class="muted small">This is your course.</p>
      <a class="btn btn-block" href="/courses/${course.id}/edit">Edit course</a>
      <a class="btn btn-ghost btn-block" href="/boost/${course.id}">Boost this course</a>`;
  } else if (enrolled) {
    action = `<p class="enrolled-note">You are enrolled in this course.</p>
      <a class="btn btn-ghost btn-block" href="/dashboard">Your courses</a>`;
  } else {
    action = `<form method="post" action="/courses/${course.id}/enroll">
        <button class="btn btn-block" type="submit">${isFree ? "Enroll free" : `Enroll for ${money(course.price_cents)}`}</button>
      </form>
      <p class="muted small">One-time payment. Access all lessons at once.</p>`;
  }

  const tag = course.boost_tier
    ? `<span class="tag tag-sponsored">Sponsored</span>`
    : course.students >= 5
      ? `<span class="tag">Trending</span>`
      : "";

  const body = `
<div class="wrap detail">
  <a class="back" href="/">← All courses</a>
  <div class="detail-grid">
    <article>
      <div class="detail-top">
        <span class="icon-badge icon-badge-lg">${iconSvg(course.icon)}</span>
        <p class="eyebrow">${esc(course.category)} · ${esc(course.level)}</p>${tag}
      </div>
      <h1>${esc(course.title)}</h1>
      <p class="lede">${esc(course.summary)}</p>
      <p class="meta">By <strong>${esc(course.instructor)}</strong> · ${course.students} ${course.students === 1 ? "student" : "students"} · ${course.views} views · Listed ${fmtDate(course.created_at)}</p>
      <div class="prose">
        <h2>About this course</h2>
        ${paragraphs(course.description)}
      </div>
      ${
        lessons.length
          ? `<div class="prose">
        <h2>Lessons</h2>
        <ol class="lessons">${lessons.map((l) => `<li><span>${esc(l)}</span></li>`).join("")}</ol>
      </div>`
          : ""
      }
    </article>
    <aside class="buybox" aria-label="Enroll">
      <div class="price-big">${money(course.price_cents)}</div>
      ${action}
      <ul class="facts">
        <li><span>Level</span><span>${esc(course.level)}</span></li>
        <li><span>Lessons</span><span>${lessons.length}</span></li>
        <li><span>Category</span><span>${esc(course.category)}</span></li>
      </ul>
    </aside>
  </div>
</div>`;

  return layout({ title: course.title, user, body, notice: opts.notice });
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

export function renderAuth(opts: {
  mode: "login" | "register";
  error?: string | null;
  next?: string | null;
  values?: { name?: string; email?: string };
}): string {
  const { mode } = opts;
  const isLogin = mode === "login";
  const next = opts.next ?? "";
  const body = `
<div class="wrap narrow">
  <p class="eyebrow">${isLogin ? "Welcome back" : "Create an account"}</p>
  <h1 class="page-title">${isLogin ? "Log in" : "Start selling"}</h1>
  <p class="lede small">${
    isLogin
      ? "Log in to publish courses, enroll, and manage your listings."
      : "Free to join. Publish a course in minutes, or enroll in one."
  }</p>
  ${opts.error ? flash(null, opts.error) : ""}
  <form class="form card-plain" method="post" action="/${mode}">
    ${
      isLogin
        ? ""
        : `<label>Name<input name="name" type="text" autocomplete="name" required maxlength="80" value="${esc(opts.values?.name ?? "")}"></label>`
    }
    <label>Email<input name="email" type="email" autocomplete="email" required maxlength="160" value="${esc(opts.values?.email ?? "")}"></label>
    <label>Password<input name="password" type="password" autocomplete="${isLogin ? "current-password" : "new-password"}" required minlength="${isLogin ? "1" : "8"}" maxlength="200"${isLogin ? "" : ' placeholder="At least 8 characters"'}></label>
    ${next ? `<input type="hidden" name="next" value="${esc(next)}">` : ""}
    <button class="btn btn-block" type="submit">${isLogin ? "Log in" : "Create account"}</button>
  </form>
  <p class="muted small switch">
    ${
      isLogin
        ? `New here? <a href="/register${next ? query({ next }) : ""}">Create an account</a>`
        : `Already have an account? <a href="/login${next ? query({ next }) : ""}">Log in</a>`
    }
  </p>
  ${
    isLogin
      ? `<p class="muted small demo-hint">Demo instructor accounts: <code>mara@example.com</code>, <code>lena@example.com</code> — password <code>demo1234</code></p>`
      : ""
  }
</div>`;
  return layout({ title: isLogin ? "Log in" : "Create account", user: null, body });
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

export function renderDashboard(opts: {
  user: User;
  courses: CourseCard[];
  stats: { courses: number; students: number; earnings_cents: number };
  notice?: string | null;
  error?: string | null;
}): string {
  const { user, courses, stats } = opts;

  const rows = courses.length
    ? `<div class="rows">${courses
        .map((c) => {
          const boost = c.boost_tier
            ? `<span class="tag tag-sponsored">Boosted · ${esc(TIERS[c.boost_tier as TierKey]?.name ?? c.boost_tier)} until ${fmtDate(c.boost_ends_at!)}</span>`
            : c.students >= TRENDING_MIN
              ? `<span class="tag">Trending</span>`
              : "";
          return `<div class="row">
        <div class="row-main">
          <div class="row-tags"><span class="icon-badge icon-badge-sm">${iconSvg(c.icon)}</span><span class="eyebrow">${esc(c.category)}</span>${boost}</div>
          <h3><a href="/courses/${c.id}">${esc(c.title)}</a></h3>
          <p class="muted small">${money(c.price_cents)} · ${esc(c.level)} · Listed ${fmtDate(c.created_at)}</p>
        </div>
        <div class="row-stats">
          <div><strong>${c.students}</strong><span>students</span></div>
          <div><strong>${c.views}</strong><span>views</span></div>
          <div><strong>${money(c.price_cents)}</strong><span>price</span></div>
        </div>
        <div class="row-actions">
          <a class="btn btn-ghost btn-sm" href="/courses/${c.id}/edit">Edit</a>
          <a class="btn btn-sm" href="/boost/${c.id}">${c.boost_tier ? "Extend boost" : "Boost"}</a>
          <form method="post" action="/courses/${c.id}/delete" onsubmit="return confirm('Delete this course? This cannot be undone.')">
            <button class="btn btn-ghost btn-sm btn-danger" type="submit">Delete</button>
          </form>
        </div>
      </div>`;
        })
        .join("")}</div>`
    : `<div class="empty">
      <h3>You have not published a course yet.</h3>
      <p>Pick the thing you are best at. Write five lessons. Go live.</p>
      <a class="btn" href="/dashboard/new">Create your first course</a>
    </div>`;

  const body = `
<div class="wrap dash">
  <div class="page-head">
    <div>
      <p class="eyebrow">Instructor dashboard</p>
      <h1 class="page-title">Your courses</h1>
      <p class="muted">Hello, ${esc(user.name)}. Track interest, boost a listing, or publish something new.</p>
    </div>
    <a class="btn" href="/dashboard/new">New course</a>
  </div>

  <div class="stats">
    <div class="stat"><span>Courses</span><strong>${stats.courses}</strong></div>
    <div class="stat"><span>Students</span><strong>${stats.students}</strong></div>
    <div class="stat"><span>Earnings</span><strong>${money(stats.earnings_cents)}</strong></div>
  </div>

  ${rows}

  <div class="note-card">
    <h2>How ranking works</h2>
    <p>Courses are sorted by students and page views. A boost lifts your course into the <strong>Featured</strong> row on the home page, above every unboosted course, until the boost ends. Boosted cards carry a small “Sponsored” label.</p>
    <p><a href="/dashboard/new">Publish another course</a> or <a href="/">see the marketplace</a>.</p>
  </div>
</div>`;

  return layout({ title: "Your courses", user, body, notice: opts.notice, error: opts.error });
}

/* ------------------------------------------------------------------ */
/* Course form (new / edit)                                            */
/* ------------------------------------------------------------------ */

export type CourseFormValues = {
  title: string;
  category: string;
  level: string;
  price: string;
  summary: string;
  description: string;
  lessons: string;
  icon: string;
};

export function renderCourseForm(opts: {
  user: User;
  mode: "new" | "edit";
  courseId?: number;
  values: CourseFormValues;
  error?: string | null;
}): string {
  const { mode, values } = opts;
  const action = mode === "new" ? "/dashboard/courses" : `/courses/${opts.courseId}/edit`;

  const catOptions = CATEGORIES.map(
    (c) => `<option value="${esc(c)}"${values.category === c ? " selected" : ""}>${esc(c)}</option>`,
  ).join("");
  const levelOptions = LEVELS.map(
    (l) => `<option value="${esc(l)}"${values.level === l ? " selected" : ""}>${esc(l)}</option>`,
  ).join("");
  const iconOptions = ICON_KEYS.map(
    (k) => `<label class="icon-opt">
        <input type="radio" name="icon" value="${k}"${values.icon === k ? " checked" : ""}>
        <span class="icon-opt-box">${iconSvg(k)}<em>${esc(ICONS[k].label)}</em></span>
      </label>`,
  ).join("");

  const body = `
<div class="wrap narrow-wide">
  <a class="back" href="/dashboard">← Your courses</a>
  <p class="eyebrow">${mode === "new" ? "New course" : "Edit course"}</p>
  <h1 class="page-title">${mode === "new" ? "Describe your course" : esc(values.title || "Edit course")}</h1>
  <p class="lede small">Keep it specific. A clear promise and a short lesson list sell better than a long bio.</p>
  ${opts.error ? flash(null, opts.error) : ""}
  <form class="form card-plain" method="post" action="${action}">
    <label>Title
      <input name="title" type="text" required maxlength="90" value="${esc(values.title)}" placeholder="e.g. Pricing Freelance Work Without the Guesswork">
    </label>
    <div class="form-row">
      <label>Category
        <select name="category" required>${catOptions}</select>
      </label>
      <label>Level
        <select name="level">${levelOptions}</select>
      </label>
      <label>Price (USD)
        <input name="price" type="number" min="0" max="10000" step="1" required value="${esc(values.price)}" placeholder="0 for free">
      </label>
    </div>
    <fieldset class="icon-picker">
      <legend>Course icon</legend>
      <div class="icon-grid">${iconOptions}</div>
    </fieldset>
    <label>Short summary
      <input name="summary" type="text" required maxlength="160" value="${esc(values.summary)}" placeholder="One sentence on what students will be able to do.">
    </label>
    <label>Description
      <textarea name="description" required rows="7" maxlength="4000" placeholder="What is the course about? Who is it for? What will students walk away with?">${esc(values.description)}</textarea>
    </label>
    <label>Lessons
      <textarea name="lessons" rows="7" maxlength="3000" placeholder="One lesson per line, for example:
Where AI actually saves time
Choosing the right tools
Writing briefs that get good output">${esc(values.lessons)}</textarea>
      <span class="hint">One lesson per line. These show as the course outline.</span>
    </label>
    <div class="form-actions">
      <button class="btn" type="submit">${mode === "new" ? "Publish course" : "Save changes"}</button>
      <a class="btn btn-ghost" href="/dashboard">Cancel</a>
    </div>
  </form>
</div>`;

  return layout({ title: mode === "new" ? "New course" : "Edit course", user: opts.user, body });
}

/* ------------------------------------------------------------------ */
/* Boost                                                               */
/* ------------------------------------------------------------------ */

export function renderBoost(opts: { user: User; course: CourseCard; error?: string | null }): string {
  const { course } = opts;
  const active = course.boost_tier ? { tier: course.boost_tier as TierKey, ends: course.boost_ends_at! } : null;

  const tiers = TIER_ORDER.map((key, i) => {
    const t = TIERS[key];
    return `<form method="post" action="/boost/${course.id}" class="tier${i === 1 ? " tier-mid" : ""}">
      <input type="hidden" name="tier" value="${key}">
      <div class="tier-head"><span class="eyebrow">0${i + 1}</span>${i === 1 ? `<span class="tag">Most popular</span>` : ""}</div>
      <h2>${esc(t.name)}</h2>
      <p class="tier-price">${money(t.price_cents)}<span> / ${t.days} days</span></p>
      <p class="muted small">${esc(t.blurb)}</p>
      <button class="btn${i === 1 ? "" : " btn-ghost"} btn-block" type="submit">Continue with ${esc(t.name)}</button>
    </form>`;
  }).join("");

  const body = `
<div class="wrap narrow-wide">
  <a class="back" href="/dashboard">← Your courses</a>
  <p class="eyebrow">Boost a listing</p>
  <h1 class="page-title">${esc(course.title)}</h1>
  <p class="lede small">A boost puts your course in the Featured row on the home page, above every unboosted course. Choose how long you want it there.</p>
  ${active ? `<div class="flash" role="status">${esc(TIERS[active.tier]?.name ?? active.tier)} boost is active until ${fmtDate(active.ends)}. A new boost starts when the current one ends.</div>` : ""}
  ${opts.error ? flash(null, opts.error) : ""}
  <div class="tiers">${tiers}</div>
  <p class="muted small">Boosts do not change how many students enroll. They change placement. Ranking after the boost ends returns to students and page views.</p>
</div>`;

  return layout({ title: "Boost course", user: opts.user, body });
}

/* ------------------------------------------------------------------ */
/* Checkout (demo)                                                     */
/* ------------------------------------------------------------------ */

export function renderCheckout(opts: { user: User; payment: Payment; course: CourseCard }): string {
  const { payment, course } = opts;
  const isBoost = payment.kind === "boost";
  const tier = isBoost ? TIERS[(payment.tier ?? "starter") as TierKey] ?? TIERS.starter : null;
  const title = isBoost ? `${tier!.name} boost · ${tier!.days} days` : course.title;
  const subtitle = isBoost ? esc(course.title) : `Course by ${esc(course.instructor)}`;

  const body = `
<div class="wrap narrow">
  <p class="eyebrow">Checkout</p>
  <h1 class="page-title">${isBoost ? "Boost your course" : "Enroll in this course"}</h1>
  <div class="order card-plain">
    <div class="order-line">
      <div><strong>${esc(title)}</strong><span class="muted small">${subtitle}</span></div>
      <span class="order-price">${money(payment.amount_cents)}</span>
    </div>
    <div class="order-total"><span>Total due today</span><strong>${money(payment.amount_cents)}</strong></div>
  </div>
  <div class="demo-box">
    <strong>Demo checkout.</strong> This is a test payment. No card is requested and no real money moves. Connect a payment provider before launch.
  </div>
  <div class="form-actions">
    <form method="post" action="/checkout/${payment.id}/pay">
      <button class="btn btn-block" type="submit">Pay ${money(payment.amount_cents)}</button>
    </form>
    <form method="post" action="/checkout/${payment.id}/cancel">
      <button class="btn btn-ghost btn-block" type="submit">Cancel</button>
    </form>
  </div>
</div>`;

  return layout({ title: "Checkout", user: opts.user, body });
}

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

export function renderError(opts: { user: User | null; title: string; message: string }): string {
  const body = `
<div class="wrap narrow center">
  <p class="eyebrow">${esc(opts.title)}</p>
  <h1 class="page-title">Nothing here.</h1>
  <p class="lede small">${esc(opts.message)}</p>
  <p><a class="btn" href="/">Back to courses</a></p>
</div>`;
  return layout({ title: opts.title, user: opts.user, body });
}
