import { existsSync } from "node:fs";
import type { AlertModule } from "./alerts/sink.ts";
import { buildApp } from "./api/app.ts";
import { loadConfig } from "./config/index.ts";
import { openDatabase } from "./database/db.ts";
import { createLogger } from "./logging/logger.ts";
import { createOrderRepository } from "./orders/repository.ts";
import { createTransactionRepository } from "./transactions/repository.ts";
import { createEventRepository } from "./webhook/repository.ts";

// Local runs use .env; docker-compose injects the same values directly.
// Real environment variables always win over the file.
if (existsSync(".env")) {
  try {
    process.loadEnvFile(".env");
  } catch {
    // A malformed .env must not stop the server; explicit env vars still apply.
  }
}

const config = loadConfig();
const logger = createLogger({
  level: config.logLevel,
  json: config.nodeEnv === "production",
});

if (config.webhookSecret === "") {
  logger.warn("WEBHOOK_SECRET is not set; incoming webhooks are not authenticated");
}

const db = openDatabase(config.databasePath);
const repository = createEventRepository(db);
const orders = createOrderRepository(db);
const transactions = createTransactionRepository(db);

// The optional Alert module is loaded dynamically so Core keeps working when
// the module folder is deleted. A load failure is reported, never fatal.
let alert: AlertModule | null = null;
if (config.enableAlert) {
  try {
    const { createAlertModule } = await import("../modules/alert/src/module.ts");
    alert = createAlertModule({
      logger,
      configPath: config.alertConfigPath,
      debug: config.alertDebug,
    });
  } catch (error) {
    logger.warn("alert module failed to load; continuing without it", {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

const app = buildApp({
  config,
  repository,
  logger,
  db,
  orders,
  transactions,
  alert: alert ?? undefined,
});
if (alert !== null) alert.register(app);

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("shutting down", { signal });
  try {
    await app.close();
  } finally {
    alert?.close();
    repository.close();
    process.exit(0);
  }
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void shutdown(signal);
  });
}

try {
  await app.listen({ port: config.port, host: config.host });
  logger.info("EasyBridge listening", {
    host: config.host,
    port: config.port,
    env: config.nodeEnv,
    database: config.databasePath,
  });
} catch (error) {
  logger.error("failed to start server", {
    message: error instanceof Error ? error.message : String(error),
  });
  repository.close();
  process.exit(1);
}
