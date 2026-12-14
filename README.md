# Fast JSON Viewer

Fast JSON Viewer is a JSON tree-based viewer that is inspired by Chrome DevTools' Object Preview and object property tree. From [investigation](benchmarks/browser-json-parse-baseline.mts), browser took around ~100ms to both parse & stringify 19MB of JSON. It means parsing large JSON is usually not the bottleneck; rendering too many nodes into the DOM is.

| Phase | Time |
| --- | ---: |
| Headers | 458.6 ms |
| Body download + decode | 238.1 ms |
| `JSON.parse` | 45.5 ms |
| `JSON.stringify` pretty | 73.7 ms |

## Target

This project is focused on making large JSON files inspectable in the browser with minimal CPU cost. Fast JSON Viewer targets developers, support engineers, data engineers, API debuggers, and anyone who needs to quickly inspect large JSON payloads on their own machine. The primary target is JSON files that are too large for typical JSON viewers to render comfortably. The app should make these files usable by rendering a tree view lazily and letting users inspect nested objects without paying the cost of rendering the entire document.

## Out of Scope

❌ A general-purpose text editor.<br>
❌ Full-document syntax highlighting.<br>
❌ Eager rendering of every JSON node.<br>
❌ Formatting or rewriting the original file.

## Feature Direction

Product development should focus on making large valid JSON pleasant and reliable:

- Faster first paint after parsing.
- Better row virtualization for very large expanded surfaces.
- More precise performance instrumentation.
- Better keyboard navigation.
- Free selection and copying of formatted JSON text rendered on screen, excluding UI-only metadata such as computed property or item counts.
- Better search behavior with progress and cancellation.
- Copy path, copy key, copy value, and copy subtree actions.
- Expand/collapse all under a selected node with bounded work.
- More robust object and array previews.

## Run locally

Use Node.js 24 LTS (24.2 or newer within 24.x). The project enforces this range through `.npmrc`.

```sh
npm ci --ignore-scripts
npm run typecheck
npm run build
npx http-server _site -p 8000
```

Open [localhost:8000](http://localhost:8000). Rebuild after editing `index.html`, `src/index.mts` or the benchmark. Serve the built directory over HTTP because the source HTML references a generated browser module. Local JSON files stay in your browser.

The build checks Node tools and browser code separately using strict TypeScript 7 and emits ES2025 browser modules under `_site/`. To reproduce the benchmark, paste the compiled `_site/benchmarks/browser-json-parse-baseline.mjs` into Chrome DevTools Console.

## GitHub Pages and pull request previews

Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. Once the workflows are on `main`, run **Publish GitHub Pages** from `main` to publish the [viewer](https://soul-master.github.io/fast-json-viewer/) and discover open PRs.

**Validate viewer** builds pushes to `main` and PRs targeting it. Each successful PR build provides a downloadable `preview-site` artifact for seven days. Extract it and serve the directory with `npx http-server`.

After validation, eligible PRs receive a comment linking to their branch preview. For example, `ui/tree` appears at `https://soul-master.github.io/fast-json-viewer/preview/ui/tree/`. Each deployment rebuilds production from `main` and previews from clean merges with the current `main`. Closing or merging a PR triggers removal. Pending or failed validation can temporarily remove a preview.

Only give branch write access to trusted contributors. Previews share the production origin. The publisher uses the compiler, configuration and tools from `main` and skips forks, Dependabot PRs, hidden branch path segments, merge conflicts and failed preview builds.
