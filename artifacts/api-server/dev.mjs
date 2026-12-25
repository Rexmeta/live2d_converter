// Development runner: rebuilds when server sources change and swaps the server
// only after the running one has finished its avatar jobs.
import { spawn } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const dir = import.meta.dirname;
const root = join(dir, "../..");

function libraries(parent) {
  return readdirSync(parent, { withFileTypes: true }).flatMap((entry) => {
    const path = join(parent, entry.name);
    if (!entry.isDirectory()) return [];
    if (entry.name === "integrations") return libraries(path);
    return [join(path, "src"), join(path, "package.json")];
  });
}

function stamp(path) {
  try {
    const info = statSync(path);
    if (!info.isDirectory()) return `${path}:${info.mtimeMs}:${info.size}\n`;
    return readdirSync(path)
      .sort()
      .map((name) => stamp(join(path, name)))
      .join("");
  } catch {
    return "";
  }
}

const snapshot = () =>
  [
    join(dir, "src"),
    join(dir, "build.mjs"),
    // Inputs of the setup step, such as the bundled Three.js stage.
    join(dir, "engine/setup.sh"),
    join(dir, "engine/build-three.mjs"),
    join(dir, "engine/motion"),
    join(dir, "package.json"),
    // Rewritten by every install, e.g. after a merge adds a dependency.
    join(root, "node_modules/.modules.yaml"),
    ...libraries(join(root, "lib")),
  ]
    .map(stamp)
    .join("");

let server = null;
let building = false;

function start() {
  server = spawn(
    process.execPath,
    ["--enable-source-maps", join(dir, "dist/index.mjs")],
    { stdio: ["inherit", "inherit", "inherit", "ipc"] },
  );
  server.on("exit", (code) => {
    server = null;
    // Exit code 0 means it drained for an update. During a build, the build
    // itself starts the next server.
    if (code === 0) {
      if (!building) start();
    } else {
      console.error(`[dev] server stopped (${code}); waiting for a change`);
    }
  });
}

const tell = (type) => {
  if (server?.connected) server.send({ type }, () => {});
};

const build = () =>
  new Promise((done) => {
    spawn("pnpm", ["run", "build"], { cwd: dir, stdio: "inherit" }).on(
      "exit",
      (code) => done(code === 0),
    );
  });

async function update() {
  building = true;
  // Keep the current server fully available until a good build exists.
  tell("resume");
  const ok = await build();
  building = false;
  if (!ok) {
    console.error(
      "[dev] build failed; the running server is OUT OF DATE until the next change",
    );
  } else if (server) {
    console.log("[dev] new build ready; restarting once the server is idle");
    tell("drain");
  } else {
    start();
  }
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server?.kill(signal);
    process.exit(0);
  });
}

let built = snapshot();
let seen = built;
await update();
for (;;) {
  await sleep(1500);
  const current = snapshot();
  // Wait for two equal readings so a half-finished merge is not built.
  if (current !== built && current === seen) {
    built = current;
    console.log("[dev] source changed; rebuilding");
    await update();
  }
  seen = current;
}
