import { FAVICON_PNG_BASE64, LOGO_PNG_BASE64, STYLES_CSS } from "./assets";
import {
  CATEGORIES,
  LEVELS,
  TIERS,
  TIER_ORDER,
  addEnrollment,
  cancelPayment,
  createCourse,
  createPayment,
  createUser,
  deleteCourse,
  findUserByEmail,
  getCourse,
  getPayment,
  hasEnrollment,
  incrementViews,
  instructorStats,
  listCourses,
  listCoursesByUser,
  settlePayment,
  updateCourse,
  type TierKey,
} from "./db";
import {
  clearSessionCookie,
  currentUser,
  endSession,
  safeNext,
  sessionCookie,
  startSession,
  type User,
} from "./auth";
import { DEFAULT_ICON, isIcon } from "./icons";
import {
  NOTICES,
  lessonList,
  renderAuth,
  renderBoost,
  renderCheckout,
  renderCourse,
  renderCourseForm,
  renderDashboard,
  renderError,
  renderHome,
  type CourseFormValues,
} from "./views";

const PORT = Number(process.env.SYLLABI_PORT ?? 3000);
const HOST = "127.0.0.1";
const MAX_PRICE_USD = 10000;

/* ------------------------------------------------------------------ */
/* Response helpers                                                    */
/* ------------------------------------------------------------------ */

function html(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } });
}

function redirect(location: string, cookie?: string): Response {
  const headers = new Headers({ location });
  if (cookie) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}

function pngBytes(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
}

function noticeFrom(url: URL): string | null {
  const key = url.searchParams.get("notice") ?? "";
  return NOTICES[key] ?? null;
}

function notFound(user: User | null): Response {
  return html(renderError({ user, title: "404", message: "That page does not exist, or it was removed." }), 404);
}

function forbidden(user: User, message = "You do not have access to that page."): Response {
  return html(renderError({ user, title: "403", message }), 403);
}

/* ------------------------------------------------------------------ */
/* Form parsing and validation                                         */
/* ------------------------------------------------------------------ */

function readCourseForm(form: FormData): { values: CourseFormValues; input?: Parameters<typeof createCourse>[1]; error?: string } {
  const str = (k: string) => String(form.get(k) ?? "").trim();
  const values: CourseFormValues = {
    title: str("title"),
    category: str("category"),
    level: str("level"),
    price: str("price"),
    summary: str("summary"),
    description: str("description"),
    lessons: str("lessons"),
    icon: str("icon"),
  };
  if (!isIcon(values.icon)) values.icon = DEFAULT_ICON;

  if (values.title.length < 3) return { values, error: "Add a title with at least 3 characters." };
  if (values.title.length > 90) return { values, error: "Keep the title under 90 characters." };
  if (!(CATEGORIES as readonly string[]).includes(values.category)) return { values, error: "Choose a category." };
  if (!(LEVELS as readonly string[]).includes(values.level)) values.level = "All levels";
  if (values.summary.length < 10) return { values, error: "Add a short summary (at least 10 characters)." };
  if (values.summary.length > 160) return { values, error: "Keep the summary under 160 characters." };
  if (values.description.length < 20) return { values, error: "Add a description of at least 20 characters." };

  const price = Number(values.price);
  if (!Number.isFinite(price) || price < 0 || price > MAX_PRICE_USD) {
    return { values, error: `Set a price between $0 and $${MAX_PRICE_USD}.` };
  }

  const lessons = lessonList({ lessons: values.lessons });
  if (lessons.length > 40) return { values, error: "Keep the course to 40 lessons or fewer." };

  return {
    values,
    input: {
      title: values.title,
      category: values.category,
      level: values.level,
      summary: values.summary,
      description: values.description,
      lessons: lessons.join("\n"),
      icon: values.icon,
      price_cents: Math.round(price * 100),
    },
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  const method = req.method;
  const user = await currentUser(req);

  /* ---------- static ---------- */
  if (method === "GET" && path === "/styles.css") {
    return new Response(STYLES_CSS, {
      headers: { "content-type": "text/css; charset=utf-8", "cache-control": "no-cache" },
    });
  }
  if (method === "GET" && path === "/favicon.png") {
    return new Response(pngBytes(FAVICON_PNG_BASE64), {
      headers: { "content-type": "image/png", "cache-control": "no-cache" },
    });
  }
  if (method === "GET" && path === "/logo.png") {
    return new Response(pngBytes(LOGO_PNG_BASE64), {
      headers: { "content-type": "image/png", "cache-control": "no-cache" },
    });
  }

  /* ---------- home ---------- */
  if (method === "GET" && path === "/") {
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
    const catParam = url.searchParams.get("cat") ?? "";
    const cat = (CATEGORIES as readonly string[]).includes(catParam) ? catParam : "";
    const needle = q.toLowerCase();
    const all = (await listCourses()).filter((c) => {
      if (cat && c.category !== cat) return false;
      if (!needle) return true;
      return (
        c.title.toLowerCase().includes(needle) ||
        c.summary.toLowerCase().includes(needle) ||
        c.description.toLowerCase().includes(needle) ||
        c.category.toLowerCase().includes(needle) ||
        c.instructor.toLowerCase().includes(needle)
      );
    });
    return html(
      renderHome({
        user,
        q,
        cat,
        featured: all.filter((c) => c.boost_tier),
        rest: all.filter((c) => !c.boost_tier),
        notice: noticeFrom(url),
      }),
    );
  }

  /* ---------- auth ---------- */
  if (method === "GET" && path === "/login") {
    if (user) return redirect(safeNext(url.searchParams.get("next")));
    return html(renderAuth({ mode: "login", next: url.searchParams.get("next") }));
  }

  if (method === "POST" && path === "/login") {
    const form = await req.formData();
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    const next = String(form.get("next") ?? "");
    const record = await findUserByEmail(email);
    const ok = record ? await Bun.password.verify(password, record.password_hash) : false;
    if (!record || !ok) {
      return html(
        renderAuth({ mode: "login", error: "Wrong email or password. Try again.", next, values: { email } }),
        400,
      );
    }
    const token = await startSession(record.id);
    return redirect(safeNext(next), sessionCookie(token));
  }

  if (method === "GET" && path === "/register") {
    if (user) return redirect(safeNext(url.searchParams.get("next")));
    return html(renderAuth({ mode: "register", next: url.searchParams.get("next") }));
  }

  if (method === "POST" && path === "/register") {
    const form = await req.formData();
    const name = String(form.get("name") ?? "").trim().slice(0, 80);
    const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 160);
    const password = String(form.get("password") ?? "");
    const next = String(form.get("next") ?? "");
    const values = { name, email };

    let error: string | null = null;
    if (name.length < 2) error = "Add your name.";
    else if (!EMAIL_RE.test(email)) error = "Add a valid email address.";
    else if (password.length < 8) error = "Use a password with at least 8 characters.";
    else if (await findUserByEmail(email)) error = "An account with that email already exists. Log in instead.";

    if (error) return html(renderAuth({ mode: "register", error, next, values }), 400);

    const hash = await Bun.password.hash(password);
    const id = await createUser(name, email, hash);
    const token = await startSession(id);
    return redirect(safeNext(next), sessionCookie(token));
  }

  if (method === "POST" && path === "/logout") {
    await endSession(req);
    return redirect("/", clearSessionCookie());
  }

  /* ---------- dashboard ---------- */
  if (method === "GET" && path === "/dashboard") {
    if (!user) return redirect("/login?next=%2Fdashboard");
    return html(
      renderDashboard({
        user,
        courses: await listCoursesByUser(user.id),
        stats: await instructorStats(user.id),
        notice: noticeFrom(url),
      }),
    );
  }

  if (method === "GET" && path === "/dashboard/new") {
    if (!user) return redirect("/login?next=%2Fdashboard%2Fnew");
    return html(
      renderCourseForm({
        user,
        mode: "new",
        values: { title: "", category: "AI", level: "All levels", price: "", summary: "", description: "", lessons: "", icon: DEFAULT_ICON },
      }),
    );
  }

  if (method === "POST" && path === "/dashboard/courses") {
    if (!user) return redirect("/login?next=%2Fdashboard%2Fnew");
    const { values, input, error } = readCourseForm(await req.formData());
    if (error || !input) return html(renderCourseForm({ user, mode: "new", values, error }), 400);
    await createCourse(user.id, input);
    return redirect("/dashboard?notice=course-created");
  }

  /* ---------- course CRUD ---------- */
  let m = path.match(/^\/courses\/(\d+)\/edit$/);
  if (m && method === "GET") {
    const course = await getCourse(Number(m[1]));
    if (!course) return notFound(user);
    if (!user) return redirect(`/login?next=${encodeURIComponent(`/courses/${course.id}/edit`)}`);
    if (course.user_id !== user.id) return forbidden(user);
    return html(
      renderCourseForm({
        user,
        mode: "edit",
        courseId: course.id,
        values: {
          title: course.title,
          category: course.category,
          level: course.level,
          price: String(course.price_cents / 100),
          summary: course.summary,
          description: course.description,
          lessons: course.lessons,
          icon: course.icon,
        },
      }),
    );
  }

  if (m && method === "POST") {
    const course = await getCourse(Number(m[1]));
    if (!course) return notFound(user);
    if (!user) return redirect(`/login?next=${encodeURIComponent(`/courses/${course.id}/edit`)}`);
    if (course.user_id !== user.id) return forbidden(user);
    const { values, input, error } = readCourseForm(await req.formData());
    if (error || !input) return html(renderCourseForm({ user, mode: "edit", courseId: course.id, values, error }), 400);
    await updateCourse(course.id, input);
    return redirect("/dashboard?notice=course-updated");
  }

  m = path.match(/^\/courses\/(\d+)\/delete$/);
  if (m && method === "POST") {
    const course = await getCourse(Number(m[1]));
    if (!course) return notFound(user);
    if (!user) return redirect("/login?next=%2Fdashboard");
    if (course.user_id !== user.id) return forbidden(user);
    await deleteCourse(course.id);
    return redirect("/dashboard?notice=course-deleted");
  }

  /* ---------- course detail & enroll ---------- */
  m = path.match(/^\/courses\/(\d+)$/);
  if (m && method === "GET") {
    let course = await getCourse(Number(m[1]));
    if (!course) return notFound(user);
    if (!user || user.id !== course.user_id) {
      await incrementViews(course.id);
      course = { ...course, views: course.views + 1 };
    }
    return html(
      renderCourse({
        user,
        course,
        enrolled: user ? await hasEnrollment(course.id, user.id) : false,
        notice: noticeFrom(url),
      }),
    );
  }

  m = path.match(/^\/courses\/(\d+)\/enroll$/);
  if (m && method === "POST") {
    const course = await getCourse(Number(m[1]));
    if (!course) return notFound(user);
    if (!user) return redirect(`/login?next=${encodeURIComponent(`/courses/${course.id}`)}`);
    if (course.user_id === user.id) return redirect(`/courses/${course.id}`);
    if (await hasEnrollment(course.id, user.id)) return redirect(`/courses/${course.id}?notice=enrolled`);

    if (course.price_cents === 0) {
      await addEnrollment(course.id, user.id, 0);
      return redirect(`/courses/${course.id}?notice=enrolled`);
    }
    const payment = await createPayment({
      userId: user.id,
      kind: "enroll",
      courseId: course.id,
      tier: null,
      amountCents: course.price_cents,
    });
    return redirect(`/checkout/${payment.id}`);
  }

  /* ---------- boost ---------- */
  m = path.match(/^\/boost\/(\d+)$/);
  if (m && method === "GET") {
    const course = await getCourse(Number(m[1]));
    if (!course) return notFound(user);
    if (!user) return redirect(`/login?next=${encodeURIComponent(`/boost/${course.id}`)}`);
    if (course.user_id !== user.id) return forbidden(user);
    return html(renderBoost({ user, course }));
  }
  if (m && method === "POST") {
    const course = await getCourse(Number(m[1]));
    if (!course) return notFound(user);
    if (!user) return redirect(`/login?next=${encodeURIComponent(`/boost/${course.id}`)}`);
    if (course.user_id !== user.id) return forbidden(user);
    const form = await req.formData();
    const tierKey = String(form.get("tier") ?? "");
    if (!TIER_ORDER.includes(tierKey as TierKey)) {
      return html(renderBoost({ user, course, error: "Choose a boost package." }), 400);
    }
    const tier = TIERS[tierKey as TierKey];
    const payment = await createPayment({
      userId: user.id,
      kind: "boost",
      courseId: course.id,
      tier: tierKey,
      amountCents: tier.price_cents,
    });
    return redirect(`/checkout/${payment.id}`);
  }

  /* ---------- checkout (demo payment) ---------- */
  m = path.match(/^\/checkout\/([a-f0-9-]{36})$/);
  if (m && method === "GET") {
    const payment = await getPayment(m[1]);
    if (!payment) return notFound(user);
    if (!user) return redirect(`/login?next=${encodeURIComponent(`/checkout/${payment.id}`)}`);
    if (payment.user_id !== user.id) return forbidden(user);
    if (payment.status !== "pending") return redirect("/dashboard");
    const course = await getCourse(payment.course_id);
    if (!course) return notFound(user);
    return html(renderCheckout({ user, payment, course }));
  }

  m = path.match(/^\/checkout\/([a-f0-9-]{36})\/(pay|cancel)$/);
  if (m && method === "POST") {
    const payment = await getPayment(m[1]);
    if (!payment) return notFound(user);
    if (!user) return redirect(`/login?next=${encodeURIComponent(`/checkout/${payment.id}`)}`);
    if (payment.user_id !== user.id) return forbidden(user);

    if (m[2] === "cancel") {
      await cancelPayment(payment.id);
      return redirect("/dashboard?notice=payment-cancelled");
    }

    if (payment.status === "pending") {
      await settlePayment(payment);
      if (payment.kind === "boost") return redirect("/dashboard?notice=boost-active");
      return redirect(`/courses/${payment.course_id}?notice=enrolled`);
    }
    // Already settled: send the user to the right place.
    if (payment.kind === "boost") return redirect("/dashboard");
    return redirect(`/courses/${payment.course_id}`);
  }

  return notFound(user);
}

const server = Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(req) {
    try {
      return await handle(req);
    } catch (err) {
      console.error("Request failed:", err);
      return html(
        renderError({ user: null, title: "500", message: "Something went wrong on our side. Try again." }),
        500,
      );
    }
  },
});

console.log(`Syllabi is running at http://${HOST}:${server.port}`);
