import type { DocumentSession } from "../../app/state/model";

const key = "notespace.versions.enabled";
const day = 86400000;
const MiB = 1024 * 1024;
export interface Version {
  id: number;
  path: string;
  date: number;
  bytes: number;
}
export function enabled() {
  try {
    return localStorage.getItem(key) === "yes";
  } catch {
    return false;
  }
}
export function enable(value: boolean) {
  if (value) localStorage.setItem(key, "yes");
  else localStorage.removeItem(key);
}

// Keep indices separate so listing / pruning never fetches document bodies.
export function retain(recent: Version[], now: number) {
  const counts = new Map<string, number>();
  let total = 0;
  return recent
    .filter((v) => {
      const n = counts.get(v.path) ?? 0;
      if (n >= 10 || v.date < now - 30 * day || total + v.bytes > 32 * MiB) return false;
      counts.set(v.path, n + 1);
      total += v.bytes;
      return true;
    })
    .slice(0, 200);
}
let tail: Promise<unknown> = Promise.resolve();
function run<T>(
  action: (index: IDBObjectStore, body: IDBObjectStore, done: (value: T) => void) => void,
): Promise<T> {
  const task = tail.then(
    () =>
      new Promise<T>((resolve, reject) => {
        const open = indexedDB.open("notespace-local-versions", 1);
        open.onupgradeneeded = () => {
          open.result.createObjectStore("list", { keyPath: "id", autoIncrement: true });
          open.result.createObjectStore("text");
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          try {
            const tx = db.transaction(["list", "text"], "readwrite");
            let result: T;
            tx.onabort = () => reject(tx.error);
            tx.oncomplete = () => resolve(result);
            action(tx.objectStore("list"), tx.objectStore("text"), (value) => {
              result = value;
            });
          } catch (e) {
            reject(e);
          } finally {
            db.close();
          }
        };
      }),
  );
  tail = task.catch(() => undefined);
  return task;
}
function prune(
  index: IDBObjectStore,
  body: IDBObjectStore,
  done: (kept: Version[]) => void,
) {
  const read = index.getAll();
  read.onsuccess = () => {
    const rows: Version[] = read.result.reverse();
    const kept = retain(rows, Date.now());
    const ids = new Set(kept.map((v) => v.id));
    for (const row of rows)
      if (!ids.has(row.id)) {
        index.delete(row.id);
        body.delete(row.id);
      }
    done(kept);
  };
}
export function versions() {
  return run<Version[]>(prune);
}
export function restore(id: number) {
  return run<string | undefined>((index, body, done) =>
    prune(index, body, (rows) => {
      if (!rows.some((row) => row.id === id)) {
        done(undefined);
        return;
      }
      const value = body.get(id);
      value.onsuccess = () => done(value.result);
    }),
  );
}
export function clearVersions() {
  return run<void>((index, body, done) => {
    index.clear();
    body.clear();
    done();
  });
}
export async function rememberPrevious(
  session: Pick<DocumentSession, "kind" | "path" | "savedText" | "dirty">,
) {
  const { path, savedText: text } = session;
  if (
    !session.dirty ||
    session.kind !== "markdown" ||
    text === undefined ||
    path.startsWith("untitled://") ||
    !enabled()
  )
    return;
  if (text.length > 2 * MiB) throw new Error("limit");
  await run<void>((index, body, done) => {
    const save = index.add({ path, date: Date.now(), bytes: text.length * 2 });
    save.onsuccess = () => {
      body.add(text, save.result);
      prune(index, body, () => done());
    };
  });
}
