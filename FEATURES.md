# Fast JSON Viewer features

## Opening files

- Open a local file, drop it onto the page, or paste JSON. All valid JSON root types are supported, including strings, numbers and null.
- Try the bundled API response or download the world cities and MDN browser compatibility datasets.
- See the file name, size and timing breakdown. Browsers that expose JavaScript heap usage also show a heap estimate for the page.
- Keep inspecting the current document if a replacement fails to load. Starting another load supersedes any pending download.

## Tree and search

- Expand a branch, show another level of children, collapse descendants or reset the tree to the root level.
- Follow indentation guides and sticky ancestor rows. Select individual rows or ranges and copy their parsed values as JSON.
- Find keys, array indices and primitive values with a case-insensitive substring search. Each matching key or value counts once. The viewer opens the ancestor branches and pages containing the result.
- Move in either direction through matches. Stop a running search with **Stop** or **Esc**. Changing the query or opening another document cancels the previous search.
- Switch between light and dark themes. The initial theme follows the operating system.

## Filter arrays and objects

Enter ordinary text to find keys and values. Double quotes force a literal, case-insensitive substring search, even in filter mode. For example, `"price >"` searches for the characters inside the quotes. A complete quoted query uses JSON string escapes. Text search respects applied filters. The viewer warns about malformed comparisons such as `price >` and checks expression drafts as you type without scanning the data.

Choose **Filter** on any nonempty array or object, including the root, to use the search box as a highlighted expression field. Press **Enter** or **Apply** to scan its original direct children. **Esc** stops a scan or returns to text search with the filter still applied. Reopen **Filter** to edit it or choose **Clear** to remove it.

| Expression | Matches |
| --- | --- |
| `price > 10 && active` | Items with a price above 10 and a truthy active flag |
| `address.city.toLowerCase() === "bangkok"` | Items with that city, ignoring case |
| `$item > 10` | Numbers above 10 in a numeric array |
| `$item["product-code"] === "A"` | A key containing a hyphen |
| `$index % 2 === 0` | Even original positions |
| `$key.startsWith("sku-")` | Object properties whose names start with sku- |
| `orders.some(o => o.total > limit)` | Any order above the outer item's limit |

For an object like `{"a":{"price":4},"b":{"price":20}}`, filtering with `price > 10` keeps the property `b`. Each value is `$item` and its property name is `$key`. For arrays, `$key` equals the numeric index.

Bare names read own properties. Missing properties, null intermediate values and incompatible method receivers yield `undefined`. This means `address.city !== "Bangkok"` also matches missing cities. Use `$item` for names that conflict with built-ins or keywords.

The viewer interprets a JavaScript subset with comparisons, arithmetic, short-circuit logic, ternaries, array literals and selected built-ins. Supported calls include string case conversion, trim, slice, includes, startsWith, endsWith and indexOf, array includes, indexOf, some and every, Object.keys, Object.hasOwn, Array.isArray, Date.parse, Number checks, primitive conversions and basic Math functions. Statements, assignment, arbitrary calls and regex literals are unsupported. A failed or cancelled scan keeps the previous results.

Filters apply independently to each array or object. Paging, previews and search follow matching rows, preserving original paths. **Copy filtered** copies the matching children with their original contents, preserving object keys or array order. Other copy actions retain the original data. Opening another document discards filters.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Open a file | Ctrl/⌘ O |
| Paste on the start screen | Ctrl/⌘ V |
| Move between rows with the document focused | ↑ / ↓ |
| Expand or move to the first child | → |
| Collapse or move to the parent | ← |
| Focus search | Ctrl/⌘ F |
| Find next | Enter in search, F3 or Ctrl/⌘ G |
| Find previous | Add Shift to a find shortcut |
| Stop search or dismiss a dialog | Esc |
| Show shortcuts | ? |

## Limits

| Operation | Behavior |
| --- | --- |
| Loading | The full UTF-8 document must fit in browser memory. Parsing is synchronous. |
| Rendering | Up to 100 children per page, 5,000 data rows per render and 48 levels below the root. Collapse branches or search to navigate a large tree. |
| Sticky ancestors | The first six levels, including the root, can stay pinned. |
| Previews | Up to five children in collapsed containers. Long strings are abbreviated around the start or active match. Copy a node to get the full value. |
| Search | Up to 1,000 matches within the supported depth. A plus sign indicates a limit was reached. Narrow the query for more specific results. |
| Filtering | 2,048 characters, 256 tokens and a 20,000-unit work budget per item. String operations are limited to 65,536 characters and Object.keys to 10,000 keys. Scans yield between items after about 8 ms. |
| Copy | Uses the parsed value and two-space indentation. The browser may restrict clipboard access. |

The viewer expects strict JSON. Editing, schema validation, JSON with comments and streaming input are outside its current scope.

## Future work

- Virtualize large expanded trees and reduce layout work during expansion.
- Add dedicated copy actions for paths and keys.
- Explore progressive parsing for files that exceed available memory.
