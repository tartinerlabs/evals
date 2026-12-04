import { spawn, spawnSync } from "node:child_process";
import type { Command } from "./config.ts";

export function local(
  command: string,
  args: readonly string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; input?: Buffer } = {},
): string {
  const result = spawnSync(command, args, {
    ...options,
    encoding: "utf8",
    timeout: 120_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command}: ${result.stderr.trim() || result.status}`);
  return result.stdout.trim();
}

export function imageId(image: string): string {
  return local("docker", ["image", "inspect", "--format", "{{.Id}}", image]);
}

export type ProcessResult = {
  exitCode: number | null;
  timeout: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
};

export type ContainerOptions = {
  image: string;
  command: Command;
  timeoutMs: number;
  // `output` mounts are copied back to `source` after the run where the
  // runtime has no bind mounts (Sandbox); Docker bind mounts are live.
  mounts: readonly {
    source: string;
    target: string;
    readOnly?: boolean;
    output?: boolean;
  }[];
  network?: "none" | "bridge";
  // Sandbox vCPUs (2048 MB memory each); Docker ignores it.
  vcpus?: number;
  env?: readonly string[];
  values?: { EVAL_MODEL: string; EVAL_REASONING: string };
  input?: string;
};

// Names of forwarded host variables, checked the same way for every runtime.
export function forwarded(names: readonly string[] = []): string[] {
  for (const name of names) {
    if (
      !/^[A-Z_][A-Z0-9_]*$/.test(name) ||
      name.startsWith("EVAL_") ||
      !process.env[name]
    ) {
      throw new Error(
        `Missing or invalid harness environment variable ${name}`,
      );
    }
  }
  return [...names];
}

export async function container(
  options: ContainerOptions,
): Promise<ProcessResult> {
  const args = [
    "create",
    "--interactive",
    "--pull",
    "never",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--pids-limit",
    "256",
    "--network",
    options.network ?? "none",
    "--workdir",
    "/workspace",
  ];
  for (const { source, target, readOnly } of options.mounts) {
    if (source.includes(","))
      throw new Error("Docker mount paths must not contain commas");
    args.push(
      "--mount",
      `type=bind,source=${source},target=${target}${readOnly ? ",readonly" : ""}`,
    );
  }
  for (const name of forwarded(options.env)) args.push("--env", name);
  for (const [name, value] of Object.entries(options.values ?? {})) {
    args.push("--env", `${name}=${value}`);
  }
  const [entrypoint, ...parameters] = options.command;
  const id = local("docker", [
    ...args,
    "--entrypoint",
    entrypoint,
    options.image,
    ...parameters,
  ]);
  try {
    return await new Promise<ProcessResult>((resolve, reject) => {
      const start = performance.now();
      const child = spawn("docker", ["start", "--attach", "--interactive", id]);
      const stdout = logBuffer();
      const stderr = logBuffer();
      let timeout = false;
      const timer = setTimeout(() => {
        timeout = true;
        spawnSync("docker", ["rm", "-f", id], { timeout: 5_000 });
        child.kill("SIGKILL");
      }, options.timeoutMs);
      child.stdout.on("data", stdout.append);
      child.stderr.on("data", stderr.append);
      child.stdin.on("error", () => undefined);
      child.stdin.end(options.input ?? "");
      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("close", (exitCode) => {
        clearTimeout(timer);
        resolve({
          exitCode,
          timeout,
          durationMs: Math.round(performance.now() - start),
          stdout: stdout.text(),
          stderr: stderr.text(),
        });
      });
    });
  } finally {
    const result = spawnSync("docker", ["rm", "-f", id], {
      encoding: "utf8",
      timeout: 5_000,
    });
    if (result.status !== 0 && !result.stderr?.includes("No such container")) {
      console.error(
        `Docker could not remove container ${id}. Check the local Docker daemon.`,
      );
    }
  }
}

export function logBuffer() {
  const chunks: Buffer[] = [];
  const limit = 1024 * 1024;
  let length = 0;
  let truncated = false;
  return {
    append(chunk: Buffer) {
      const remaining = limit - length;
      if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
      length += Math.min(chunk.length, remaining);
      truncated ||= chunk.length > remaining;
    },
    text() {
      return (
        Buffer.concat(chunks).toString("utf8") +
        (truncated ? "\n[log truncated]\n" : "")
      );
    },
  };
}
