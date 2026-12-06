import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Logger } from "../../../src/logging/logger.ts";
import type { AlertTtsEngine } from "./config.ts";

// Text-to-speech for the alert overlay.
//
// Two interchangeable backends are supported:
//
//   * "google" - Google Translate's public TTS endpoint, called with the
//     global fetch API. This needs no host dependency at all, so it is the
//     default backend.
//   * "gtts"   - the local Python `gTTS` package, used when Python is present.
//
// `auto` tries the Node backend first and falls back to gTTS if the request
// fails. When neither backend is usable the engine reports available=false and
// the module keeps working without audio.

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
  engine?: AlertTtsEngine;
  timeoutMs?: number;
  pythonCommand?: string;
  // Tests inject a fake fetch so no request leaves the process.
  fetchImpl?: typeof fetch;
};

const GOOGLE_TTS_ENDPOINT = "https://translate.google.com/translate_tts";
const GOOGLE_TTS_MAX_CHARS = 180; // Google rejects very long single requests.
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

// Google bills per request by length, so a long template is split on word
// boundaries and the MP3 frames are concatenated. Browsers and OBS play the
// concatenated file fine.
function splitForGoogle(text: string): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= GOOGLE_TTS_MAX_CHARS) return [cleaned];
  const chunks: string[] = [];
  let current = "";
  for (const word of cleaned.split(" ")) {
    if (current === "") {
      current = word;
    } else if (current.length + 1 + word.length <= GOOGLE_TTS_MAX_CHARS) {
      current += ` ${word}`;
    } else {
      chunks.push(current);
      current = word;
    }
  }
  if (current !== "") chunks.push(current);
  return chunks;
}

export function createTtsEngine(options: TtsEngineOptions): TtsEngine {
  const { logger } = options;
  const timeoutMs = options.timeoutMs ?? 20000;
  const engine = options.engine ?? "auto";
  const doFetch = options.fetchImpl ?? fetch;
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

  const wantsGoogle = engine === "google" || engine === "auto";
  const wantsGtts = engine === "gtts" || engine === "auto";
  const googleUsable = wantsGoogle && typeof doFetch === "function";
  const python = wantsGtts ? (options.pythonCommand ?? detectPython()) : null;
  const gttsUsable = wantsGtts && python !== null;

  type Backend = { name: string; run(text: string, target: string): Promise<void> };
  const backends: Backend[] = [];

  if (googleUsable) {
    backends.push({
      name: "google",
      async run(text, target) {
        const speed = options.slow ? 0.5 : 1;
        const buffers: Buffer[] = [];
        for (const part of splitForGoogle(text)) {
          const url =
            `${GOOGLE_TTS_ENDPOINT}?ie=UTF-8&client=tw-ob` +
            `&tl=${encodeURIComponent(options.lang)}&ttsspeed=${speed}` +
            `&q=${encodeURIComponent(part)}`;
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), timeoutMs);
          try {
            const response = await doFetch(url, {
              signal: controller.signal,
              headers: {
                "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) EasyBridge/0.1",
              },
            });
            if (!response.ok) throw new Error(`google tts responded ${response.status}`);
            const audio = Buffer.from(await response.arrayBuffer());
            if (audio.length === 0) throw new Error("google tts returned no audio");
            buffers.push(audio);
          } finally {
            clearTimeout(timer);
          }
        }
        writeFileSync(target, Buffer.concat(buffers));
      },
    });
  }

  if (gttsUsable) {
    const command = python as string;
    backends.push({
      name: "gtts",
      run(text, target) {
        return new Promise<void>((resolve, reject) => {
          execFile(
            command,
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
        });
      },
    });
  }

  const available = dirWritable && backends.length > 0;
  const reason = available
    ? null
    : !dirWritable
      ? "tts cache directory is not writable"
      : engine === "gtts"
        ? "python with the gtts package was not found on PATH"
        : "no tts backend is available";

  if (available) {
    logger.info("alert tts engine ready", {
      engine,
      backends: backends.map((backend) => backend.name),
      lang: options.lang,
      slow: options.slow,
      dir: options.cacheDir,
    });
  } else {
    logger.warn("alert tts unavailable; alerts will be silent", { engine, reason });
  }

  function run(text: string, target: string): Promise<void> {
    // Calls are serialized so a burst of donations cannot spawn a storm of
    // requests or processes.
    const next = chain.then(async () => {
      let lastError: unknown = null;
      for (const backend of backends) {
        try {
          await backend.run(text, target);
          return;
        } catch (error) {
          lastError = error;
          logger.warn("alert tts backend failed", {
            backend: backend.name,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    });
    chain = next.catch(() => {});
    return next;
  }

  async function synthesize(text: string): Promise<string> {
    if (!available) throw new Error(reason ?? "tts unavailable");
    const key = createHash("sha1")
      .update(`${options.lang}\n${options.slow ? "1" : "0"}\n${engine}\n${text}`)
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
