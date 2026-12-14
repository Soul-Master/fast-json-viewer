import { compile, MAX_INPUT, scan, tokenize } from "./expression.mjs";
import { type Container, originalCount, filters, childCount, children, findMatches, isContainer, MAX_DEPTH, MAX_MATCHES, PAGE_SIZE, pagesForPath } from "./document.mjs";
import type { JsonValue, Match, Path } from "./document.mjs";
import { example } from "./example.mjs";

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

const MAX_ROWS = 5000;
const MAX_PREVIEW_ITEMS = 5;
const MAX_STRING_PREVIEW = 120;
const STICKY_ROW_HEIGHT = 26;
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
let dragDepth = 0;
let mainStatusText = "Ready.";
let stickyRowBounds: { row: HTMLElement; endOffset: number; level: number }[] = [];
let stickyUpdateFrame = 0;

const viewport = document.querySelector<HTMLElement>("#viewport")!;
const tree = document.querySelector<HTMLElement>("#tree")!;
const statusMainEl = document.querySelector<HTMLElement>("#statusMain")!;
const selectionStatusEl = document.querySelector<HTMLElement>("#selectionStatus")!;
const memoryStatusEl = document.querySelector<HTMLElement>("#memoryStatus")!;
const performanceStatusEl = document.querySelector<HTMLElement>("#performanceStatus")!;
const fileInput = document.querySelector<HTMLInputElement>("#fileInput")!;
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
const welcome = document.querySelector<HTMLElement>("#welcome")!;
const dragOverlay = document.querySelector<HTMLElement>("#dragOverlay")!;
const pasteDialog = document.querySelector<HTMLDialogElement>("#pasteDialog")!;
const pasteText = document.querySelector<HTMLTextAreaElement>("#pasteText")!;
const pasteError = document.querySelector<HTMLElement>("#pasteError")!;
const help = document.querySelector<HTMLDialogElement>("#help")!;
const notice = document.querySelector<HTMLElement>("#notice")!;
const results = document.querySelector<HTMLElement>("#results")!;
const theme = document.querySelector<HTMLButtonElement>("#theme")!;
let pages = new Map<string, number>();
let loading: AbortController | undefined;
let searching: AbortController | undefined;
let searchLimit = "";
let loadTimings: string[] = [];

const filterPath = document.querySelector<HTMLElement>("#filterPath")!;
const syntax = document.querySelector<HTMLElement>("#syntax")!;
const clearFilter = document.querySelector<HTMLButtonElement>("#clearFilter")!;
const closeFilter = document.querySelector<HTMLButtonElement>("#closeFilter")!;
let editing: { id: string; items: Container } | undefined;
let savedQuery = "";

const queryWarning = document.querySelector<HTMLElement>("#queryWarning")!;
let validationTimer: number | undefined;

// Only a complete JSON string forces Find. A quoted operand can start a predicate.
function quotedText(query: string): string | undefined {
  if (!query.startsWith('"') || !query.endsWith('"')) return;
  try {
    const value: unknown = JSON.parse(query);
    if (typeof value === "string") return value;
  } catch {
    // Let the expression parser diagnose an incomplete or invalid string.
  }
}

function clearWarning() {
  window.clearTimeout(validationTimer);
  queryWarning.hidden = true;
  queryWarning.textContent = "";
  searchInput.removeAttribute("aria-invalid");
  searchInput.removeAttribute("aria-describedby");
}

function warnQuery(message: string) {
  queryWarning.textContent = message;
  queryWarning.hidden = false;
  searchInput.setAttribute("aria-invalid", "true");
  searchInput.setAttribute("aria-describedby", "queryWarning");
}

function validateDraft() {
  const query = searchInput.value.trim();
  if (!query || quotedText(query) !== undefined) return;
  // Ordinary words and punctuation are still text searches.
  if (!editing && !/^(?:[a-zA-Z_$][\w$]*(?:\.[\w$]+)*\s*(?:[<>]=?|[!=]==?|&&|\|\|)|\$(?:item|key|index)\b)/.test(query)) return;
  try {
    compile(searchInput.value);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Check the expression";
    warnQuery('Invalid expression. ' + detail + '. Use "keyword" for text search.');
  }
}

function highlight() {
  syntax.replaceChildren();
  if (!editing) return;
  const source = searchInput.value;
  if (source.length > MAX_INPUT) syntax.textContent = source;
  else for (const { text, color } of tokenize(source)) {
    const span = document.createElement("span");
    span.style.color = 'var(--' + color + ')';
    span.textContent = text;
    syntax.append(span);
  }
  syntax.scrollLeft = searchInput.scrollLeft;
}

function editFilter(id?: string) {
  resetSearch();
  if (!editing) savedQuery = searchInput.value;
  const path: Path = id ? JSON.parse(id) : [];
  const items = getValueAtPath(path);
  editing = id && isContainer(items) ? { id, items } : undefined;
  const active = !!editing;
  searchInput.closest(".search")!.classList.toggle("filtering", active);
  findNextButton.hidden = findPreviousButton.hidden = active;
  clearFilter.hidden = closeFilter.hidden = syntax.hidden = filterPath.hidden = !active;
  filterPath.textContent = filterPath.title = formatPath(path);
  searchInput.type = active ? "text" : "search";
  searchInput.spellcheck = false;
  searchInput.autocapitalize = "off";
  searchInput.autocomplete = "off";
  const objectMode = editing && !Array.isArray(editing.items);
  searchInput.placeholder = active ? (objectMode ? 'e.g. $key === "name"' : "e.g. price > 10") : "Find key or value";
  searchInput.setAttribute("aria-label", active ? "Filter " + filterPath.title : "Find key or value");
  searchInput.value = editing ? filters.get(editing.items)?.source ?? "" : savedQuery;
  findButton.textContent = active ? "Apply" : "Find";
  highlight();
  searchInput.focus();
  searchInput.select();
  setStatus(active ? "Filter " + filterPath.title + " · $item = value · $index = original index" + (objectMode ? " · $key = property name" : "") : "Ready");
}

searchInput.addEventListener("scroll", () => { syntax.scrollLeft = searchInput.scrollLeft; });
closeFilter.onclick = () => editFilter();
clearFilter.onclick = () => {
  if (!editing) return;
  filters.delete(editing.items);
  pages.delete(editing.id);
  notice.hidden = true;
  editFilter();
  render();
};

async function applyFilter(target: NonNullable<typeof editing>, source: string) {
  const { id, items } = target;
  const total = originalCount(items);
  const controller = new AbortController();
  searching = controller;
  findButton.textContent = "Stop";
  const started = performance.now();
  notice.hidden = true;
  try {
    const indices = await scan(items, source, controller.signal, count => {
      setStatus("Filtering " + count.toLocaleString() + " / " + total.toLocaleString());
    });
    if (controller.signal.aborted) return;
    filters.set(items, { source, indices });
    pages.delete(id);
    expanded.add(id);
    render();
    setStatus(indices.length.toLocaleString() + " of " + total.toLocaleString() + " · " +
      (performance.now() - started).toFixed(1) + " ms");
  } catch (error) {
    if (!controller.signal.aborted) {
      warnQuery("Filter failed. " + (error instanceof Error ? error.message : "Invalid expression") +
        '. Use "keyword" for text search.');
      setStatus("Filter unchanged");
    }
  } finally {
    if (searching === controller) {
      searching = undefined;
      findButton.textContent = "Apply";
    }
  }
}

function setTheme(dark: boolean) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  theme.setAttribute("aria-pressed", String(dark));
}

const scheme = matchMedia("(prefers-color-scheme: dark)");
setTheme(scheme.matches);
try {
  const preference = localStorage.getItem("fast-json-viewer.theme");
  if (preference) setTheme(preference === "dark");
} catch { /* Storage may be blocked. */ }

theme.addEventListener("click", () => {
  setTheme(document.documentElement.dataset.theme !== "dark");
  try {
    localStorage.setItem("fast-json-viewer.theme", document.documentElement.dataset.theme!);
  } catch { /* Keep the session theme. */ }
});

document.querySelector("#shortcuts")!.addEventListener("click", () => help.showModal());
document.querySelector("#closeHelp")!.addEventListener("click", () => help.close());
document.querySelector("#dismiss")!.addEventListener("click", () => notice.hidden = true);
document.querySelectorAll("[data-open]").forEach(button => button.addEventListener("click", () => fileInput.click()));
document.querySelector("#drop")!.addEventListener("click", event => {
  if (event.target instanceof Element && !event.target.closest("button")) fileInput.click();
});
function openPasteDialog() {
  loading?.abort();
  setStatus("Ready");
  pasteDialog.showModal();
}
document.querySelectorAll("[data-paste]").forEach(button => button.addEventListener("click", openPasteDialog));
document.querySelector("#cancelPaste")!.addEventListener("click", () => pasteDialog.close());
pasteDialog.addEventListener("close", () => {
  pasteText.value = "";
  pasteError.textContent = "";
  pasteError.hidden = true;
});

document.addEventListener("paste", event => {
  if (root !== undefined || pasteDialog.open || help.open) return;
  const text = event.clipboardData?.getData("text/plain");
  if (!text) return;
  event.preventDefault();
  pasteText.value = text;
  openPasteDialog();
});

document.querySelector("#pasteForm")!.addEventListener("submit", event => {
  event.preventDefault();
  loadDocument("Pasted JSON", pasteText.value, "paste");
});
document.querySelector("#example")!.addEventListener("click", () => {
  loadDocument("API response", JSON.stringify(example), "example");
});
document.querySelectorAll<HTMLElement>("[data-sample-url]").forEach(button => {
  button.addEventListener("click", () => loadDocument(button.dataset.sampleName!, button.dataset.sampleUrl!, "download"));
});

viewport.addEventListener("scroll", scheduleStickyRowsUpdate, { passive: true });
document.addEventListener("keydown", event => {
  if (pasteDialog.open || help.open) return;
  const mod = event.ctrlKey || event.metaKey;
  if (mod && event.key.toLowerCase() === "o") {
    event.preventDefault();
    fileInput.click();
  }
  if (event.key === "?" && event.target !== searchInput) help.showModal();
  if (event.key === "Escape" && searching) {
    event.preventDefault();
    stopSearch();
    return;
  }
  if (event.key === "Escape" && editing) {
    event.preventDefault();
    editFilter();
    return;
  }
  if (root === undefined) return;
  if (mod && event.key.toLowerCase() === "f") {
    event.preventDefault();
    if (editing) editFilter();
    searchInput.select();
    searchInput.focus();
  }
  if (event.key === "F3" || (mod && event.key.toLowerCase() === "g")) {
    event.preventDefault();
    if (editing) editFilter();
    findCurrentQuery(event.shiftKey ? -1 : 1);
  }
});

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (file) loadDocument(file.name, file, "file");
  fileInput.value = "";
});

window.addEventListener("dragenter", event => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  dragDepth++;
  dragOverlay.hidden = false;
});

window.addEventListener("dragover", event => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
});

window.addEventListener("dragleave", event => {
  if (!hasDraggedFiles(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dragOverlay.hidden = true;
});

window.addEventListener("drop", event => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  dragOverlay.hidden = true;
  const file = event.dataTransfer && event.dataTransfer.files[0];
  if (file) loadDocument(file.name, file, "file");
});

rootLevelButton.addEventListener("click", () => {
  pages.clear();
  expanded = new Set([ROOT_PATH_ID]);
  selectedPathIds.clear();
  lastSelectedPathId = null;
  render();
  viewport.scrollTo({ top: 0, left: 0 });
});

expandSelectedButton.addEventListener("click", () => {
  for (const path of targetPaths()) {
    if (path.length < MAX_DEPTH && isContainer(getValueAtPath(path))) expanded.add(pathId(path));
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
  let remaining = MAX_ROWS;
  for (const path of targetPaths()) {
    const value = getValueAtPath(path);
    if (!isContainer(value) || path.length >= MAX_DEPTH) continue;
    const id = pathId(path);
    expanded.add(id);
    for (const [key, child] of children(value, pages.get(id))) {
      if (isContainer(child) && path.length + 1 < MAX_DEPTH) expanded.add(pathId(path.concat(key)));
      if (--remaining === 0) break;
    }
    if (remaining === 0) break;
  }
  render();
  if (!remaining) showNotice("Expansion limit reached. Select fewer branches to expand more.");
});

collapseChildrenButton.addEventListener("click", () => {
  const targets = selectedPathIds.size ? selectedPathIds : new Set([ROOT_PATH_ID]);
  for (const id of expanded) {
    const path: Path = JSON.parse(id);
    while (path.length) {
      path.pop();
      if (targets.has(pathId(path))) {
        expanded.delete(id);
        break;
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

findButton.addEventListener("click", () => searching ? stopSearch() : findCurrentQuery());
findNextButton.addEventListener("click", () => findCurrentQuery());
findPreviousButton.addEventListener("click", () => findCurrentQuery(-1));

searchInput.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    findCurrentQuery(event.shiftKey ? -1 : 1);
  }
});
searchInput.addEventListener("input", () => {
  resetSearch();
  highlight();
  validationTimer = window.setTimeout(validateDraft, 350);
  if (editing) findButton.textContent = quotedText(searchInput.value.trim()) === undefined ? "Apply" : "Find";
  setStatus("Ready");
  const mark = tree.querySelector("mark");
  if (mark) mark.replaceWith(mark.textContent ?? "");
});

tree.addEventListener("click", event => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>("button[data-path]");
  if (button) {
    const id = button.dataset.path!;
    if (button.dataset.filter !== undefined) {
      editFilter(id);
      return;
    }
    if (button.dataset.start !== undefined) {
      pages.set(id, Number(button.dataset.start));
      selectedPathIds.clear();
      lastSelectedPathId = null;
    } else if (expanded.has(id)) expanded.delete(id);
    else expanded.add(id);

    render();
    const parent = tree.querySelector<HTMLElement>(`.row[data-path="${CSS.escape(id)}"]`);
    if (button.dataset.start !== undefined) {
      parent?.nextElementSibling?.scrollIntoView({ block: "start" });
      viewport.focus({ preventScroll: true });
    } else {
      parent?.querySelector("button")?.focus({ preventScroll: true });
    }
    return;
  }

  const row = event.target.closest<HTMLElement>(".row[data-path]");
  if (!row?.dataset.path) return;
  if (window.getSelection()?.type === "Range") return;
  viewport.focus({ preventScroll: true });
  selectRow(row.dataset.path, event);
});

viewport.addEventListener("keydown", event => {
  if (event.target !== viewport || event.altKey || event.metaKey || event.ctrlKey) return;
  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  const current = lastSelectedPathId ? visiblePathIds.indexOf(lastSelectedPathId) : -1;
  let index = Math.max(0, current);
  const id = visiblePathIds[index];
  if (event.key === "ArrowDown") index = Math.min(current + 1, visiblePathIds.length - 1);
  if (event.key === "ArrowUp") index = Math.max(current - 1, 0);
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    const path: Path = JSON.parse(id);
    const value = getValueAtPath(path);
    if (event.key === "ArrowRight" && isContainer(value) && childCount(value) && path.length < MAX_DEPTH) {
      if (!expanded.has(id)) {
        expanded.add(id);
        render();
      } else if (index + 1 < visiblePathIds.length) index++;
    } else if (event.key === "ArrowLeft" && path.length) {
      if (expanded.delete(id)) render();
      else index = visiblePathIds.indexOf(pathId(path.slice(0, -1)));
    }
  }
  const target = visiblePathIds[index];
  selectRow(target, event);
  tree.querySelector(`.row[data-path="${CSS.escape(target)}"]`)?.scrollIntoView({ block: "nearest" });
});

function selectRow(id: string, event: MouseEvent | KeyboardEvent) {
  selectPathId(id, event);
  for (const item of tree.querySelectorAll<HTMLElement>(".row[data-path]")) {
    item.classList.toggle("selected", selectedPathIds.has(item.dataset.path!));
  }
  setStatus("Ready");
}

function showNotice(message: string, error = false) {
  document.querySelector("#noticeText")!.textContent = message;
  notice.classList.toggle("error", error);
  notice.hidden = false;
}

function resetDocument() {
  if (editing) editFilter();
  savedQuery = "";
  resetSearch();
  searchInput.value = "";
  expanded = new Set([ROOT_PATH_ID]);
  pages.clear();
  selectedPathIds.clear();
  lastSelectedPathId = null;
  stickyRowBounds = [];
  visiblePathIds = [];
  notice.hidden = true;
  document.querySelector("#noticeText")!.textContent = "";
  viewport.scrollTo(0, 0);
}

function showViewer(show: boolean) {
  welcome.hidden = show;
  document.querySelector<HTMLElement>("#privacy")!.hidden = show;
  viewport.hidden = !show;
  document.querySelector<HTMLElement>("#toolbar")!.hidden = !show;
  document.querySelector<HTMLElement>("#fileBar")!.hidden = !show;
  updateMemoryStatus();
}

document.querySelector("#closeFile")!.addEventListener("click", () => {
  loading?.abort();
  root = undefined;
  resetDocument();
  tree.replaceChildren();
  document.title = "Fast JSON Viewer";
  const label = document.querySelector<HTMLElement>("#fileName")!;
  label.textContent = label.title = "";
  document.querySelector("#fileSize")!.textContent = "";
  showViewer(false);
  setPerformanceStatus();
  setStatus("Ready");
  welcome.querySelector<HTMLElement>("[data-open]")!.focus();
});

async function loadDocument(name: string, source: File | string, kind: "file" | "download" | "example" | "paste") {
  loading?.abort();
  const controller = new AbortController();
  loading = controller;
  const start = performance.now();
  const timings: string[] = [];
  notice.hidden = true;
  if (searching) stopSearch();
  setStatus(kind === "download" ? `Downloading ${name}…` : `Reading ${name}…`);
  try {
    let text: string;
    if (source instanceof File) {
      text = await source.text();
      timings.push(`Read ${(performance.now() - start).toFixed(1)} ms`);
    } else if (kind === "download") {
      const response = await fetch(source, { signal: controller.signal, credentials: "omit" });
      const headersAt = performance.now();
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      text = await response.text();
      timings.push(`Headers ${(headersAt - start).toFixed(1)} ms`, `Body ${(performance.now() - headersAt).toFixed(1)} ms`);
    } else text = source;
    if (controller.signal.aborted) return;

    const parseStart = performance.now();
    const parsed: JsonValue = JSON.parse(text);
    timings.push(`Parse ${(performance.now() - parseStart).toFixed(1)} ms`);
    // Commit only after a successful parse. A bad replacement keeps the current tree.
    resetDocument();
    root = parsed;
    loadTimings = timings;
    if (kind === "example") expanded.add(pathId(["data"]));
    if (pasteDialog.open) pasteDialog.close();
    document.title = `${name} – Fast JSON Viewer`;
    const label = document.querySelector<HTMLElement>("#fileName")!;
    label.textContent = label.title = name;
    document.querySelector("#fileSize")!.textContent = formatBytes(source instanceof File ? source.size : new Blob([text]).size);
    showViewer(true);
    render();
    setStatus("Ready");
    viewport.focus({ preventScroll: true });
  } catch (error) {
    if (controller.signal.aborted) return;
    const detail = error instanceof Error ? error.message : String(error);
    const message = error instanceof SyntaxError ? `Invalid JSON in ${name}. ${detail}` : `Could not open ${name}. ${detail}`;
    if (kind === "paste") {
      pasteError.textContent = message;
      pasteError.hidden = false;
    } else showNotice(message, true);
    setStatus("Ready");
  }
}

function render() {
  if (root === undefined) return;
  const started = performance.now();
  const fragment = document.createDocumentFragment();
  visiblePathIds = [];
  let capped = false;

  function visit(value: JsonValue, key: TreeRow["key"], path: Path) {
    const depth = path.length;
    const id = pathId(path);
    const isExpanded = expanded.has(id);
    const sticky = isContainer(value) && isExpanded && depth < 6;
    visiblePathIds.push(id);
    fragment.appendChild(createRow({
      id, key, value, depth, sticky, stickyLevel: depth, expanded: isExpanded,
      selected: selectedPathIds.has(id),
      matchPart: id === searchMatchPathId ? searchMatchPart : "",
      matchQuery: id === searchMatchPathId ? searchQuery : "",
    }));
    if (!isContainer(value) || !isExpanded || depth >= MAX_DEPTH) return;

    const start = pages.get(id) ?? 0;
    const total = childCount(value);
    if (total > PAGE_SIZE) fragment.appendChild(createPager(id, total, start, depth + 1));
    for (const [childKey, childValue] of children(value, start)) {
      if (visiblePathIds.length >= MAX_ROWS) {
        capped = true;
        break;
      }
      visit(childValue, childKey, path.concat(childKey));
    }
  }

  visit(root, null, []);
  // Collapsing a parent must not leave hidden rows in the copy selection.
  if (selectedPathIds.size) {
    selectedPathIds = new Set(visiblePathIds.filter(id => selectedPathIds.has(id)));
    if (lastSelectedPathId && !selectedPathIds.has(lastSelectedPathId)) lastSelectedPathId = null;
  }
  tree.replaceChildren(fragment);
  refreshStickyRowBounds();
  if (capped) showNotice(`Showing the first ${MAX_ROWS.toLocaleString()} rows. Collapse a branch or search to see more.`);
  else if (!notice.classList.contains("error")) notice.hidden = true;
  const duration = performance.now() - started;
  setPerformanceStatus(...loadTimings, `Render ${visiblePathIds.length.toLocaleString()} rows · ${duration.toFixed(1)} ms`);
  updateStatusMain();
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
  el.style.setProperty("--indent", `${row.depth * 18}px`);
  el.style.paddingLeft = "calc(var(--indent) + 8px)";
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
  button.disabled = row.depth >= MAX_DEPTH || rootRow || !container || count === 0;
  button.title = rootRow ? "Root is always expanded" : container ? (row.expanded ? "Collapse" : "Expand") : "Primitive value";
  if (container && count) button.dataset.opened = String(row.expanded);
  if (!button.disabled) {
    button.setAttribute("aria-expanded", String(row.expanded));
    button.setAttribute("aria-label", button.title + " " + row.key);
  }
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
    const query = row.matchPart === "value" ? row.matchQuery : "";
    appendHighlightedText(value, preview(row.value, query), query);
  }
  el.appendChild(value);

  const metaText = row.depth >= MAX_DEPTH && count ? "Depth limit reached" : containerMetaText(row.value, rootRow || row.expanded);
  if (metaText) {
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = metaText;
    el.appendChild(meta);
  }

  if (isContainer(row.value) && row.depth < MAX_DEPTH && originalCount(row.value)) {
    const applied = filters.get(row.value);
    const filter = document.createElement("button");
    filter.className = "nodeFilter" + (applied ? " active" : "");
    filter.dataset.path = row.id;
    filter.dataset.filter = kind;
    filter.title = applied?.source ?? "Filter " + kind + " in search box";
    filter.textContent = applied ? "Filter · " + count.toLocaleString() + (count === 1 ? " match" : " matches") : "Filter";
    el.append(filter);
    if (applied) {
      const items = row.value;
      const copy = document.createElement("button");
      copy.className = "copyFiltered";
      copy.textContent = "Copy filtered";
      copy.onclick = event => {
        event.stopPropagation();
        const matches = Array.isArray(items)
          ? Array.from(applied.indices, index => items[index])
          : Object.fromEntries(children(items, 0, Infinity));
        copyJsonValue(matches, "Copied matching items");
      };
      el.append(copy);
    }
  }
  return el;
}

function containerMetaText(value: JsonValue, rootRow: boolean) {
  if (Array.isArray(value)) return `Array(${value.length})`;
  if (rootRow && value !== null && typeof value === "object") return `Object(${originalCount(value)})`;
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

function createPager(id: string, total: number, start: number, depth: number) {
  const el = document.createElement("div");
  el.className = "row pager";
  el.dataset.depth = String(depth);
  el.style.paddingLeft = `${depth * 18 + 12}px`;
  function pageButton(text: string, offset: number) {
    const button = document.createElement("button");
    button.textContent = text;
    button.dataset.start = String(offset);
    button.dataset.path = id;
    button.disabled = offset < 0 || offset >= total;
    return button;
  }
  el.append(
    pageButton("Previous", start - PAGE_SIZE),
    `${(start + 1).toLocaleString()}–${Math.min(total, start + PAGE_SIZE).toLocaleString()} of ${total.toLocaleString()}`,
    pageButton("Next", start + PAGE_SIZE),
  );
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

function stopSearch() {
  searching?.abort();
  searching = undefined;
  findButton.textContent = editing ? "Apply" : "Find";
  setStatus(editing ? "Filter stopped" : "Search stopped");
}

function resetSearch() {
  clearWarning();
  if (searching) stopSearch();
  searchMatchPathId = null;
  searchMatchPart = "";
  searchMatches = [];
  searchMatchIndex = -1;
  searchQuery = "";
  searchLimit = "";
  results.textContent = "";
}

async function findCurrentQuery(direction = 1) {
  if (root === undefined || searching) return;
  clearWarning();
  const raw = searchInput.value.trim();
  const literal = quotedText(raw);
  if (editing && literal === undefined) return applyFilter(editing, searchInput.value);
  if (editing) {
    savedQuery = raw;
    editFilter();
  }
  if (literal === undefined) {
    validateDraft();
    if (!queryWarning.hidden) return;
  }
  const query = literal ?? raw;
  if (!query) {
    searchInput.focus();
    return;
  }
  const started = performance.now();
  if (query !== searchQuery) {
    const controller = new AbortController();
    searching = controller;
    findButton.textContent = "Stop";
    try {
      const { matches, depthLimited } = await findMatches(root, query, controller.signal, count => {
        setStatus(`Searching… ${count.toLocaleString()} steps`);
      });
      if (controller.signal.aborted) return;
      searchMatches = matches;
      searchQuery = query;
      searchLimit = matches.length === MAX_MATCHES ? "First 1,000 matches" : depthLimited ? `Depth limited to ${MAX_DEPTH}` : "";
      searchMatchIndex = direction >= 0 ? -1 : 0;
    } catch (error) {
      if (controller.signal.aborted) return;
      throw error;
    } finally {
      if (searching === controller) {
        searching = undefined;
        findButton.textContent = "Find";
      }
    }
  }
  const searchMs = (performance.now() - started).toFixed(1);
  if (!searchMatches.length) {
    results.textContent = "0 found";
    setStatus(searchLimit ? `No matches · ${searchLimit}` : "No matches");
    setPerformanceStatus(`Search ${searchMs} ms`);
    return;
  }

  searchMatchIndex = wrapIndex(searchMatchIndex + direction, searchMatches.length);
  const match = searchMatches[searchMatchIndex];
  searchMatchPathId = pathId(match.path);
  searchMatchPart = match.part;
  pages = pagesForPath(root, match.path);
  expanded = new Set([ROOT_PATH_ID, ...pages.keys()]);
  selectedPathIds.clear();
  lastSelectedPathId = null;
  render();
  results.textContent = `${searchMatchIndex + 1}/${searchMatches.length}${searchLimit ? "+" : ""}`;
  setStatus([searchLimit, formatPath(match.path)].filter(Boolean).join(" · "));
  performanceStatusEl.prepend(`Search ${searchMs} ms`);
  const target = tree.querySelector<HTMLElement>(`.row[data-path="${CSS.escape(searchMatchPathId)}"]`)!;
  (target.querySelector("mark") ?? target).scrollIntoView({ block: "center", inline: "nearest" });
}

function wrapIndex(index: number, length: number) {
  return ((index % length) + length) % length;
}

function formatPath(path: Path) {
  if (path.length === 0) return "root";
  return path.map(part => {
    if (typeof part === "number") return `[${part}]`;
    return /^[a-zA-Z_$][\w$]*$/.test(part) ? `.${part}` : `[${JSON.stringify(part)}]`;
  }).join("").replace(/^\./, "");
}

function pathId(path: Path) {
  return JSON.stringify(path);
}

function selectPathId(id: string, event: MouseEvent | KeyboardEvent) {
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
      `Stringify ${text.length.toLocaleString()} chars · ${(stringifiedAt - started).toFixed(1)} ms`,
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

function preview(value: JsonValue, query: string) {
  if (!isContainer(value)) return primitivePreview(value, query);
  const shown = [];
  for (const [key, child] of children(value, 0, MAX_PREVIEW_ITEMS)) {
    const text = isContainer(child)
      ? Array.isArray(child) ? `Array(${child.length})` : "{…}"
      : primitivePreview(child);
    shown.push(Array.isArray(value) ? text : `${key}: ${text}`);
  }
  const suffix = childCount(value) > MAX_PREVIEW_ITEMS ? ", …" : "";
  return Array.isArray(value)
    ? `[${shown.join(", ")}${suffix}]`
    : `{${shown.join(", ")}${suffix}}`;
}

function primitivePreview(value: JsonValue, query = "") {
  if (typeof value !== "string") return String(value);
  if (value.length <= MAX_STRING_PREVIEW) return JSON.stringify(value);
  const index = query ? value.toLowerCase().indexOf(query.toLowerCase()) : 0;
  const start = Math.max(0, index - 30);
  const end = start + Math.max(MAX_STRING_PREVIEW, query.length + 30);
  return JSON.stringify((start ? "…" : "") + value.slice(start, end) + (end < value.length ? "…" : ""));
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

function setStatus(message: string) {
  mainStatusText = message;
  updateStatusMain();
}

function updateStatusMain() {
  statusMainEl.textContent = statusMainEl.title = mainStatusText;
  updateSelectionStatus();
}

function updateSelectionStatus() {
  const selectionText = selectionStatusText();
  selectionStatusEl.hidden = !selectionText;
  selectionStatusEl.textContent = selectionStatusEl.title = selectionText;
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
  memoryStatusEl.hidden = !memory || root === undefined;
  if (memory && root !== undefined) memoryStatusEl.textContent = `Heap ${formatBytes(memory.usedJSHeapSize)}`;
}
setInterval(updateMemoryStatus, 2000);
