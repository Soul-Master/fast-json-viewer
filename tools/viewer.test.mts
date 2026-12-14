/// <reference lib="dom" />
import { strict as assert } from "node:assert";
import { after, before, test, type TestContext } from "node:test";
import { chromium, type Browser, type Route } from "playwright-core";

let browser: Browser;
before(async () => {
  const executablePath = process.env.CHROME_PATH;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
});
after(async () => browser?.close());

async function openViewer(t: TestContext) {
  const page = await browser.newPage({ colorScheme: "light" });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.unrouteAll({ behavior: "wait" });
    await page.close();
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
  });

  // Use the built files under a nested Pages path, with no network access.
  const base = "https://viewer.test/project/preview/release/viewer/";
  await page.route("**/*", route => {
    const url = route.request().url();
    const path = url.slice(base.length);
    if (url.startsWith(base) && (!path || /^src\/[\w-]+\.mjs$/.test(path))) {
      return route.fulfill({ path: "_site/" + (path || "index.html"), contentType: path ? "text/javascript" : "text/html" });
    }
    requests.push(url);
    return route.abort();
  });
  await page.goto(base);
  return page;
}

test("open, expand, select and close the built-in example", async t => {
  const page = await openViewer(t);
  await page.click("#example");
  await page.getByRole("button", { name: "Expand projects", exact: true }).click();
  assert.match(await page.innerText("#tree"), /Mobile app/);
  await page.getByText("requestId", { exact: true }).click();
  assert.match(await page.innerText("#selectionStatus"), /requestId/);
  await page.click("#closeFile");
  assert.equal(await page.locator(".row").count(), 0);
  assert.equal(await page.title(), "Fast JSON Viewer");
});

test("invalid paste can be corrected and a bad replacement preserves the document", async t => {
  const page = await openViewer(t);
  await page.click("#welcome [data-paste]");
  await page.fill("#pasteText", "{");
  await page.click("#pasteForm .primary");
  assert.match(await page.innerText("#pasteError"), /Invalid JSON/);
  await page.fill("#pasteText", '{"<b>key</b>":"<img>"}');
  await page.click("#pasteForm .primary");
  await page.setInputFiles("#fileInput", { name: "bad.json", mimeType: "application/json", buffer: Buffer.from("[") });
  await page.waitForSelector("#notice.error");
  assert.equal(await page.title(), "Pasted JSON – Fast JSON Viewer");
  assert.equal(await page.locator("#tree img, #tree b").count(), 0);
  assert.match(await page.innerText("#tree"), /<img>/);
});

test("page through large arrays and reveal search matches beyond the first page", async t => {
  const page = await openViewer(t);
  const rows = Array.from({ length: 25001 }, (_, id) => ({ id, label: "x".repeat(440) }));
  rows[25000].label += "needle";
  const buffer = Buffer.from(JSON.stringify(rows));
  assert.ok(buffer.length > 10 * 1024 * 1024);
  await page.setInputFiles("#fileInput", { name: "large.json", mimeType: "application/json", buffer });
  await page.waitForSelector(".pager");
  assert.equal(await page.locator(".row[data-path]").count(), 101);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  assert.equal(await page.locator(".key").first().innerText(), "100");
  await page.fill("#searchInput", "NEEDLE");
  await page.press("#searchInput", "Enter");
  assert.equal(await page.innerText("mark"), "needle");
  assert.match(await page.innerText("#statusMain"), /\[25000\]\.label/);
  await page.fill("#searchInput", "label");
  await page.click("#findButton");
  await page.waitForSelector("mark");
  assert.match(await page.innerText("#results"), /1\/1000\+/);
  await page.press("#searchInput", "Shift+Enter");
  assert.match(await page.innerText("#results"), /1000\/1000/);
});

test("mobile toolbar fits, dark mode persists and a primitive root is searchable", async t => {
  const page = await openViewer(t);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.click("#theme");
  await page.reload();
  assert.equal(await page.getAttribute("html", "data-theme"), "dark");
  assert.ok(await page.locator("#welcome").evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.setInputFiles("#fileInput", { name: "null.json", mimeType: "application/json", buffer: Buffer.from("null") });
  await page.waitForSelector("#viewport");
  await page.keyboard.press("Control+f");
  await page.keyboard.type("null");
  await page.keyboard.press("Enter");
  assert.equal(await page.innerText("mark"), "null");
  assert.ok(await page.locator("body").evaluate(el => el.scrollWidth <= el.clientWidth));
});

test("latest file wins over an in-flight sample request", { timeout: 15000 }, async t => {
  const page = await openViewer(t);
  const sample = "https://cdn.jsdelivr.net/**";
  const pending = Promise.withResolvers<Route>();
  await page.route(sample, route => pending.resolve(route));
  await page.getByText("World cities").click();
  const route = await pending.promise;
  const cancelled = page.waitForEvent("requestfailed", request => request === route.request());
  await page.click("#example");
  await cancelled;
  await route.fulfill({ json: { stale: true } });
  await page.waitForSelector("#viewport");
  assert.equal(await page.innerText("#fileName"), "API response");
});

test("keyboard navigation, selection and copying preserve JSON types", async t => {
  const page = await openViewer(t);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (text: string) => { document.body.dataset.copied = text; },
    } });
  });
  await page.reload();
  await page.setInputFiles("#fileInput", { name: "types.json", mimeType: "application/json", buffer: Buffer.from('{"a.b":[false,3]}') });
  await page.waitForSelector("#viewport");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  assert.match(await page.innerText("#selectionStatus"), /\["a.b"\]\[0\]/);
  await page.click("#copySelectedButton");
  assert.equal(await page.getAttribute("body", "data-copied"), "false");
  await page.click("#copyAllButton");
  assert.deepEqual(JSON.parse((await page.getAttribute("body", "data-copied"))!), { "a.b": [false, 3] });
});

test("drag and drop works and search can be stopped before completion", async t => {
  const page = await openViewer(t);
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    const file = new File([JSON.stringify(Array(500000).fill(0))], "drop.json");
    dataTransfer.items.add(file);
    window.dispatchEvent(new DragEvent("drop", { dataTransfer }));
  });
  await page.waitForSelector(".pager");
  await page.fill("#searchInput", "missing");
  await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>("#findButton")!;
    button.click();
    button.click();
  });
  assert.equal(await page.innerText("#statusMain"), "Search stopped");
  await page.fill("#searchInput", "0");
  await page.press("#searchInput", "Enter");
  assert.equal(await page.innerText("mark"), "0");
});

test("shared search filters safely, preserves original paths and recovers from invalid expressions", async t => {
  const page = await openViewer(t);
  const items = Array.from({ length: 250 }, (_, id) => ({
    id, contact: id % 2 ? null : { city: "Bangkok" }, label: id === 248 ? "needle" : id === 1 ? "hidden" : ""
  }));
  await page.setInputFiles("#fileInput", { name: "rows.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ items })) });
  await page.fill("#searchInput", "needle");
  await page.click("[data-filter=array]");
  const input = page.locator("#searchInput");
  const apply = async (source: string) => {
    await input.fill(source);
    await input.press("Enter");
  };
  await apply('contact.city.toLowerCase().includes("bang") && id > 10');
  assert.match(await page.innerText("[data-filter=array]"), /119 matches/);
  assert.ok(await page.locator("#syntax span").count() > 5);
  for (const bad of ["id >", "while(true){}", "id = 1", "window.alert(1)", "id.badMethod()", "(".repeat(300), "'abc", "x".repeat(2049)]) {
    await apply(bad);
    await page.waitForSelector("#queryWarning");
    assert.match(await page.innerText("[data-filter=array]"), /119 matches/);
  }
  await input.press("Escape");
  assert.equal(await input.inputValue(), "needle");
  await input.press("Enter");
  assert.equal(await page.innerText("mark"), "needle");
  assert.match(await page.innerText("#statusMain"), /items\[248\].label/);
  await apply("hidden");
  assert.match(await page.innerText("#statusMain"), /No matches/);
  await page.click("[data-filter=array]");
  await apply("$index === 1 && $item.id === 1");
  assert.match(await page.innerText("#tree"), /hidden/);
  await apply("false");
  assert.equal(await page.locator(".row").count(), 2);
  await page.click("#clearFilter");
  assert.equal(await page.locator(".row[data-path]").count(), 102);
});

test("root primitive filters support cancellation and mobile layout", async t => {
  const page = await openViewer(t);
  await page.setViewportSize({ width: 320, height: 640 });
  const buffer = Buffer.from(JSON.stringify(Array.from({ length: 300000 }, (_, i) => i)));
  await page.setInputFiles("#fileInput", { name: "numbers.json", mimeType: "application/json", buffer });
  await page.click("[data-filter=array]");
  assert.ok(await page.locator("#toolbar").evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.fill("#searchInput", "Math.abs($item) > 10");
  await page.evaluate(() => {
    document.getElementById("findButton")!.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  assert.match(await page.innerText("#statusMain"), /Filter stopped/);
  await page.fill("#searchInput", "$item === 999");
  await page.click("#findButton");
  await page.waitForSelector("[data-filter=array].active");
  assert.equal(await page.locator(".key").first().innerText(), "999");
});

test("nested predicates and array filters are independent, bounded and null safe", async t => {
  const page = await openViewer(t);
  const data = [{ min: 2, orders: [null, { price: 4 }, { price: 1 }] }, {}, null];
  await page.setInputFiles("#fileInput", { name: "nested.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
  await page.locator("[data-filter=array]").first().click();
  const apply = async (text: string) => {
    await page.fill("#searchInput", text);
    await page.press("#searchInput", "Enter");
  };
  await apply("orders.some(o => o.price > min)");
  await page.getByRole("button", { name: "Expand 0", exact: true }).click();
  await page.locator("[data-filter=array]").last().click();
  await apply("price === 4");
  assert.equal(await page.locator("[data-filter=array].active").count(), 2);
  assert.equal(await page.locator(".key").last().innerText(), "1");
  await apply("[1,2,3,4,5].every(a => ".repeat(7) + "true" + ")".repeat(7));
  assert.match(await page.innerText("#queryWarning"), /work limit/);
  await apply("price == null");
  assert.equal(await page.locator(".key").last().innerText(), "0");
});

test("object filters preserve keys, paths, original positions and object-shaped copies", async t => {
  const page = await openViewer(t);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (text: string) => { document.body.dataset.copied = text; },
    } });
  });
  const products = Object.fromEntries(Array.from({ length: 250 }, (_, i) =>
    ["sku-" + i, { price: i, description: i === 248 ? "needle" : "ordinary" }]));
  const buffer = Buffer.from(JSON.stringify({ catalog: { products }, other: null }));
  await page.setInputFiles("#fileInput", { name: "catalog.json", mimeType: "application/json", buffer });
  const apply = async (text: string) => {
    await page.fill("#searchInput", text);
    await page.press("#searchInput", "Enter");
  };
  await page.locator(".nodeFilter").first().click();
  await apply('$key === "catalog"');
  assert.doesNotMatch(await page.innerText("#tree"), /other/);
  await page.getByRole("button", { name: "Expand catalog", exact: true }).click();
  await page.locator(".nodeFilter").last().click();
  await apply("price > 999");
  await apply("price > 10 && $index % 2 === 0");
  assert.equal(await page.locator(".nodeFilter.active").count(), 2);
  await page.keyboard.press("Escape");
  await apply("needle");
  await page.waitForSelector("mark");
  assert.match(await page.innerText("#statusMain"), /catalog.products\["sku-248"\].description/);
  await page.locator(".nodeFilter.active").last().click();
  await apply('$key.endsWith("-249")');
  await page.locator(".copyFiltered").last().click();
  assert.deepEqual(JSON.parse((await page.getAttribute("body", "data-copied"))!), { "sku-249": products["sku-249"] });
});

test("invalid drafts warn without scanning and double quotes force literal search", async t => {
  const page = await openViewer(t);
  const buffer = Buffer.from(JSON.stringify([{ price: 20, label: "price >" }, { price: 1 }]));
  await page.setInputFiles("#fileInput", { name: "text.json", mimeType: "application/json", buffer });
  const input = page.locator("#searchInput");
  await input.fill("Hello!");
  await input.press("Enter");
  assert.equal(await page.isVisible("#queryWarning"), false);
  await input.fill("price >");
  await input.press("Enter");
  await page.waitForSelector("#queryWarning");
  await page.locator("[data-filter=array]").click();
  await input.fill("price > 10");
  await input.press("Enter");
  await input.fill("price >");
  await page.waitForSelector("#queryWarning");
  assert.match(await page.innerText("#queryWarning"), /column/);
  assert.match(await page.innerText("[data-filter=array]"), /1 match/);
  await input.fill('"price >"');
  assert.equal(await page.isVisible("#queryWarning"), false);
  await input.press("Enter");
  assert.equal(await page.innerText("mark"), "price >");
  assert.equal(await page.innerText("#findButton"), "Find");
  assert.match(await page.innerText("[data-filter=array]"), /1 match/);
});
