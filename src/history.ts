import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function saveRecord(directory: string, data: unknown) {
  const temporary = join(directory, "run.json.tmp");
  await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, {
    mode: 0o600,
  });
  await rename(temporary, join(directory, "run.json"));
}

export async function createRun(root: string, id: string) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const directory = join(root, id);
  await mkdir(directory, { mode: 0o700 });
  return directory;
}

export function outcome(checks: readonly boolean[]): "pass" | "fail" {
  return checks.length > 0 && checks.every(Boolean) ? "pass" : "fail";
}

export function runDirectory(root: string, id: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
    throw new Error("Invalid run ID");
  return join(root, id);
}

export async function listRecords<T extends object>(
  root: string,
): Promise<T[]> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const directories = await readdir(root, { withFileTypes: true });
  const results = await Promise.all(
    directories
      .filter((item) => item.isDirectory())
      .map(async ({ name }) => {
        try {
          return {
            record: JSON.parse(
              await readFile(join(root, name, "run.json"), "utf8"),
            ) as T,
          };
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT")
            return undefined;
          throw error;
        }
      }),
  );
  return results.flatMap((item) => (item ? [item.record] : []));
}
