import { buildApp } from "./api/app.ts";
import { loadConfig } from "./config/index.ts";
import { openDatabase } from "./database/db.ts";
import { createLogger } from "./logging/logger.ts";
import { createOrderRepository } from "./orders/repository.ts";
import { createTransactionRepository } from "./transactions/repository.ts";
import { createEventRepository } from "./webhook/repository.ts";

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
const app = buildApp({ config, repository, logger, db, orders, transactions });

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("shutting down", { signal });
  try {
    await app.close();
  } finally {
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
