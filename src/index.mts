type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
type Path = (string | number)[];
type Match = { path: Path; part: "key" | "value" };

interface TreeRow {
  id: string;
  key: string | number | null;
  value: JsonValue;
  depth: number;
  sticky: boolean;
  stickyLevel: number;
  expanded: boolean;
  selected: boolean;
  matchPart: Match["part"] | "";
  matchQuery: string;
}

const MAX_PREVIEW_ITEMS = 5;
const MAX_STRING_PREVIEW = 120;
const MAX_ROWS_PER_LEVEL = 2_000;
const STICKY_ROW_HEIGHT = 24;
const ROOT_PATH_ID = "[]";

let root: JsonValue | undefined;
let expanded = new Set([ROOT_PATH_ID]);
let selectedPathIds = new Set<string>();
let visiblePathIds: string[] = [];
let lastSelectedPathId: string | null = null;
let searchMatchPathId: string | null = null;
let searchMatchPart: Match["part"] | "" = "";
let searchQuery = "";
let searchMatches: Match[] = [];
let searchMatchIndex = -1;
let fileSize = 0;
let dragDepth = 0;
let dropAreaTitle = "Drop JSON file";
let dropAreaMessage = "Waiting for file.";
let mainStatusText = "Ready.";
let stickyRowBounds: { row: HTMLElement; endOffset: number; level: number }[] = [];
let stickyUpdateFrame = 0;

const viewport = document.querySelector<HTMLElement>("#viewport")!;
const tree = document.querySelector<HTMLElement>("#tree")!;
const emptyState = document.querySelector<HTMLElement>("#emptyState")!;
const emptyStatus = document.querySelector<HTMLElement>("#emptyStatus")!;
const statusMainEl = document.querySelector<HTMLElement>("#statusMain")!;
const selectionStatusEl = document.querySelector<HTMLElement>("#selectionStatus")!;
const memoryStatusEl = document.querySelector<HTMLElement>("#memoryStatus")!;
const performanceStatusEl = document.querySelector<HTMLElement>("#performanceStatus")!;
const openMenuList = document.querySelector<HTMLElement>("#openMenuList")!;
const fileInput = document.querySelector<HTMLInputElement>("#fileInput")!;
const openButton = document.querySelector<HTMLButtonElement>("#openButton")!;
const openLocalButton = document.querySelector<HTMLButtonElement>("#openLocalButton")!;
const rootLevelButton = document.querySelector<HTMLButtonElement>("#rootLevelButton")!;
const expandSelectedButton = document.querySelector<HTMLButtonElement>("#expandSelectedButton")!;
const collapseSelectedButton = document.querySelector<HTMLButtonElement>("#collapseSelectedButton")!;
const expandOneSelectedButton = document.querySelector<HTMLButtonElement>("#expandOneSelectedButton")!;
const collapseChildrenButton = document.querySelector<HTMLButtonElement>("#collapseChildrenButton")!;
const copyAllButton = document.querySelector<HTMLButtonElement>("#copyAllButton")!;
const copySelectedButton = document.querySelector<HTMLButtonElement>("#copySelectedButton")!;
const searchInput = document.querySelector<HTMLInputElement>("#searchInput")!;
const findPreviousButton = document.querySelector<HTMLButtonElement>("#findPreviousButton")!;
const findNextButton = document.querySelector<HTMLButtonElement>("#findNextButton")!;
const findButton = document.querySelector<HTMLButtonElement>("#findButton")!;

openButton.addEventListener("click", event => {
  event.stopPropagation();
  toggleOpenMenu();
});

openMenuList.addEventListener("click", event => {
  event.stopPropagation();
});

openLocalButton.addEventListener("click", () => {
  closeOpenMenu();
  fileInput.click();
});

openMenuList.querySelectorAll<HTMLElement>("[data-sample-url]").forEach(button => {
  button.addEventListener("click", () => {
    const url = button.dataset.sampleUrl;
    const name = button.dataset.sampleName;
    if (url && name) loadRemoteJson(name, url);
  });
});

document.addEventListener("click", closeOpenMenu);

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeOpenMenu();
});

viewport.addEventListener("scroll", scheduleStickyRowsUpdate, { passive: true });

document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
    event.preventDefault();
    searchInput.focus();
    searchInput.select();
    return;
  }

  if (event.key === "F3" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "g")) {
    event.preventDefault();
    findCurrentQuery(event.shiftKey ? -1 : 1, false);
  }
});

updateMemoryStatus();
setInterval(updateMemoryStatus, 1000);

fileInput.addEventListener("change", () => {
  const file = fileInput.files && fileInput.files[0];
  if (file) loadFile(file);
  fileInput.value = "";
});

viewport.addEventListener("click", () => {
  if (root === undefined) fileInput.click();
});

window.addEventListener("dragenter", event => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  dragDepth++;
  showDropArea("Drop JSON file", "Release to load this file.");
});

window.addEventListener("dragover", event => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
});

window.addEventListener("dragleave", event => {
  if (!hasDraggedFiles(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) restoreDropAreaAfterDrag();
});

window.addEventListener("drop", event => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  restoreDropAreaAfterDrag();
  const file = event.dataTransfer && event.dataTransfer.files[0];
  if (file) loadFile(file);
});

rootLevelButton.addEventListener("click", () => {
  expanded = new Set([ROOT_PATH_ID]);
  selectedPathIds.clear();
  lastSelectedPathId = null;
  render();
  viewport.scrollTo({ top: 0, left: 0 });
});

expandSelectedButton.addEventListener("click", () => {
  for (const path of targetPaths()) {
    if (isContainer(getValueAtPath(path))) expanded.add(pathId(path));
  }

  render();
});

collapseSelectedButton.addEventListener("click", () => {
  for (const path of targetPaths()) {
    const id = pathId(path);
    if (id !== ROOT_PATH_ID) expanded.delete(id);
  }

  expanded.add(ROOT_PATH_ID);
  render();
});

expandOneSelectedButton.addEventListener("click", () => {
  for (const path of targetPaths()) {
    const value = getValueAtPath(path);
    if (!isContainer(value)) continue;

    expanded.add(pathId(path));
    for (const [key, child] of getChildren(value).slice(0, MAX_ROWS_PER_LEVEL)) {
      if (isContainer(child)) expanded.add(pathId(path.concat(key)));
    }
  }

  render();
});

collapseChildrenButton.addEventListener("click", () => {
  for (const path of targetPaths()) {
    const id = pathId(path);
    for (const expandedId of Array.from(expanded)) {
      if (expandedId !== id && isPathIdDescendant(expandedId, path)) {
        expanded.delete(expandedId);
      }
    }
  }

  render();
});

copyAllButton.addEventListener("click", () => {
  copyJsonValue(root, "Copied entire JSON");
});

copySelectedButton.addEventListener("click", () => {
  const paths = targetPaths();
  const values = paths.map(path => getValueAtPath(path));
  const value = values.length === 1 ? values[0] : values;
  copyJsonValue(value, selectedPathIds.size === 0 ? "Copied root JSON node" : `Copied ${values.length.toLocaleString()} selected JSON node${values.length === 1 ? "" : "s"}`);
});

findButton.addEventListener("click", () => findCurrentQuery(1, true));
findNextButton.addEventListener("click", () => findCurrentQuery(1, false));
findPreviousButton.addEventListener("click", () => findCurrentQuery(-1, false));

searchInput.addEventListener("keydown", event => {
  if (event.key === "Enter") {
    event.preventDefault();
    findCurrentQuery(event.shiftKey ? -1 : 1, false);
  }
});

tree.addEventListener("click", event => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLElement>("button[data-path]");
  if (button) {
    const id = button.dataset.path;
    if (!id) return;
    if (id === ROOT_PATH_ID && expanded.has(id)) return;

    if (expanded.has(id)) expanded.delete(id);
    else expanded.add(id);

    render();
    return;
  }

  const row = event.target.closest<HTMLElement>(".row[data-path]");
  if (!row?.dataset.path) return;

  const selection = window.getSelection();
  if (selection && selection.type === "Range" && !selection.isCollapsed) return;

  selectPathId(row.dataset.path, event);
  setStatus("Ready");
  render();
});

function toggleOpenMenu() {
  const nextHidden = !openMenuList.hidden;
  openMenuList.hidden = nextHidden;
  openButton.setAttribute("aria-expanded", String(!nextHidden));
}

function closeOpenMenu() {
  openMenuList.hidden = true;
  openButton.setAttribute("aria-expanded", "false");
}

async function loadFile(file: File) {
  const start = performance.now();
  selectedPathIds.clear();
  lastSelectedPathId = null;
  searchMatchPathId = null;
  searchMatchPart = "";
  searchQuery = "";
  searchMatches = [];
  searchMatchIndex = -1;
  setStatus(`Reading ${file.name}…`);
  emptyStatus.textContent = `Reading ${file.name}…`;

  fileSize = file.size;
  document.title = `${file.name} - Large JSON Tree Viewer`;

  try {
    const text = await file.text();
    const readAt = performance.now();
    root = JSON.parse(text);
    const parsedAt = performance.now();

    expanded = new Set([ROOT_PATH_ID]);
    selectedPathIds.clear();
    lastSelectedPathId = null;
    searchMatchPathId = null;
    searchMatchPart = "";
    searchQuery = "";
    searchMatches = [];
    searchMatchIndex = -1;
    render();

    setStatus("Ready");
    setPerformanceStatus(
      `Read ${(readAt - start).toFixed(1)} ms`,
      `Parse ${(parsedAt - readAt).toFixed(1)} ms`
    );
  } catch (error) {
    root = undefined;
    document.title = "Large JSON Tree Viewer";
    tree.replaceChildren();
    tree.hidden = true;
    viewport.classList.add("empty");
    setEnabled(false);
    const message = error instanceof Error ? error.message : String(error);
    setDropAreaIdle("Drop JSON file", message);
    setStatus(message);
  }
}

async function loadRemoteJson(name: string, url: string) {
  const start = performance.now();
  closeOpenMenu();
  selectedPathIds.clear();
  lastSelectedPathId = null;
  searchMatchPathId = null;
  searchMatchPart = "";
  searchQuery = "";
  searchMatches = [];
  searchMatchIndex = -1;
  setStatus(`Fetching ${name}...`);
  emptyStatus.textContent = `Fetching ${name}...`;
  document.title = `${name} - Large JSON Tree Viewer`;

  try {
    const response = await fetch(url);
    const headersAt = performance.now();

    if (!response.ok) {
      throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
    }

    const text = await response.text();
    const bodyAt = performance.now();
    fileSize = new Blob([text]).size;
    root = JSON.parse(text);
    const parsedAt = performance.now();

    expanded = new Set([ROOT_PATH_ID]);
    selectedPathIds.clear();
    lastSelectedPathId = null;
    searchMatchPathId = null;
    searchMatchPart = "";
    searchQuery = "";
    searchMatches = [];
    searchMatchIndex = -1;
    render();

    setStatus("Ready");
    setPerformanceStatus(
      `Headers ${(headersAt - start).toFixed(1)} ms`,
      `Body ${(bodyAt - headersAt).toFixed(1)} ms`,
      `Parse ${(parsedAt - bodyAt).toFixed(1)} ms`
    );
  } catch (error) {
    root = undefined;
    document.title = "Large JSON Tree Viewer";
    tree.replaceChildren();
    tree.hidden = true;
    viewport.classList.add("empty");
    setEnabled(false);
    const message = error instanceof Error ? error.message : String(error);
    setDropAreaIdle("Drop JSON file", message);
    setStatus(message);
  }
}

function render() {
  if (root === undefined) return;

  const started = performance.now();
  const fragment = document.createDocumentFragment();
  let rowCount = 0;
  visiblePathIds = [];

  function visit(value: JsonValue, key: TreeRow["key"], path: Path, depth: number, stickyLevel: number) {
    const id = pathId(path);
    const isExpanded = expanded.has(id);
    const sticky = isContainer(value) && isExpanded;
    visiblePathIds.push(id);
    fragment.appendChild(createRow({
      id,
      key,
      value,
      depth,
      sticky,
      stickyLevel,
      expanded: isExpanded,
      selected: selectedPathIds.has(id),
      matchPart: id === searchMatchPathId ? searchMatchPart : "",
      matchQuery: id === searchMatchPathId ? searchQuery : "",
    }));
    rowCount++;

    if (!isContainer(value) || !isExpanded) return;

    const children = getChildren(value);
    const visibleChildren = children.slice(0, MAX_ROWS_PER_LEVEL);
    const childStickyLevel = sticky ? stickyLevel + 1 : stickyLevel;

    for (const [childKey, childValue] of visibleChildren) {
      visit(childValue, childKey, path.concat(childKey), depth + 1, childStickyLevel);
    }

    if (children.length > MAX_ROWS_PER_LEVEL) {
      fragment.appendChild(createLimitRow(children.length, depth + 1));
      rowCount++;
    }
  }

  visit(root, null, [], 0, 0);

  tree.replaceChildren(fragment);
  tree.hidden = false;
  restoreDropAreaAfterDrag();
  viewport.classList.remove("empty");
  setEnabled(true);
  refreshStickyRowBounds();

  const renderedAt = performance.now();
  const duration = renderedAt - started;
  setPerformanceStatus(`Render ${rowCount.toLocaleString()} rows in ${duration.toFixed(1)} ms`);
  updateStatusMain();
  return { rowCount, duration };
}

function createRow(row: TreeRow) {
  const container = isContainer(row.value);
  const count = childCount(row.value);
  const kind = valueKind(row.value);
  const rootRow = row.id === ROOT_PATH_ID;

  const el = document.createElement("div");
  el.className = [
    "row",
    row.sticky ? "sticky" : "",
    row.selected ? "selected" : "",
  ].filter(Boolean).join(" ");
  el.style.paddingLeft = `${row.depth * 18 + 8}px`;
  el.dataset.depth = String(row.depth);
  if (row.sticky) {
    el.dataset.stickyLevel = String(row.stickyLevel);
    el.style.setProperty("--sticky-level", String(row.stickyLevel));
    el.style.setProperty("--sticky-z", String(Math.max(9, 40 - row.stickyLevel)));
  }
  el.dataset.path = row.id;

  const button = document.createElement("button");
  button.className = "twisty";
  button.type = "button";
  button.dataset.path = row.id;
  // Collapsing the root only hides the entire inspection surface.
  button.disabled = rootRow || !container || count === 0;
  button.title = rootRow ? "Root is always expanded" : container ? (row.expanded ? "Collapse" : "Expand") : "Primitive value";
  button.textContent = container && count > 0 ? (row.expanded ? "▾" : "▸") : "";
  el.appendChild(button);

  if (row.key !== null) {
    const key = document.createElement("span");
    key.className = "key";
    appendHighlightedText(key, String(row.key), row.matchPart === "key" ? row.matchQuery : "");
    el.appendChild(key);

    const colon = document.createElement("span");
    colon.className = "colon";
    colon.textContent = ": ";
    el.appendChild(colon);
  }

  const value = document.createElement("span");
  value.className = `value ${kind}`;
  if (!container || !row.expanded) {
    appendHighlightedText(value, preview(row.value), row.matchPart === "value" ? row.matchQuery : "");
  }
  el.appendChild(value);

  const metaText = containerMetaText(row.value, rootRow);
  if (metaText) {
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = metaText;
    el.appendChild(meta);
  }

  return el;
}

function containerMetaText(value: JsonValue, rootRow: boolean) {
  if (Array.isArray(value)) return `Array(${value.length})`;
  if (rootRow && value !== null && typeof value === "object") return `Object(${Object.keys(value).length})`;
  return "";
}

function refreshStickyRowBounds() {
  const rows = Array.from(tree.querySelectorAll<HTMLElement>(".row"));
  stickyRowBounds = [];

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    if (row.dataset.stickyLevel === undefined) continue;

    const depth = Number(row.dataset.depth);
    const level = Number(row.dataset.stickyLevel);
    let endOffset = tree.scrollHeight;

    for (let nextIndex = rowIndex + 1; nextIndex < rows.length; nextIndex++) {
      const nextDepth = Number(rows[nextIndex].dataset.depth);
      if (Number.isFinite(nextDepth) && nextDepth <= depth) {
        endOffset = rows[nextIndex].offsetTop;
        break;
      }
    }

    stickyRowBounds.push({ row, endOffset, level });
  }

  updateStickyRows();
}

function scheduleStickyRowsUpdate() {
  if (stickyUpdateFrame !== 0) return;

  stickyUpdateFrame = requestAnimationFrame(() => {
    stickyUpdateFrame = 0;
    updateStickyRows();
  });
}

function updateStickyRows() {
  const scrollTop = viewport.scrollTop;

  for (const item of stickyRowBounds) {
    const stackEnd = item.endOffset - ((item.level + 1) * STICKY_ROW_HEIGHT);
    item.row.classList.toggle("sticky", scrollTop < stackEnd);
  }
}

function createLimitRow(totalChildren: number, depth: number) {
  const el = document.createElement("div");
  el.className = "row";
  el.style.paddingLeft = `${depth * 18 + 8}px`;

  const spacer = document.createElement("span");
  spacer.className = "twisty";
  el.appendChild(spacer);

  const text = document.createElement("span");
  text.className = "value string";
  text.textContent = `Showing ${MAX_ROWS_PER_LEVEL.toLocaleString()} of ${totalChildren.toLocaleString()} child rows at this level.`;
  el.appendChild(text);

  return el;
}

function appendHighlightedText(parent: HTMLElement, text: string, query: string) {
  if (!query) {
    parent.textContent = text;
    return;
  }

  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index === -1) {
    parent.textContent = text;
    return;
  }

  parent.appendChild(document.createTextNode(text.slice(0, index)));

  const match = document.createElement("mark");
  match.className = "match-text";
  match.textContent = text.slice(index, index + query.length);
  parent.appendChild(match);

  parent.appendChild(document.createTextNode(text.slice(index + query.length)));
}

function findCurrentQuery(direction = 1, forceRefresh = false) {
  if (root === undefined) return;

  const query = searchInput.value.trim();
  if (!query) return;

  const started = performance.now();
  if (forceRefresh || query !== searchQuery || searchMatches.length === 0) {
    searchMatches = findMatches(root, query);
    searchMatchIndex = direction >= 0 ? -1 : 0;
  }

  const searchedAt = performance.now();
  if (searchMatches.length === 0) {
    searchMatchPathId = null;
    searchMatchPart = "";
    searchQuery = "";
    render();
    setStatus(`No match for "${query}".`);
    setPerformanceStatus(`Search ${(searchedAt - started).toFixed(1)} ms`);
    return;
  }

  searchMatchIndex = wrapIndex(searchMatchIndex + direction, searchMatches.length);
  const match = searchMatches[searchMatchIndex];
  searchMatchPathId = pathId(match.path);
  searchMatchPart = match.part;
  searchQuery = query;
  expanded = new Set(ancestorIds(match.path));
  expanded.add(ROOT_PATH_ID);
  const renderStats = render();
  if (!renderStats) return;
  setStatus(`Found ${searchMatchIndex + 1} of ${searchMatches.length.toLocaleString()} at ${formatPath(match.path)}.`);
  setPerformanceStatus(
    `Search ${(searchedAt - started).toFixed(1)} ms`,
    `Render ${renderStats.rowCount.toLocaleString()} rows ${renderStats.duration.toFixed(1)} ms`
  );

  requestAnimationFrame(() => {
    const selector = `[data-path="${CSS.escape(pathId(match.path))}"]`;
    document.querySelector(selector)?.scrollIntoView({ block: "center" });
  });
}

function findMatches(value: JsonValue, query: string) {
  const needle = query.toLowerCase();
  const stack: { value: JsonValue; path: Path }[] = [{ value, path: [] }];
  const matches: Match[] = [];
  let visited = 0;

  while (stack.length > 0) {
    visited++;
    const item = stack.pop()!;
    const current = item.value;
    const path = item.path;
    const key = path[path.length - 1];

    if (key !== undefined && String(key).toLowerCase().includes(needle)) {
      matches.push({ path, part: "key" });
    }

    if (!isContainer(current)) {
      if (String(current).toLowerCase().includes(needle)) matches.push({ path, part: "value" });
      continue;
    }

    const children = getChildren(current);
    for (let i = children.length - 1; i >= 0; i--) {
      const [childKey, childValue] = children[i];
      stack.push({ value: childValue, path: path.concat(childKey) });
    }
  }

  return matches;
}

function wrapIndex(index: number, length: number) {
  return ((index % length) + length) % length;
}

function ancestorIds(path: Path) {
  const result = [];
  for (let i = 0; i <= path.length; i++) {
    result.push(pathId(path.slice(0, i)));
  }
  return result;
}

function formatPath(path: Path) {
  if (path.length === 0) return "root";
  return path.map(part => typeof part === "number" ? `[${part}]` : `.${part}`).join("").replace(/^\./, "");
}

function pathId(path: Path) {
  return JSON.stringify(path);
}

function selectPathId(id: string, event: MouseEvent) {
  if (!id) return;

  if (event.shiftKey && lastSelectedPathId !== null) {
    const start = visiblePathIds.indexOf(lastSelectedPathId);
    const end = visiblePathIds.indexOf(id);
    if (start !== -1 && end !== -1) {
      selectedPathIds.clear();
      const [from, to] = start < end ? [start, end] : [end, start];
      for (const visibleId of visiblePathIds.slice(from, to + 1)) {
        selectedPathIds.add(visibleId);
      }
      lastSelectedPathId = id;
      return;
    }
  }

  if (event.ctrlKey || event.metaKey) {
    if (selectedPathIds.has(id)) selectedPathIds.delete(id);
    else selectedPathIds.add(id);
  } else {
    selectedPathIds = new Set([id]);
  }

  lastSelectedPathId = id;
}

function targetPaths(): Path[] {
  if (selectedPathIds.size === 0) return [[]];
  return Array.from(selectedPathIds, id => JSON.parse(id));
}

function getValueAtPath(path: Path) {
  let value = root;
  for (const part of path) {
    if (!isContainer(value)) return undefined;
    value = Array.isArray(value) ? value[Number(part)] : value[part];
  }
  return value;
}

function isPathIdDescendant(id: string, ancestorPath: Path) {
  const path = JSON.parse(id);
  if (path.length <= ancestorPath.length) return false;

  for (let i = 0; i < ancestorPath.length; i++) {
    if (path[i] !== ancestorPath[i]) return false;
  }

  return true;
}

async function copyJsonValue(value: unknown, label: string) {
  if (value === undefined) return;

  const started = performance.now();

  try {
    const text = JSON.stringify(value, null, 2);
    const stringifiedAt = performance.now();
    await copyText(text);
    const copiedAt = performance.now();

    setStatus(label);
    setPerformanceStatus(
      `Stringify ${formatBytes(text.length)} ${(stringifiedAt - started).toFixed(1)} ms`,
      `Copy ${(copiedAt - stringifiedAt).toFixed(1)} ms`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setStatus(`Copy failed: ${message}`);
  }
}

async function copyText(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  document.body.appendChild(textarea);
  textarea.select();

  try {
    if (!document.execCommand("copy")) {
      throw new Error("Clipboard API is unavailable.");
    }
  } finally {
    textarea.remove();
  }
}

function isContainer(value: JsonValue | undefined): value is JsonValue[] | { [key: string]: JsonValue } {
  return value !== null && typeof value === "object";
}

function childCount(value: JsonValue) {
  if (Array.isArray(value)) return value.length;
  if (value !== null && typeof value === "object") return Object.keys(value).length;
  return 0;
}

function getChildren(value: JsonValue): [string | number, JsonValue][] {
  if (Array.isArray(value)) return value.map((item, index) => [index, item]);
  if (value !== null && typeof value === "object") return Object.entries(value);
  return [];
}

function preview(value: JsonValue, maxItems = MAX_PREVIEW_ITEMS) {
  if (!isContainer(value)) return primitivePreview(value);

  const children = getChildren(value);
  const shown = children.slice(0, maxItems).map(([key, child]) => {
    const childText = isContainer(child)
      ? Array.isArray(child)
        ? `Array(${child.length})`
        : `{…}`
      : primitivePreview(child);

    return Array.isArray(value) ? childText : `${String(key)}: ${childText}`;
  });

  const suffix = children.length > maxItems ? ", …" : "";
  return Array.isArray(value)
    ? `[${shown.join(", ")}${suffix}]`
    : `{${shown.join(", ")}${suffix}}`;
}

function primitivePreview(value: JsonValue) {
  if (value === null) return "null";

  if (typeof value === "string") {
    const text = value.length > MAX_STRING_PREVIEW
      ? `${value.slice(0, MAX_STRING_PREVIEW - 1)}…`
      : value;
    return JSON.stringify(text);
  }

  return String(value);
}

function valueKind(value: JsonValue) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function formatBytes(bytes: number) {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }

  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function hasDraggedFiles(event: DragEvent) {
  return Array.from(event.dataTransfer?.types || []).includes("Files");
}

function showDropArea(title: string, message: string) {
  emptyState.querySelector("strong")!.textContent = title;
  emptyStatus.textContent = message;
  emptyState.hidden = false;
}

function setDropAreaIdle(title: string, message: string) {
  dropAreaTitle = title;
  dropAreaMessage = message;
  showDropArea(title, message);
}

function restoreDropAreaAfterDrag() {
  if (root !== undefined) {
    emptyState.hidden = true;
    return;
  }

  showDropArea(dropAreaTitle, dropAreaMessage);
}

function setEnabled(enabled: boolean) {
  rootLevelButton.disabled = !enabled;
  expandSelectedButton.disabled = !enabled;
  collapseSelectedButton.disabled = !enabled;
  expandOneSelectedButton.disabled = !enabled;
  collapseChildrenButton.disabled = !enabled;
  copyAllButton.disabled = !enabled;
  copySelectedButton.disabled = !enabled;
  findPreviousButton.disabled = !enabled;
  findNextButton.disabled = !enabled;
  findButton.disabled = !enabled;
}

function setStatus(message: string) {
  mainStatusText = message;
  updateStatusMain();
}

function updateStatusMain() {
  statusMainEl.textContent = mainStatusText;
  updateSelectionStatus();
}

function updateSelectionStatus() {
  const selectionText = selectionStatusText();
  selectionStatusEl.hidden = !selectionText;
  selectionStatusEl.textContent = selectionText;
}

function selectionStatusText() {
  if (root === undefined || selectedPathIds.size === 0) return "";
  if (selectedPathIds.size > 1) return `Selected: ${selectedPathIds.size.toLocaleString()} rows`;

  const [id] = selectedPathIds;
  return `Selected: ${formatPath(JSON.parse(id))}`;
}

function setPerformanceStatus(...messages: string[]) {
  performanceStatusEl.replaceChildren();

  for (const message of messages) {
    const item = document.createElement("span");
    item.className = "perf-item";
    item.textContent = message;
    performanceStatusEl.appendChild(item);
  }
}

function updateMemoryStatus() {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  if (!memory) {
    memoryStatusEl.textContent = "Memory unavailable";
    return;
  }

  memoryStatusEl.textContent =
    `${formatBytes(memory.usedJSHeapSize)}`;
}
