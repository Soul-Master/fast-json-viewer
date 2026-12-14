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
| Copy | Uses the parsed value and two-space indentation. The browser may restrict clipboard access. |

The viewer expects strict JSON. Editing, schema validation, JSON with comments and streaming input are outside its current scope.

## Future work

- Virtualize large expanded trees and reduce layout work during expansion.
- Add dedicated copy actions for paths and keys.
- Explore progressive parsing for files that exceed available memory.
