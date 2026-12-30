# Changelog

Notable changes to the OpenDia MCP server and browser extension.

Release notes on the [Releases page](https://github.com/aeonfun/opendia/releases)
are written from this file, so land your entry in **Unreleased** with the change
itself rather than reconstructing it at tag time.

## Unreleased

### Added

- **`element_upload_file` tool.** Puts a local file into an `<input type="file">`
  or drops it on a drag-and-drop zone. Off unless the server runs with
  `--upload-dir=<folder>` (or `OPENDIA_UPLOAD_DIR`), and it only reads files
  inside that folder, up to 10 MB.
- **Grok Build harness + plugin.** Marketplace index at `.grok-plugin/marketplace.json` (and Claude-compatible `.claude-plugin/marketplace.json`), plugin package under `plugins/opendia/` with `.mcp.json`, skills (`opendia`, `opendia-harness`), and harness docs. README lists Grok Build under Compatible AI Clients with plugin and `config.toml` setup.

### ⚠️ Breaking

- **`--tunnel` now requires a bearer token.** Publishing the MCP server through a
  tunnel used to mean anyone who learned the URL could drive your browser. `/sse`
  is now authenticated whenever the surface leaves this machine (`--tunnel`, or
  `--http-host=` set to a non-loopback address). The server generates a token at
  startup and prints it; pin a fixed one with `--token=<value>`.

  Existing tunnel users **must** add the header — an online AI connector that
  worked before will start returning `401` until it does:

  ```
  Authorization: Bearer <token>
  ```

  Purely local setups (`npx opendia`, Claude Desktop over stdio, the browser
  extension) are unaffected and need no token. (#55)

- **The `prompts/*` workflow surface is gone.** `prompts/list`, `prompts/get` and
  the six workflow prompts (`post_to_social`, `post_selected_quote`,
  `research_workflow`, `analyze_browsing_session`, `organize_tabs`, `fill_form`)
  have been removed. They were unreachable in practice: the server never declared
  a `prompts` capability during `initialize`, and `prompts/get` replied with
  `{ content: [...] }` where the spec requires `{ messages: [...] }`, so
  spec-compliant clients never called them. Tools are unaffected.

### Security

- **`--token=` with an empty value disabled authentication entirely.** The flag was
  matched with `startsWith('--token=')`, so a bare `--token=` produced an empty
  token, and the request guard treated an empty token as "no auth configured" and
  waved every request through. The startup banner was gated the same way, so
  nothing was printed — `--tunnel --token=` published an unauthenticated
  browser-control endpoint with no visible sign, defeating the boundary added in
  #55. `--http-host=` had the same bug and bound all interfaces. Empty flag values
  are now a startup error, and invalid `--port` values fail with a readable message
  instead of an unhandled rejection.

- Bind the extension control channel to loopback and gate its handshake. The
  WebSocket server listened on all interfaces, and because the connection handler
  hands the extension slot to whoever connects last, any reachable peer could evict
  the real extension, receive every automation command, and return fabricated
  results to the model. (#53)
- Bind the HTTP/SSE surface to loopback and refuse page origins. `POST /sse` passes
  its body to the MCP request handler, so the same control was reachable from the
  LAN and — via `Access-Control-Allow-Origin: *` — cross-origin from any website you
  visited. Both listeners now bind `127.0.0.1`, every request carrying a page
  `Origin` is rejected, and CORS is reflected only for allowed origins. (#55)
- Override `adm-zip` to `^0.6.0`, clearing GHSA-xcpc-8h2w-3j85 (crafted ZIP triggers
  a 4GB allocation). Dev-only and not reachable from `web-ext lint`; the override
  exists because `firefox-profile` pins `~0.5.x` and cannot reach the patch. It is a
  stopgap — removal is tracked in #58. (#56)
- Bump `node-forge` to 1.4.0 and `brace-expansion` to 1.1.15. (#43)

### Fixed

- **A detailed `page_analyze` lists every element that shares a name.** Of several
  "Delete" buttons, or several inputs without a name of their own, only the first
  was returned, so the others had no id to act on. (#142)
- **`page_analyze` finds elements inside open shadow roots.** Inputs and
  buttons of web components were invisible to the analysis, so the `element_*`
  tools had no id to act on.
- **`page_analyze` and the `element_*` tools reach into iframes.** The content
  script now runs in every frame, and calls go to the frame that owns the
  element. Matches from an iframe name its origin, and their ids look like
  `f12:element_3`. The extension needs the `webNavigation` permission to list
  frames. (#114)
- **A detailed `page_analyze` works on pages with labelled SVG icons.** One
  visible `<svg class="…" aria-label="…">` made the whole call fail with
  `element.className.split is not a function`. (#140)
- **`element_fill` handles selects, checkboxes, radios and nested
  contenteditable.** A `<select>` now takes an option value or label, a
  checkbox or radio takes `"true"` or `"false"` (it used to overwrite the input's
  `value` and report success while the box stayed unchecked), and children of
  editable regions and `plaintext-only` fields are filled. A checked radio
  can't be filled `"false"`; fill another radio in its group instead.
- **`page_scroll` with `medium` scrolls half a screen.** It moved two screens,
  further than `large` and `page`. It is also the default amount, so a plain
  `page_scroll` skipped content. (#131)
- **`page_navigate` and `tab_create` accept URLs without a scheme.** `example.com`
  opened a missing page inside the extension and was reported as a success. It
  now opens `https://example.com`; localhost and IP addresses open over `http`.
  (#145)
- **`element_fill` refuses disabled selects and options, and fills
  multi-selects.** A disabled select or option (including one inside a disabled
  fieldset or optgroup) used to be set anyway; it now throws. A
  `<select multiple>` takes a comma-separated list of option values or labels
  and selects exactly those. A non-string value no longer crashes the select
  fill.
- **Waiting for a `position: fixed` element works.** `element_visible` in
  `page_wait_for`, and `wait_for` in `page_navigate` and `tab_create`, always
  timed out on cookie banners, modals and sticky headers. They also no longer
  match an element that is `visibility: hidden`. (#130)
- **DXT settings now reach the server.** The Claude Desktop DXT passed its
  WebSocket Port, HTTP Port and Auto-Tunnel settings as env variables the server
  never read, so changing them did nothing. The server now reads
  `OPENDIA_WS_PORT`, `OPENDIA_HTTP_PORT`, `OPENDIA_ENABLE_TUNNEL` and
  `OPENDIA_TOKEN` (flags still win), and the DXT maps its settings onto them. The
  DXT gains an optional Tunnel Auth Token setting and drops its Safety Mode
  setting, which had no effect; Safety Mode stays a toggle in the extension popup.
  The popup also gets a Custom HTTP Port field, checked first during server
  discovery, so the extension can find a server moved off the usual ports. (#85)
- **Large `tab_create` batches no longer time out.** Opening 50 tabs takes longer
  than the server's 30 second limit, so the call failed while the tabs kept
  opening. The extension now reports progress after each tab, which restarts the
  limit. (#144)
- **A second server on Windows moves to free ports.** The port check tried
  all interfaces while the server binds `127.0.0.1`, which Windows allows side by
  side, so a taken port looked free and startup crashed with `EADDRINUSE`. (#141)
- **`page_extract_content` with `summarize: false` returns everything.** Posts,
  search results and articles under 1000 characters were cut to the first 500
  characters of JSON, without saying so. (#143)
- **`get_bookmarks` without a `query` counts the bookmarks.** `count` was always
  1, the number of root nodes in the bookmark tree. (#132)

- **Tools no longer report failures to the model as success.** `get_history`
  rendered a browser API failure as "No history items found", `get_selected_text`
  rendered four distinct failures as "No text selected", `page_navigate` claimed
  success when its wait condition had timed out, and the research workflow claimed
  it had bookmarked a page after the bookmark call failed. Each now surfaces the
  real error. The genuine empty cases still report normally.
- **`page_navigate` with `wait_for` waits for the new page.** If the page being
  left also had an element matching the selector, the call returned before the
  new page had loaded. (#129)
- **A dropped connection no longer executes tools anyway.** The extension's
  connection helper resolved without waiting for the socket to open and swallowed
  connection failures, so a tool call proceeded even when the server was
  unreachable — `tab_close` and `element_click` ran against the browser while the
  reply was written to a socket that was still connecting and discarded. The model
  saw only a generic "Tool call timeout" and would reasonably retry a side effect.
  Connections now resolve on open and fail loudly, and Chrome reuses a live socket
  instead of replacing the one the request arrived on.
- **The Chrome extension stays connected when idle.** Chrome stopped its service
  worker after 30 seconds without a tool call, and nothing reconnected it, so
  every later call failed with "Browser Extension not connected". It now sends
  the same heartbeat as the Firefox extension. (#139)
- **`get_history` without a `start_date` searches the whole history.** It used to
  find only pages visited in the last 24 hours, the browser API's default. (#128)

### Removed

- The enhanced-pattern matching tier in the content script. It had never executed:
  its guard referenced an identifier declared nowhere in the codebase, so it threw
  on every call and the failure was swallowed, silently degrading `page_analyze` to
  a viewport scan. The legacy single-phase analysis engine went with it — reaching
  it required a `phase` value that both tool schemas forbid. `page_analyze` output
  is unchanged, because none of the removed code could run.
- **The browser extension is no longer bundled in `opendia.dxt`.** The DXT
  carried the extension source plus built Chrome and Firefox copies, each with the
  11 MB `logo.mp4`, so a fresh build came out at 36 MB. Claude Desktop only runs
  the MCP server from it, and the extension already ships as its own zips on the
  Releases page. The DXT now holds just the server, its production dependencies
  (installed from the npm package's lockfile, docs and tests pruned), the manifest,
  the icon and the license: about 0.7 MB. Installing from the lockfile also moves
  the DXT from Express 4 to Express 5, the version `npx opendia` and CI already use. It also gets its icon back, which a fresh
  build had been silently dropping since the extension icons moved to `icons/`. (#87)

### Maintenance

- Dependency bumps: `ws` (#52), `web-ext` (#48), `actions/checkout` 4 → 7 (#46),
  `actions/setup-node` 4 → 7 (#47, #51).
- Consolidate community docs under `.github/` and add SECURITY + CONTRIBUTING (#44),
  move `LICENSE` back to the repo root so GitHub detects it (#45), update
  attribution to aeonfun / Aeon Inc (#49), aeon-style README (#50).

## v1.1.1 — 2026-07-03

MCP reliability fixes and Express 5. See the
[release notes](https://github.com/aeonfun/opendia/releases/tag/v1.1.1).

## v1.1.0 — 2025-07-20

Timeout fixes and expanded documentation. See the
[release notes](https://github.com/aeonfun/opendia/releases/tag/v1.1.0).
