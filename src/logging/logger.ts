export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogBindings = Record<string, unknown>;

export type Logger = {
  debug(message: string, bindings?: LogBindings): void;
  info(message: string, bindings?: LogBindings): void;
  warn(message: string, bindings?: LogBindings): void;
  error(message: string, bindings?: LogBindings): void;
  child(bindings: LogBindings): Logger;
};

const LEVEL_WEIGHT: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function isLevel(value: string): value is LogLevel {
  return value === "debug" || value === "info" || value === "warn" || value === "error";
}

export function createLogger(options: { level?: string; json?: boolean; bindings?: LogBindings } = {}): Logger {
  const level: LogLevel = options.level !== undefined && isLevel(options.level) ? options.level : "info";
  const json = options.json ?? false;
  const base = options.bindings ?? {};
  const threshold = LEVEL_WEIGHT[level];

  function write(entryLevel: LogLevel, message: string, bindings?: LogBindings): void {
    if (LEVEL_WEIGHT[entryLevel] < threshold) return;
    const merged = { ...base, ...bindings };
    const timestamp = new Date().toISOString();
    const line = json
      ? JSON.stringify({ timestamp, level: entryLevel, message, ...merged })
      : `${timestamp} ${entryLevel.toUpperCase()} ${message}${Object.keys(merged).length > 0 ? ` ${JSON.stringify(merged)}` : ""}`;
    const stream = entryLevel === "error" ? process.stderr : process.stdout;
    stream.write(`${line}\n`);
  }

  return {
    debug: (message, bindings) => write("debug", message, bindings),
    info: (message, bindings) => write("info", message, bindings),
    warn: (message, bindings) => write("warn", message, bindings),
    error: (message, bindings) => write("error", message, bindings),
    child: (bindings) => createLogger({ level, json, bindings: { ...base, ...bindings } }),
  };
}
