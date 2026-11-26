import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export interface LcuCredentials {
  port: number;
  password: string;
  pid: number | null;
}

/** Parses the LCU lockfile: "LeagueClient:<pid>:<port>:<password>:<protocol>". */
export function parseLockfile(content: string): LcuCredentials | null {
  const parts = content.trim().split(":");
  if (parts.length < 5) return null;
  const [, pid, port, password, protocol] = parts;
  const portNumber = Number(port);
  if (!Number.isInteger(portNumber) || portNumber <= 0 || portNumber > 65535) return null;
  if (!password || protocol !== "https") return null;
  return { port: portNumber, password, pid: Number(pid) || null };
}

/**
 * Reads an argument from a LeagueClientUx command line. Windows quotes whole
 * arguments ("--name=C:\Riot Games\..."); other forms are --name="value" and --name=value.
 */
export function readCommandLineArgument(commandLine: string, name: string): string | null {
  const match = commandLine.match(new RegExp(`"--${name}=([^"]*)"|--${name}="([^"]*)"|--${name}=([^\\s"]+)`));
  return match ? (match[1] ?? match[2] ?? match[3] ?? null) : null;
}

/** Install directories to look for a lockfile in, most likely first. */
export function defaultInstallDirectories(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform === "darwin") return ["/Applications/League of Legends.app/Contents/LoL"];
  if (platform !== "win32") return [];
  const roots = new Set(["C:\\Riot Games\\League of Legends"]);
  for (const base of [env.ProgramFiles, env["ProgramFiles(x86)"], env.SystemDrive && `${env.SystemDrive}\\Riot Games`]) {
    if (base) roots.add(base.endsWith("Riot Games") ? join(base, "League of Legends") : join(base, "Riot Games", "League of Legends"));
  }
  return [...roots];
}

export async function readLockfile(installDirectory: string): Promise<LcuCredentials | null> {
  try {
    return parseLockfile(await readFile(join(installDirectory, "lockfile"), "utf8"));
  } catch {
    return null;
  }
}

/**
 * Asks the OS for the running LeagueClientUx command line and returns its
 * install directory. Slower than reading a lockfile, so callers throttle it.
 */
export function findInstallDirectoryFromProcess(platform: NodeJS.Platform): Promise<string | null> {
  const query =
    platform === "win32"
      ? {
          file: "powershell.exe",
          args: [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance -ClassName Win32_Process -Filter \"Name = 'LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine",
          ],
        }
      : platform === "darwin"
        ? { file: "/bin/ps", args: ["-A", "-o", "args="] }
        : null;
  if (!query) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(query.file, query.args, { windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      if (error) return resolve(null);
      const line = stdout.split(/\r?\n/).find((entry) => entry.includes("LeagueClientUx"));
      resolve(line ? readCommandLineArgument(line, "install-directory") : null);
    });
  });
}
