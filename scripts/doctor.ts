/**
 * Checks a setup before it is trusted.
 *
 *   npm run doctor
 *
 * Every check here exists because the mistake it catches actually happened, and
 * took a screenshot and a round trip to diagnose: a stale DATABASE_URL pointing
 * at a database beside the project, a build that never completed so the server
 * refused to start, an https origin on a local http server that left Safari
 * rendering bare HTML, a port already held by the CRM.
 *
 * Read-only. It opens the database, reads files and looks at ports; it changes
 * nothing.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { statfs } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import Database from "better-sqlite3";

// Loaded here rather than relying on ./db-connection, which is imported later
// and dynamically: without this the environment checks below would read an
// unloaded .env and report every variable as missing.
try {
  process.loadEnvFile();
} catch {
  // .env is optional; its absence is reported as a finding below.
}

type Level = "ok" | "warn" | "fail";
const findings: { level: Level; title: string; detail: string; fix?: string }[] = [];

const ok = (title: string, detail = "") => findings.push({ level: "ok", title, detail });
const warn = (title: string, detail: string, fix?: string) =>
  findings.push({ level: "warn", title, detail, fix });
const fail = (title: string, detail: string, fix?: string) =>
  findings.push({ level: "fail", title, detail, fix });

const ROOT = process.cwd();
const rel = (p: string) => path.relative(ROOT, p) || ".";

/** file:./data/x.db -> absolute path, resolved the way Prisma resolves it. */
function databaseFile(url: string): string | null {
  if (!url.startsWith("file:")) return null;
  const target = url.slice("file:".length);
  return path.resolve(ROOT, target);
}

async function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port, "127.0.0.1");
  });
}

async function main() {
  // ---------------------------------------------------------------- project
  const pkgPath = path.join(ROOT, "package.json");
  if (!existsSync(pkgPath)) {
    fail(
      "This is not a Node project",
      `No package.json in ${ROOT}`,
      "cd into the website's folder. npm searches parent folders, so running from the wrong place silently uses another project.",
    );
  } else {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: string };
    if (pkg.name === "dreamfly-website") ok("Right project", pkg.name);
    else
      fail(
        "Wrong project",
        `package.json says "${pkg.name}"`,
        "You are in another application's folder — possibly the CRM. cd to the website and check out its branch.",
      );
  }

  // Which commit is checked out. When a report from another machine and this
  // one disagree, that is the first thing worth comparing.
  try {
    const head = execFileSync("git", ["log", "-1", "--format=%h %s"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    ok("Checked-out commit", head.slice(0, 72));
  } catch {
    // Not a git checkout, or git is unavailable. Not a fault.
  }

  // Dependencies the manifest asks for, against what is actually installed.
  // A pull that adds a package and is not followed by `npm ci` fails later, in
  // the middle of a build, as "Module not found: Can't resolve 'nodemailer'" —
  // which says nothing about the real cause.
  try {
    const manifest = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const required = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
    const missing = required.filter(
      (name) => !existsSync(path.join(ROOT, "node_modules", ...name.split("/"))),
    );

    if (!existsSync(path.join(ROOT, "node_modules"))) {
      fail("Dependencies are not installed", "node_modules is missing.", "Run: npm ci");
    } else if (missing.length > 0) {
      fail(
        "Dependencies are out of date",
        `${missing.length} missing: ${missing.slice(0, 4).join(", ")}${missing.length > 4 ? ", ..." : ""}`,
        "The last pull added packages. Run: npm ci",
      );
    } else {
      ok("Dependencies", `${required.length} installed`);
    }
  } catch {
    // An unreadable package.json is already reported above.
  }

  const major = Number(process.versions.node.split(".")[0]);
  if (major >= 20) ok("Node version", process.version);
  else
    fail(
      "Node is too old",
      process.version,
      "Install Node 20 or later; 22 LTS is what this is tested on.",
    );

  // -------------------------------------------------------------------- env
  if (!existsSync(path.join(ROOT, ".env"))) {
    fail(
      "No .env file",
      "The site cannot start without one.",
      "cp .env.example .env, then fill in SESSION_SECRET.",
    );
  } else ok(".env is present");

  const secret = (process.env.SESSION_SECRET ?? "").trim();
  if (!secret)
    fail(
      "SESSION_SECRET is empty",
      "Production refuses to start, and admin sign-in cannot work.",
      "Generate one: node -e \"console.log(require('crypto').randomBytes(48).toString('base64url'))\"",
    );
  else if (secret.length < 32)
    warn(
      "SESSION_SECRET is short",
      `${secret.length} characters`,
      "Use at least 32; 64 is better.",
    );
  else ok("SESSION_SECRET is set", `${secret.length} characters`);

  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim();
  const port = Number(process.env.PORT ?? 3000);
  if (!siteUrl) {
    warn(
      "NEXT_PUBLIC_SITE_URL is not set",
      "Falls back to http://localhost:3000 in development; production refuses to start.",
      "Set it to https://dreamfly.bd on the server, or http://localhost:" + port + " locally.",
    );
  } else if (siteUrl.endsWith("/")) {
    fail(
      "NEXT_PUBLIC_SITE_URL ends with a slash",
      siteUrl,
      "Remove the trailing slash — canonical URLs would double up.",
    );
  } else if (siteUrl.startsWith("https://") && /localhost|127\.0\.0\.1/.test(siteUrl)) {
    fail(
      "An https origin on localhost",
      siteUrl,
      "This turns on upgrade-insecure-requests. Safari applies it to localhost, so every stylesheet, script and image 404s and the page renders unstyled. Use http:// locally.",
    );
  } else if (siteUrl.startsWith("http://") && !/localhost|127\.0\.0\.1/.test(siteUrl)) {
    fail(
      "A public origin over http",
      siteUrl,
      "Use https:// — admin cookies are secure-only and sign-in would fail.",
    );
  } else {
    const declared = Number(new URL(siteUrl).port || (siteUrl.startsWith("https") ? 443 : 80));
    if (/localhost|127\.0\.0\.1/.test(siteUrl) && declared !== port)
      warn(
        "The origin names a different port",
        `${siteUrl} but PORT=${port}`,
        `Set NEXT_PUBLIC_SITE_URL to http://localhost:${port}.`,
      );
    else ok("NEXT_PUBLIC_SITE_URL", siteUrl);
  }

  // A campaign set to end on the 31st ends at 23:59 in the server's zone. On a
  // VPS that is UTC unless someone says otherwise.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (process.env.TZ && process.env.TZ !== zone)
    warn(
      "TZ is set but not in effect",
      `.env says ${process.env.TZ}, the process is running in ${zone}`,
      "Node reads TZ at startup. Restart through `npm start`, which loads .env before the server begins.",
    );
  else if (zone === "UTC")
    warn(
      "Timezone is UTC",
      "Scheduled campaigns will turn over at 06:00 Dhaka time.",
      'Set TZ="Asia/Dhaka" in .env, and `timedatectl set-timezone Asia/Dhaka` on the server.',
    );
  else ok("Timezone", zone);

  // ------------------------------------------------------------------- port
  if (port === 3000)
    warn(
      "Port 3000",
      "DreamFly's CRM uses this port.",
      'Set PORT="3100" in .env so the two can run at the same time.',
    );
  else ok("Port", String(port));

  if (!(await portIsFree(port))) {
    // Something is there. Is it this site? Two cheap signals together: a
    // robots.txt in the shape this site serves, and a sign-in page.
    //
    // Not `Disallow: /admin` alone, which was the first attempt: switching
    // indexing off — which `demo:show` does deliberately — replaces the whole
    // file with `Disallow: /`, and the check then reported a phantom port
    // conflict on a machine that had just been set up.
    const probe = async (path: string) => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          signal: AbortSignal.timeout(2000),
        });
        return response.ok ? await response.text() : null;
      } catch {
        return null;
      }
    };

    const robots = await probe("/robots.txt");
    const login = await probe("/admin/login");
    const looksLikeRobots = Boolean(
      robots?.includes("User-Agent:") && robots.includes("Disallow:"),
    );
    const looksLikeLogin = Boolean(login?.includes('name="email"'));

    if (looksLikeRobots && looksLikeLogin) {
      ok("The site is already running", `http://localhost:${port}`);
    } else {
      warn(
        `Something else is listening on ${port}`,
        "It answered, but not as this site.",
        `If that is the CRM or another app, stop it or choose another port. lsof -i :${port} names it.`,
      );
    }
  }

  // --------------------------------------------------------------- database
  // Imported here, not at the top: the module rejects a DATABASE_URL that
  // climbs out of the project, and that refusal should be reported as a
  // finding with its remedy rather than ending the run with a stack trace.
  let connection: typeof import("./db-connection") | null = null;
  try {
    connection = await import("./db-connection");
  } catch (error) {
    fail(
      "DATABASE_URL is not usable",
      error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error),
      'Set DATABASE_URL="file:./data/dreamfly-website.db" in .env. A path with ".." lands the database beside the project, where the CRM lives.',
    );
    report();
    return;
  }
  const { connect, databaseUrl } = connection;

  const dbFile = databaseFile(databaseUrl);
  if (!dbFile) {
    ok("Database", `${databaseUrl.split("://")[0]} (not SQLite)`);
  } else if (!existsSync(dbFile)) {
    fail(
      "The database file does not exist",
      rel(dbFile),
      "Run: npx prisma migrate deploy && npm run db:seed && npm run admin:create",
    );
  } else {
    const inside = !path.relative(ROOT, dbFile).startsWith("..");
    // Both the configured string and where it actually lands: a relative path
    // resolves against the project folder, and the difference between "./data"
    // and "../data" is the difference between this site's database and
    // whatever happens to sit beside the project.
    if (inside) ok("Database", `${databaseUrl} -> ${dbFile}`);
    else
      warn(
        "The database is outside the project",
        dbFile,
        "Deliberate on a server with a mounted volume. An accident otherwise — and the folder beside the project holds the CRM.",
      );

    try {
      const raw = new Database(dbFile, { readonly: true });
      const tables = raw.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as {
        name: string;
      }[];
      const names = tables.map((t) => t.name);
      raw.close();

      if (!names.includes("AdminUser")) {
        const listed = names.slice(0, 8).join(", ") || "none";
        const migrated = names.includes("_prisma_migrations");
        fail(
          "The schema is not in this database",
          `${names.length} table(s): ${listed}${names.length > 8 ? ", ..." : ""}`,
          names.length === 0
            ? "Empty file. Run: npx prisma migrate deploy"
            : migrated
              ? "It has a migration history but no AdminUser — the migrations were only partly applied. Run: npx prisma migrate deploy"
              : `Tables with no migration history. This is what makes \`prisma migrate deploy\` answer P3005: the file was not created by this project. Confirm what it is before touching it: sqlite3 ${dbFile} ".tables"`,
        );
      } else {
        const db = connect();
        const [admins, visas, tours, settings] = await Promise.all([
          db.adminUser.count(),
          db.visaDestination.count({ where: { status: "published", isPlaceholder: false } }),
          db.tourPackage.count({ where: { status: "published", isPlaceholder: false } }),
          db.globalSettings.findUnique({ where: { id: "global" } }),
        ]);

        if (admins === 0)
          fail("No admin account", "Nobody can sign in.", "Run: npm run admin:create");
        else ok("Admin accounts", String(admins));

        const [demoVisas, demoTours] = await Promise.all([
          db.visaDestination.count({
            where: {
              isPlaceholder: false,
              slug: { in: ["china", "japan", "thailand", "malaysia"] },
            },
          }),
          db.tourPackage.count({
            where: { isPlaceholder: false, slug: { startsWith: "thailand-escape" } },
          }),
        ]);
        // Deliberately no count. This recognises demo records by a handful of
        // known slugs, which is enough to answer "is any of it live?" but not
        // "how much" — it once reported 5 while 20 were exposed. `demo:list`
        // is the one that counts, and it is named here.
        if (demoVisas + demoTours > 0)
          warn(
            "Demo content is live",
            "Visitors can see sample pages that are not real business information.",
            "`npm run demo:list` shows exactly what. `npm run demo:hide` protects it again, `npm run demo:clear` removes it.",
          );
        else ok("Demo content is protected");

        if (settings?.allowIndexing === false)
          warn(
            "Search engine indexing is off",
            "robots.txt is serving Disallow: /",
            "Turn it on in Global Settings before launch — `npm run demo:show` switches it off deliberately.",
          );
        else ok("Search engines are allowed");

        ok("Published content", `${visas} visa page(s), ${tours} tour package(s)`);

        // Nothing trims this without the nightly maintenance job, and a
        // scanner hitting the sign-in page writes a row per attempt.
        const auditRows = await db.auditLog.count();
        if (auditRows > 200_000)
          warn(
            "The audit log is very large",
            `${auditRows.toLocaleString()} entries`,
            "Run `npm run maintenance`, and put it on the nightly cron — see docs/DEPLOYMENT.md.",
          );
        else ok("Audit log", `${auditRows.toLocaleString()} entries`);
        await db.$disconnect();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // npm 12 blocks dependency install scripts unless package.json approves
      // them, and better-sqlite3's is the one that compiles its native
      // binding. Without it the module imports fine and then throws the first
      // time a database is opened, which says nothing about the cause.
      if (message.includes("bindings file")) {
        fail(
          "The database driver was never built",
          "better-sqlite3 has no native binding.",
          "Its install script was blocked. package.json approves it under `allowScripts`; reinstall with `rm -rf node_modules && npm ci`, and check `npm install-scripts ls` reports nothing blocked.",
        );
      } else {
        fail("The database could not be read", message);
      }
    }
  }

  // ----------------------------------------------------------------- uploads
  const uploadDir = path.resolve(
    ROOT,
    (process.env.UPLOAD_DIR ?? "./data/uploads").replace(/^file:/, ""),
  );
  if (!existsSync(uploadDir))
    warn(
      "The upload folder does not exist yet",
      rel(uploadDir),
      "It is created on the first upload. On a server, make sure it is on persistent storage.",
    );
  else ok("Upload folder", rel(uploadDir));

  // ------------------------------------------------------------- disk space
  // A VPS that runs out of disk does not warn anyone: SQLite starts refusing
  // writes, uploads fail, and the site looks broken for reasons that have
  // nothing to do with the code.
  try {
    const fs = await statfs(ROOT);
    const freeBytes = fs.bavail * fs.bsize;
    const totalBytes = fs.blocks * fs.bsize;
    const freeGb = freeBytes / 1024 ** 3;
    const percentFree = (freeBytes / totalBytes) * 100;
    const summary = `${freeGb.toFixed(1)} GB free of ${(totalBytes / 1024 ** 3).toFixed(0)} GB`;

    if (freeGb < 1) {
      fail(
        "Almost no disk space left",
        summary,
        "SQLite cannot write and uploads will fail. Clear old backups, or grow the disk.",
      );
    } else if (freeGb < 3 || percentFree < 10) {
      warn(
        "Disk space is getting low",
        summary,
        "Check ./backups and .next/cache first. `du -sh * | sort -h` finds the rest.",
      );
    } else {
      ok("Disk space", summary);
    }
  } catch {
    // statfs is unavailable on some platforms. Not a fault.
  }

  const dataSize = directorySize(path.join(ROOT, "data"));
  const backupSize = directorySize(path.join(ROOT, "backups"));
  const cacheSize = directorySize(path.join(ROOT, ".next", "cache"));
  if (dataSize + backupSize + cacheSize > 0) {
    ok(
      "Space in use",
      `${mb(dataSize)} data/, ${mb(backupSize)} backups/, ${mb(cacheSize)} .next/cache`,
    );
  }
  // The build cache is disposable: it makes the next build faster and nothing
  // else. It is worth saying so before anyone deletes the wrong directory.
  if (cacheSize > 2 * 1024 ** 3) {
    warn(
      "The build cache is large",
      mb(cacheSize),
      "Safe to delete: rm -rf .next/cache — the next build just takes longer.",
    );
  }

  // ------------------------------------------------------------------ build
  const buildId = path.join(ROOT, ".next", "BUILD_ID");
  if (!existsSync(buildId)) {
    fail(
      "No production build",
      "`npm start` will refuse to start.",
      "Run: npm run build — and read its output. If a migration fails, the build never runs.",
    );
  } else {
    const built = statSync(buildId).mtimeMs;
    const newest = newestSourceTime(path.join(ROOT, "src"));
    if (newest > built)
      warn(
        "The build is older than the source",
        "Changes since the last build are not being served.",
        "Run: npm run build",
      );
    else ok("Production build", new Date(built).toISOString().slice(0, 16).replace("T", " "));
  }

  report();
}

const mb = (bytes: number) =>
  bytes > 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : `${Math.round(bytes / 1024 ** 2)} MB`;

/** Bytes on disk, following the tree. Hard links are counted once per path. */
function directorySize(dir: string, total = 0): number {
  if (!existsSync(dir)) return total;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total = directorySize(full, total);
    else if (entry.isFile()) total += statSync(full).size;
  }
  return total;
}

function newestSourceTime(dir: string, newest = 0): number {
  if (!existsSync(dir)) return newest;
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const s = statSync(full);
    newest = s.isDirectory() ? newestSourceTime(full, newest) : Math.max(newest, s.mtimeMs);
  }
  return newest;
}

function report() {
  const icon = { ok: "  ok  ", warn: " warn ", fail: " FAIL " } as const;
  console.log("\n=== DreamFly website — setup check ===\n");
  for (const f of findings) {
    console.log(`[${icon[f.level]}] ${f.title}${f.detail ? ` — ${f.detail}` : ""}`);
    if (f.fix) console.log(`            ${f.fix}`);
  }
  const fails = findings.filter((f) => f.level === "fail").length;
  const warns = findings.filter((f) => f.level === "warn").length;
  console.log(
    `\n${findings.length - fails - warns} ok, ${warns} warning(s), ${fails} problem(s)` +
      (fails === 0 && warns === 0 ? " — ready to run.\n" : "\n"),
  );
  process.exitCode = fails > 0 ? 1 : 0;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
