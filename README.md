# Fast JSON Viewer

[![Validate viewer](https://github.com/Soul-Master/fast-json-viewer/actions/workflows/validate.yml/badge.svg?branch=main)](https://github.com/Soul-Master/fast-json-viewer/actions/workflows/validate.yml)

Inspect large JSON files in your browser. Open a file, paste an API response, or try the built-in example. Search takes you directly to a matching key or value, even inside a collapsed branch.

**[Open Fast JSON Viewer](https://soul-master.github.io/fast-json-viewer/)** · [Features and limits](FEATURES.md) · [Run locally](#run-locally)

[![Fast JSON Viewer showing an API response with a selected email field in dark mode](docs/viewer.png)](https://soul-master.github.io/fast-json-viewer/)

## Inspect a document

1. Drop a JSON file anywhere on the page or choose **Open file**. Use **Paste JSON** for clipboard text.
2. Expand objects and arrays with the chevrons. For wide branches, use **Next** and **Previous** to move through 100 children at a time.
3. Press **Ctrl/⌘ F**, enter a key or value, and press **Enter**. Use **Shift Enter** to go back or **Esc** to stop a running search.
4. Select a row to see its path. Use **Ctrl/⌘ Click** to add rows or **Shift Click** for a range. **Copy selection** gives you the selected value or an array of values. With no selection it copies the root.

<details>
<summary>Start screen and sample datasets</summary>

![Light theme with the file drop area and three sample choices](docs/start.png)

The API response is bundled with the viewer. World cities and browser compatibility data are optional downloads from [jsDelivr](https://cdn.jsdelivr.net/npm/world-cities-json/data/cities.json) and [UNPKG](https://unpkg.com/@mdn/browser-compat-data/data.json). Their sizes and contents can change.
</details>

## Privacy and performance

The viewer processes your files and clipboard text locally. It has no backend, analytics or runtime dependencies. Only the theme preference is saved by the app. Close the file to clear the current view.

The browser reads the entire file and parses it with native `JSON.parse`. The viewer renders a small portion of the tree and loads child rows as you expand branches. Search yields to the browser between batches. The footer reports read, parse and render timings for your device.

Available memory still limits file size. Parsing and copying a large document can pause the page. Copying uses `JSON.stringify`, so whitespace, duplicate keys and numbers outside JavaScript’s safe integer range may change. Keep the original file for exact data.

## Run locally

Use Node.js 24.2 or later within 24.x and a current browser. Chrome is used for the automated browser tests. Set `CHROME_PATH` to a Chromium executable if Chrome is installed in a custom location.

```sh
npm ci --ignore-scripts
npm run typecheck
npm run build
npm test
npx http-server _site -p 8000
```

Open [localhost:8000](http://localhost:8000). Rebuild after changing the HTML or TypeScript. The source HTML references generated ES2025 modules, so serve the built directory over HTTP.

- [Browser entry point](src/index.mts) handles the viewer and input controls.
- [Document utilities](src/document.mts) handle paging and search.
- [Browser tests](tools/viewer.test.mts) exercise the production build under a nested preview URL without external requests.
- [Browser benchmark](benchmarks/browser-json-parse-baseline.mts) measures download, parsing and serialization separately. Paste the compiled `_site/benchmarks/browser-json-parse-baseline.mjs` into the Chrome DevTools console to reproduce it.

## GitHub Pages and pull request previews

Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. Once the workflows are on `main`, run **Publish GitHub Pages** from `main` to publish the [viewer](https://soul-master.github.io/fast-json-viewer/) and discover open PRs.

**Validate viewer** builds and tests pushes to `main` and PRs targeting it. Each successful PR build provides a downloadable `preview-site` artifact for seven days. Extract it and serve the directory with `npx http-server`.

After validation, eligible PRs receive a comment linking to their branch preview. For example, `ui/tree` appears at `https://soul-master.github.io/fast-json-viewer/preview/ui/tree/`. Each deployment rebuilds production from `main` and previews from clean merges with the current `main`. Closing or merging a PR triggers removal. Pending or failed validation can temporarily remove a preview.

Only give branch write access to trusted contributors. Previews share the production origin. The publisher uses the compiler, configuration and tools from `main` and skips forks, Dependabot PRs, hidden branch path segments, merge conflicts and failed preview builds.
