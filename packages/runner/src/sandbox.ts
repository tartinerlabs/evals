import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { Sandbox } from "@vercel/sandbox";
import {
  type ContainerOptions,
  forwarded,
  local,
  logBuffer,
  type ProcessResult,
} from "./docker.ts";

// Sandbox images live in Vercel Container Registry. Only digest references are
// accepted so a record names the exact image, like a local Docker image ID.
export function sandboxImage(image: string): string {
  if (!/@sha256:[0-9a-f]{64}$/.test(image))
    throw new Error(
      `Pin Sandbox image ${image} by digest (<repository>@sha256:<digest>)`,
    );
  return image;
}

// Runs one command in a fresh, non-persistent Vercel Sandbox, with the same
// contract as `container()` in docker.ts. Mount sources are uploaded as
// tarballs; `output` mounts have their top-level regular files copied back.
// Commands run as root, as Docker containers do by default.
export async function sandbox(
  options: ContainerOptions,
): Promise<ProcessResult> {
  const env: Record<string, string> = {};
  for (const name of forwarded(options.env))
    env[name] = process.env[name] as string;
  Object.assign(env, options.values);

  const box = await Sandbox.create({
    image: options.image,
    persistent: false,
    ...(options.vcpus && { resources: { vcpus: options.vcpus } }),
    networkPolicy: options.network === "bridge" ? "allow-all" : "deny-all",
    // Session lifetime: the command budget plus room for uploads and copy-back.
    timeout: options.timeoutMs + 5 * 60_000,
  });
  const staging = await mkdtemp(join(tmpdir(), "eval-sandbox-"));
  try {
    const root = async (script: string, ...args: string[]) => {
      const result = await box.runCommand({
        cmd: "sh",
        args: ["-ec", script, "sh", ...args],
        sudo: true,
      });
      if (result.exitCode !== 0)
        throw new Error(`Sandbox setup failed: ${await result.stderr()}`);
      return result.stdout();
    };

    for (const [index, { source, target }] of options.mounts.entries()) {
      const archive = join(staging, `mount-${index}.tar`);
      local("tar", ["-cf", archive, "-C", source, "."], {
        env: { ...process.env, COPYFILE_DISABLE: "1" },
      });
      const remote = `/tmp/eval-mount-${index}.tar`;
      await box.writeFiles([
        { path: remote, content: await readFile(archive) },
      ]);
      await root(
        'mkdir -p "$1" && tar -xf "$2" -C "$1" --no-same-owner 2>/dev/null && rm "$2"',
        target,
        remote,
      );
    }

    const stdout = logBuffer();
    const stderr = logBuffer();
    const sink = (buffer: ReturnType<typeof logBuffer>) =>
      new Writable({
        write(chunk: Buffer, _encoding, callback) {
          buffer.append(chunk);
          callback();
        },
      });
    const [cmd, ...args] = options.command;
    const start = performance.now();
    let exitCode: number | null = null;
    let timeout = false;
    try {
      const result = await box.runCommand({
        cmd,
        args,
        cwd: "/workspace",
        env,
        sudo: true,
        stdin: options.input
          ? Readable.from([Buffer.from(options.input)])
          : undefined,
        stdout: sink(stdout),
        stderr: sink(stderr),
        timeoutMs: options.timeoutMs,
        signal: AbortSignal.timeout(options.timeoutMs + 60_000),
      });
      exitCode = result.exitCode;
    } catch (error) {
      if ((error as Error).name !== "TimeoutError") throw error;
      timeout = true;
    }
    const durationMs = Math.round(performance.now() - start);
    timeout ||= durationMs >= options.timeoutMs;

    for (const [
      index,
      { source, target, output },
    ] of options.mounts.entries()) {
      if (!output) continue;
      const outbox = `/tmp/eval-output-${index}`;
      const names = await root(
        'mkdir -p "$2"; find "$1" -maxdepth 1 -type f -size -8193k -exec cp {} "$2" \\; ; chmod -R a+rX "$2"; find "$2" -maxdepth 1 -type f -printf "%f\\0"',
        target,
        outbox,
      );
      for (const name of names.split("\0").filter(Boolean)) {
        const data = await box.readFileToBuffer({ path: `${outbox}/${name}` });
        if (data)
          await writeFile(join(source, name), data, {
            flag: "wx",
            mode: 0o600,
          });
      }
    }

    return {
      exitCode: timeout ? null : exitCode,
      timeout,
      durationMs,
      stdout: stdout.text(),
      stderr: stderr.text(),
    };
  } finally {
    await rm(staging, { recursive: true, force: true });
    await box.stop().catch(() => {
      console.error(
        `Could not stop sandbox ${box.name}. Stop it with: pnpm dlx sandbox stop ${box.name}`,
      );
    });
  }
}
