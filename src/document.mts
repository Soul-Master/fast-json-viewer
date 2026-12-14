export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type Path = (string | number)[];
export type Match = { path: Path; part: "key" | "value" };
type Container = JsonValue[] | { [key: string]: JsonValue };

export const PAGE_SIZE = 100;
export const MAX_DEPTH = 48;
export const MAX_MATCHES = 1000;

// Parsed documents are immutable. Arrays need no index, even for a million items.
const keys = new WeakMap<Container, string[]>();
function objectKeys(value: Container) {
  let list = keys.get(value);
  if (!list) {
    list = Object.keys(value);
    keys.set(value, list);
  }
  return list;
}

export function isContainer(value: JsonValue | undefined): value is Container {
  return value !== null && typeof value === "object";
}

export function childCount(value: JsonValue) {
  if (!isContainer(value)) return 0;
  return Array.isArray(value) ? value.length : objectKeys(value).length;
}

export function* children(value: Container, start = 0, limit = PAGE_SIZE): Generator<[string | number, JsonValue]> {
  const end = Math.min(start + limit, childCount(value));
  for (let i = start; i < end; i++) {
    if (Array.isArray(value)) yield [i, value[i]];
    else {
      const key = objectKeys(value)[i];
      yield [key, value[key]];
    }
  }
}

export function pagesForPath(root: JsonValue, path: Path) {
  const pages = new Map<string, number>();
  let value = root;
  for (const [depth, key] of path.entries()) {
    if (!isContainer(value)) break;
    const index = typeof key === "number" ? key : objectKeys(value).indexOf(key);
    pages.set(JSON.stringify(path.slice(0, depth)), index - index % PAGE_SIZE);
    value = Array.isArray(value) ? value[Number(key)] : value[key];
  }
  return pages;
}

export async function findMatches(root: JsonValue, query: string, signal: AbortSignal, progress: (visited: number) => void) {
  const needle = query.toLowerCase();
  const matches: Match[] = [];
  let visited = 0;
  let depthLimited = false;
  let deadline = performance.now() + 8;
  // Keep one iterator per open ancestor instead of allocating a path per sibling.
  const stack = [children([root])];
  const path: Path = [];
  while (stack.length) {
    if (++visited % 512 === 0 && performance.now() >= deadline) {
      progress(visited);
      await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
      deadline = performance.now() + 8;
    }
    const next = stack.at(-1)!.next();
    if (next.done) {
      stack.pop();
      continue;
    }
    const [key, value] = next.value;
    path.length = stack.length - 1;
    if (path.length) {
      path[path.length - 1] = key;
      if (String(key).toLowerCase().includes(needle)) matches.push({ path: path.slice(), part: "key" });
    }
    if (!isContainer(value)) {
      if (String(value).toLowerCase().includes(needle)) matches.push({ path: path.slice(), part: "value" });
    } else if (path.length < MAX_DEPTH) {
      stack.push(children(value, 0, Infinity));
    } else if (childCount(value)) {
      depthLimited = true;
    }
    if (matches.length >= MAX_MATCHES) {
      matches.length = MAX_MATCHES;
      break;
    }
  }
  return { matches, depthLimited };
}
