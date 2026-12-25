import app from "./app";
import { isIdle, setDraining } from "./routes/puppet";
import { logger } from "./lib/logger";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const server = app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});

// The development runner (dev.mjs) asks an outdated server to drain over IPC.
if (process.env.NODE_ENV === "development" && process.send) {
  let timer: NodeJS.Timeout | undefined;
  process.on("message", (message: { type?: string }) => {
    clearInterval(timer);
    setDraining(message.type === "drain");
    if (message.type !== "drain") return;
    timer = setInterval(() => {
      if (!isIdle()) return;
      clearInterval(timer);
      logger.info("Restarting with the new build");
      // Lets in-flight requests finish, with a cap for stuck connections.
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 120_000).unref();
    }, 500);
  });
  // Do not keep the port if the runner is gone.
  process.on("disconnect", () => process.exit(0));
}
