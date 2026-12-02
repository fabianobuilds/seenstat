// The OpenRouter key: from OPENROUTER_API_KEY or from a file (--key-file). Never from an argument, never printed.

import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";

export class KeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KeyError";
  }
}

const expandHome = (path: string) => (path === "~" ? homedir() : path.startsWith("~/") ? `${homedir()}${path.slice(1)}` : path);

export interface KeySources {
  keyFile: string | null;
  env?: NodeJS.ProcessEnv;
  read?: (path: string) => string;
  /** Permission bits of the key file; default from statSync. null when unknown. */
  mode?: (path: string) => number | null;
  /** Receives a warning, e.g. that others can read the key file. Default: nothing. */
  warn?: (message: string) => void;
}

const fileMode = (path: string): number | null => {
  try {
    return statSync(path).mode;
  } catch {
    return null;
  }
};

/** True when the group or everyone may read or write the file (mode & 0o077). Never on Windows, where the bits mean nothing. */
export function keyFileTooOpen(mode: number | null, platform: string = process.platform): boolean {
  return platform !== "win32" && mode !== null && (mode & 0o077) !== 0;
}

/** Loads the key. The file wins over the environment. Error messages never contain the key or the file content. */
export function loadKey({ keyFile, env = process.env, read = (p) => readFileSync(p, "utf8"), mode = fileMode, warn }: KeySources): string {
  if (keyFile) {
    const path = expandHome(keyFile);
    let content: string;
    try {
      if (read === undefined || statSync(path, { throwIfNoEntry: false })?.isDirectory()) throw new Error("directory");
      content = read(path);
    } catch {
      throw new KeyError(`Cannot read the key file "${keyFile}". It should contain only the OpenRouter key.`);
    }
    if (warn && keyFileTooOpen(mode(path))) warn(`Warning: other users on this computer can read the key file "${keyFile}". Run: chmod 600 "${keyFile}"`);
    const key = content.trim();
    if (key === "" || /\s/.test(key)) throw new KeyError(`The key file "${keyFile}" must contain only the key, on one line.`);
    return key;
  }
  const key = env.OPENROUTER_API_KEY?.trim();
  if (!key) throw new KeyError("No OpenRouter key. Set OPENROUTER_API_KEY or pass --key-file <path>. Get a key at https://openrouter.ai/keys");
  return key;
}
