/**
 * One command that leaves a machine ready to look at the site.
 *
 *   npm run setup
 *
 * Writes .env if it is missing, generates a session secret, creates the
 * database, seeds it, creates the first administrator, puts the demo content
 * on the page so the design can be reviewed with something in it, and builds.
 *
 * Safe to run again: it never overwrites an existing .env, never touches an
 * existing database beyond applying migrations, and never replaces an
 * administrator that already exists. Each step says whether it did anything.
 *
 * Deliberately refuses to expose the demo content unless the site is pointed
 * at localhost — this is a review aid, and it must never run on a live site.
 */
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env");

let step = 0;
const say = (message: string) => console.log(`\n[${(step += 1)}] ${message}`);
const detail = (message: string) => console.log(`    ${message}`);

/** Runs a command, inheriting the terminal so prompts still work. */
function run(command: string, args: string[], options: { optional?: boolean } = {}): boolean {
  const result = spawnSync(command, args, { stdio: "inherit", cwd: ROOT });
  if (result.status === 0) return true;
  if (options.optional) return false;
  console.error(`\nFailed: ${command} ${args.join(" ")}`);
  process.exit(1);
}

/** Reads a value out of .env without loading it into the process. */
function envValue(name: string): string {
  if (!existsSync(ENV_FILE)) return "";
  const line = readFileSync(ENV_FILE, "utf8")
    .split("\n")
    .find((l) => l.trim().startsWith(`${name}=`));
  return line ? (line.split("=").slice(1).join("=").trim().replace(/^"|"$/g, "") ?? "") : "";
}

async function main() {
  // ---------------------------------------------------------------- 1. the env
  say("Environment file");
  if (existsSync(ENV_FILE)) {
    detail(".env already exists — left exactly as it is.");
  } else {
    const example = path.join(ROOT, ".env.example");
    if (!existsSync(example)) {
      console.error("    .env.example is missing. Is this the right folder?");
      process.exit(1);
    }
    writeFileSync(ENV_FILE, readFileSync(example, "utf8"));
    detail("Created .env from .env.example.");
  }

  if (!envValue("SESSION_SECRET")) {
    const secret = randomBytes(48).toString("base64url");
    const body = readFileSync(ENV_FILE, "utf8");
    writeFileSync(
      ENV_FILE,
      body.includes("SESSION_SECRET=")
        ? body.replace(/SESSION_SECRET=.*/, `SESSION_SECRET="${secret}"`)
        : `${body.trimEnd()}\n\nSESSION_SECRET="${secret}"\n`,
    );
    detail("Generated a session secret.");
  } else {
    detail("Session secret already set.");
  }

  process.loadEnvFile(ENV_FILE);

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const port = process.env.PORT ?? "3000";
  const isLocal = /localhost|127\.0\.0\.1/.test(siteUrl);
  detail(`Site address: ${siteUrl || "(not set)"}`);

  // ----------------------------------------------------------- 2. the database
  say("Database");
  run("npx", ["prisma", "migrate", "deploy"]);

  const { connect } = await import("./db-connection");
  const db = connect();
  const settings = await db.globalSettings.findUnique({ where: { id: "global" } });
  if (settings) {
    detail("Already seeded — left as it is.");
  } else {
    await db.$disconnect();
    run("npx", ["tsx", "prisma/seed.ts"]);
  }

  // ------------------------------------------------------------ 3. an operator
  say("Administrator");
  const countAdmins = async (): Promise<number> => {
    const client = connect();
    try {
      return await client.adminUser.count();
    } finally {
      await client.$disconnect();
    }
  };

  let hasAdmin = (await countAdmins()) > 0;
  if (hasAdmin) {
    detail("An account already exists — not creating another.");
    detail("To add one: npm run admin:create");
  } else {
    // ADMIN_EMAIL / ADMIN_NAME / ADMIN_PASSWORD make the whole setup
    // non-interactive, which is what a server provisioning script needs.
    // Without them it asks, which is what a person at a terminal wants.
    const email = process.env.ADMIN_EMAIL?.trim();
    const name = process.env.ADMIN_NAME?.trim();
    const args = ["tsx", "scripts/create-admin.ts"];
    if (email) args.push("--email", email);
    if (name) args.push("--name", name);

    if (email && process.env.ADMIN_PASSWORD) {
      detail(`Creating ${email} from the environment.`);
    } else {
      detail("None yet. You will be asked for an email, a name and a password.");
      detail("The password needs 12+ characters, with upper, lower and a digit.\n");
    }
    run("npx", args, { optional: true });

    // Ask the database rather than trust the exit status. An earlier version
    // printed "Ready." after this step had quietly done nothing, leaving a
    // site nobody could sign in to — the one failure this script exists to
    // prevent.
    hasAdmin = (await countAdmins()) > 0;
    detail(hasAdmin ? "Account created." : "No account was created.");
  }

  // --------------------------------------------------------- 4. something to see
  say("Demo content");
  if (!isLocal) {
    detail(`Skipped: ${siteUrl} is not localhost.`);
    detail("Demo content is a review aid and is never exposed on a real site.");
  } else {
    run("npx", ["tsx", "scripts/demo-content.ts", "load"], { optional: true });
    run("npx", ["tsx", "scripts/demo-content.ts", "show"], { optional: true });
    detail("Demo visa pages, tours, campaigns and reviews are now visible.");
  }

  // ----------------------------------------------------------------- 5. build
  say("Building");
  // Not `npm run build`: that would run `prisma migrate deploy` a second time,
  // and this process still holds the database open from the steps above.
  // SQLite then refuses the exclusive lock the migration needs and the build
  // dies with "database is locked". Step 2 already migrated.
  run("npx", ["prisma", "generate"]);
  run("npx", ["next", "build"]);

  // ----------------------------------------------------------------- the report
  // A local .env can name one port in the address and another in PORT. The
  // server listens on PORT, so that is the address worth printing.
  const localUrl = `http://localhost:${port}`;
  const url = !siteUrl || isLocal ? localUrl : siteUrl;
  if (isLocal && siteUrl && siteUrl !== localUrl) {
    detail(`NEXT_PUBLIC_SITE_URL says ${siteUrl}, but the server listens on ${port}.`);
    detail(`Set it to ${localUrl} in .env so canonical links match.`);
  }
  console.log(`
  ${"=".repeat(64)}
    ${hasAdmin ? "Ready." : "Ready — except for the administrator."}

    Start the site:   npm start
    Then open:        ${url}
    Admin panel:      ${url}/admin/login
  ${
    isLocal
      ? `
    ⚠  The demo content is visible, and search-engine indexing is OFF
       while it is. Both are local-only and reversible:

         npm run demo:list    what is exposed
         npm run demo:hide    protect it again, indexing back on
         npm run demo:clear   remove it entirely
  `
      : ""
  }
    Anything wrong:   npm run doctor
  ${"=".repeat(64)}
  `);

  if (!hasAdmin) {
    console.error(
      "  There is no administrator, so nobody can sign in to the admin panel.\n" +
        "  The site itself works. Create one with:\n\n" +
        "      npm run admin:create\n",
    );
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(`\nSetup failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
