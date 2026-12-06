import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Logger } from "../../../src/logging/logger.ts";

// Text-to-speech backed by gTTS (Google Text-to-Speech) through the local
// Python interpreter. gTTS is an optional, host-provided dependency: if Python
// or the gTTS package is missing the engine reports available=false and the
// module keeps working without audio.

export type TtsEngine = {
  available: boolean;
  reason: string | null;
  lang: string;
  synthesize(text: string): Promise<string>;
};

export type TtsEngineOptions = {
  logger: Logger;
  cacheDir: string;
  lang: string;
  slow: boolean;
  pythonCommand?: string;
  timeoutMs?: number;
};

const SYNTH_SCRIPT =
  "import sys; from gtts import gTTS; " +
  "gTTS(text=sys.argv[1], lang=sys.argv[2], slow=(sys.argv[3] == '1')).save(sys.argv[4])";

function detectPython(): string | null {
  const candidates = process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"];
  for (const command of candidates) {
    const probe = spawnSync(command, ["-c", "import gtts"], {
      stdio: "ignore",
      timeout: 15000,
      windowsHide: true,
    });
    if (probe.status === 0) return command;
  }
  return null;
}

export function createTtsEngine(options: TtsEngineOptions): TtsEngine {
  const { logger } = options;
  const timeoutMs = options.timeoutMs ?? 20000;
  const inFlight = new Map<string, Promise<string>>();
  let chain: Promise<unknown> = Promise.resolve();

  let dirWritable = true;
  try {
    mkdirSync(options.cacheDir, { recursive: true });
  } catch (error) {
    dirWritable = false;
    logger.warn("alert tts cache directory is not writable", {
      dir: options.cacheDir,
      message: error instanceof Error ? error.message : String(error),
    });
  }

  const python = options.pythonCommand ?? detectPython();
  const available = python !== null && dirWritable;
  const reason = available
    ? null
    : python === null
      ? "python with the gtts package was not found on PATH"
      : "tts cache directory is not writable";

  if (available) {
    logger.info("alert tts engine ready", {
      python,
      lang: options.lang,
      slow: options.slow,
      dir: options.cacheDir,
    });
  } else {
    logger.warn("alert tts unavailable; alerts will be silent", { reason });
  }

  function run(text: string, target: string): Promise<void> {
    // gTTS calls are serialized so a burst of donations cannot spawn a storm
    // of Python processes.
    const next = chain.then(
      () =>
        new Promise<void>((resolve, reject) => {
          execFile(
            python as string,
            ["-c", SYNTH_SCRIPT, text, options.lang, options.slow ? "1" : "0", target],
            { timeout: timeoutMs, windowsHide: true },
            (error, _stdout, stderr) => {
              if (error) {
                reject(new Error(stderr?.trim() || error.message));
                return;
              }
              resolve();
            },
          );
        }),
    );
    chain = next.catch(() => {});
    return next;
  }

  async function synthesize(text: string): Promise<string> {
    if (!available) throw new Error(reason ?? "tts unavailable");
    const key = createHash("sha1")
      .update(`${options.lang}\n${options.slow ? "1" : "0"}\n${text}`)
      .digest("hex");
    const target = join(options.cacheDir, `${key}.mp3`);

    if (existsSync(target) && statSync(target).size > 0) return target;

    const existing = inFlight.get(key);
    if (existing !== undefined) return existing;

    const job = run(text, target)
      .then(() => target)
      .finally(() => {
        inFlight.delete(key);
      });
    inFlight.set(key, job);
    return job;
  }

  return { available, reason, lang: options.lang, synthesize };
}
