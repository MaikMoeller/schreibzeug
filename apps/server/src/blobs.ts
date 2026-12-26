import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type BlobStore = {
  /** Stores the bytes and returns their SHA-256, which is also their key. Storing twice is free. */
  put: (bytes: Uint8Array) => Promise<string>;
  get: (sha256: string) => Promise<Uint8Array>;
  /** Every blob with when it was last stored, for the collection of the unused (blob-collection.ts). */
  list: () => Promise<{ sha256: string; storedAt: Date }[]>;
  /**
   * Löscht den Blob nur, wenn er seit `storedAt`, der Zeit aus der Liste, nicht erneut gespeichert wurde,
   * und sagt, ob es ihn gelöscht hat. Sonst überschnitte sich das erneute Speichern mit der Sammlung.
   */
  remove: (sha256: string, storedAt: Date) => Promise<boolean>;
};

const SHA256 = /^[0-9a-f]{64}$/;

export const sha256Of = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

/**
 * Eine Aufgabe nach der anderen je Schlüssel, in der Reihenfolge, in der sie kommen. Der Server ist ein
 * einzelner Prozess, das genügt also, um `put` und `remove` desselben Blobs zu trennen. Die Sperre gilt
 * je Datei, nicht je Store, weil mehrere Stores denselben Ordner öffnen können.
 */
const queues = new Map<string, Promise<void>>();
const exclusively = <T>(key: string, task: () => Promise<T>): Promise<T> => {
  const result = (queues.get(key) ?? Promise.resolve()).then(task);
  const settled = result.then(
    () => undefined,
    () => undefined,
  );
  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return result;
};

/**
 * Content-addressed files under `dir/ab/abcdef…`. A blob is written to a temporary name and then
 * renamed, so a crash never leaves a half-written blob under a real key.
 */
export const createBlobStore = (dir: string): BlobStore => {
  const pathOf = (sha256: string): string => {
    if (!SHA256.test(sha256)) throw new Error(`not a blob key: ${sha256}`);
    return join(dir, sha256.slice(0, 2), sha256);
  };

  const write = async (sha256: string, target: string, bytes: Uint8Array): Promise<void> => {
    await mkdir(join(dir, sha256.slice(0, 2)), { recursive: true });
    const temporary = join(dir, `.tmp-${randomUUID()}`);
    try {
      await writeFile(temporary, bytes);
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  };

  return {
    put: async (bytes) => {
      const sha256 = sha256Of(bytes);
      const target = pathOf(sha256);
      // Unter der Sperre des Blobs: So löscht die Sammlung (`remove`) ihn weder zwischen der Prüfung und
      // der neuen Zeit noch danach, solange die Zeile, die auf ihn zeigt, nicht geschrieben ist.
      await exclusively(target, async () => {
        // Erneut gespeichert: Die neue Zeit hält die Sammlung fern, bis seine Zeile geschrieben ist.
        if (await exists(target)) {
          const now = new Date();
          return utimes(target, now, now);
        }
        return write(sha256, target, bytes);
      });
      return sha256;
    },
    get: async (sha256) => new Uint8Array(await readFile(pathOf(sha256))),
    list: async () => {
      const folders = await readdir(dir).catch(() => [] as string[]);
      const names = (
        await Promise.all(folders.map((folder) => readdir(join(dir, folder)).catch(() => [] as string[])))
      )
        .flat()
        .filter((name) => SHA256.test(name));
      const listed = await Promise.all(
        names.map((sha256) =>
          stat(pathOf(sha256)).then(
            ({ mtime }) => ({ sha256, storedAt: mtime }),
            () => null, // removed meanwhile
          ),
        ),
      );
      return listed.filter((blob) => blob !== null);
    },
    remove: (sha256, storedAt) => {
      const target = pathOf(sha256);
      return exclusively(target, async () => {
        // Die Liste ist älter als die Sperre: Was inzwischen erneut gespeichert wurde, hat eine neuere Zeit.
        const current = await stat(target).then(
          ({ mtime }) => mtime,
          () => null, // schon weg
        );
        if (current === null || current.getTime() !== storedAt.getTime()) return false;
        await rm(target, { force: true });
        return true;
      });
    },
  };
};
