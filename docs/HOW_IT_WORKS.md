# MakeMyTripBot — How It Works

A technical walkthrough of **MakeMyTripBot** (`Shrey995/MakeMyTripBot`), an automated end-to-end flight booking and login test runner migrated from Python Selenium to **Node.js, TypeScript, Express, and Playwright Chromium**.

---

## 1. High-Level Architecture

```text
┌───────────────────────────────────────────────────────────────────┐
│                      Web UI (public/index.html)                   │
│  • Run Mode Toggle (Local Test Mirror | Live MakeMyTrip)          │
│  • Optional Playwriter CDP Endpoint (http://127.0.0.1:19988/)     │
│  • Booking & Traveller Form  •  Test Runs  •  Lightbox Gallery    │
└───────────────────────────────┬───────────────────────────────────┘
                                │ REST API (/api/*)
┌───────────────────────────────▼───────────────────────────────────┐
│                    Express Server (server.ts)                     │
│  GET  /api/health              → engine, Chromium & CDP status    │
│  GET  /api/config              → booking inputs & env flags       │
│  PUT  /api/config              → validate & save inputs           │
│  POST /api/tests/run           → lock + execute suite (Playwright)│
│  GET  /api/reports             → list run reports                 │
│  GET  /api/reports/:id/screenshots/:name (?download=1) → PNG file │
└───────────────────────────────┬───────────────────────────────────┘
                                │
┌───────────────────────────────▼───────────────────────────────────┐
│              Browser Runner (src/browserRunner.ts)                │
│  1. Optional CDP attach → chromium.connectOverCDP(endpoint)       │
│     (Playwriter Chrome extension relay at 127.0.0.1:19988)        │
│  2. Fallback / default  → chromium.launch({ headless: true })     │
│  3. Executes TestFlightBooking / TestLoginWithSecondGoogleAccount │
│  4. Saves real PNG screenshots → reports/testXX_screenshots/*.png │
└───────────────────────────────┬───────────────────────────────────┘
                                │
          ┌─────────────────────┴─────────────────────┐
          ▼                                           ▼
  Local Test Mirror                            Live MakeMyTrip
  (/sandbox/makemytrip.html)                   (https://www.makemytrip.com/)
  Same selectors, zero WAF blocks              Best run locally on residential IP
```

---

## 2. End-to-End Flight Booking Workflow (`TestFlightBooking`)

The booking runner reproduces the original Selenium test flow using `playwright-core`:

1. **Browser setup** — Connects to `PLAYWRIGHT_CDP_ENDPOINT` (Playwriter Chrome extension) if requested/reachable; otherwise launches headless Chromium with auto-discovery across Playwright cache directories and system paths.
2. **Homepage & popup handling**
   - Navigates to the target URL (`domcontentloaded`).
   - Switches into the Webklipper notification iframe (`#webklipper-publisher-widget-container-notification-frame`) and clicks `//a[@class='close']`.
   - Captures **`Remove_First_Popup.png`**.
   - Dismisses login/promo overlays (`[data-cy="closeModal"]`, `.commonModal__close`, or `.imageSlideContainer`).
3. **Flight search**
   - Fills origin (`#fromCity`) and clicks the first autosuggestion (`#react-autowhatever-1-section-0-item-0`).
   - Fills destination (`#toCity`) and clicks the first autosuggestion (`#react-autowhatever-1-section-0-item-0`).
   - Selects departure date (`[aria-label="<departure_date>"]`).
   - Hovers over `//a[text()='Search']`, captures **`Search_Flight.png`**, and clicks Search.
4. **Results & multi-tab booking**
   - Dismisses results overlay popup (`.overlayBg`).
   - Expands fares (`//span[contains(@class, 'appendRight8')]`), captures **`Select_Flight.png`**, and clicks `//button[text()='Book Now']`.
   - Listens for the newly opened review tab and switches context to it.
5. **Traveller & GST billing details**
   - Opts out of travel insurance (`//span[contains(text(), 'I will risk my trip')]`).
   - Clicks `//button[text()='+ ADD NEW ADULT']` and fills `Last Name`, `First & Middle Name`, gender radio (`MALE`/`FEMALE`), `Mobile No`, `Email`, and `Your Pincode`.
   - Double-clicks `#dt_state_gst_info`, scrolls `.dropdownListWpr .dropdownListWpr__liItem`, selects the configured state, and checks the GST billing confirmation checkbox.
6. **Confirmation, seats, add-ons & gateway**
   - Clicks the visible `Continue` button and captures **`Confirm_Details.png`**.
   - Confirms the modal (`div.detailsPopupFooter button.buttonPrimary`), proceeds past the seat overlay (`div.seatBookingOverlayOuter button.buttonPrimary`), completes add-on steps 2 and 3, clicks `#ACKNOWLEDGE_SECTION button.buttonPrimary`, and captures **`Payment_Gateway.png`**.
7. **Error & teardown safety**
   - On failure, records the exact message in the step log and opens a fresh page to capture a diagnostic **`Error_State.png`** (avoiding destroyed execution contexts after aborted navigations).
   - Captures a timestamped teardown screenshot and closes only the opened tab when attached to an external Chrome session (leaving your other tabs untouched).

---

## 3. Login Test Workflow (`TestLoginWithSecondGoogleAccount`)

1. Loads the homepage and captures **`step1.png`**.
2. Dismisses the notification iframe popup and captures **`step2.png`**.
3. Clicks `.g_id_signin`, switches to the opened popup window, and captures **`step3.png`**.
4. Reads credentials strictly from environment variables (`MAKEMYTRIP_USERNAME` and `MAKEMYTRIP_PASSWORD`) — no hardcoded secrets exist in the repository.
5. Fills `#identifierId` (**`step4.png`**) → `#identifierNext` → `input[name="Passwd"]` (**`step5.png`**, masked in logs) → `#passwordNext` → waits for `#success_element_id`.

---

## 4. Dual Execution Modes & Cloud IP Note

| Mode | Target | When to Use |
|---|---|---|
| **Local Test Mirror** | `/sandbox/makemytrip.html` | Cloud/CI/demo environments. Runs real Chromium against a clearly labeled local mirror matching MakeMyTrip's selectors so every step and PNG screenshot can be verified end-to-end. |
| **Live MakeMyTrip** | `https://www.makemytrip.com/` | Local computer (residential IP). MakeMyTrip's edge protection drops HTTP/2 connections from cloud datacenter IPs (`net::ERR_HTTP2_PROTOCOL_ERROR`). |

### Running Locally Against Live MakeMyTrip
```bash
npm install
npm run install:browser
npm run dev
```
Open `http://localhost:3000`, pick **Live MakeMyTrip**, and click **Run Booking Test**.

### Connecting to Your Real Chrome Tab (Playwriter Extension)
```bash
npx playwriter session new
```
Click the **Playwriter** Chrome extension icon on a tab until it turns green, then click **Use 19988** in the UI (or set `PLAYWRIGHT_CDP_ENDPOINT=http://127.0.0.1:19988/` in `.env` and start with `npx tsx --env-file=.env server.ts`).

- In **Local Test Mirror** mode, `PLAYWRIGHT_CDP_ENDPOINT` from the environment is ignored unless explicitly entered in the UI.
- In **Live MakeMyTrip** mode, if the env CDP endpoint is unreachable, the runner logs a `skipped` step and falls back cleanly to built-in headless Chromium.

---

## 5. Configuration & Security

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (default `3000`, bound to `0.0.0.0`). |
| `MAKEMYTRIP_BASE_URL` | Target URL (default `https://www.makemytrip.com/`). |
| `MAKEMYTRIP_USERNAME` / `MAKEMYTRIP_PASSWORD` | Optional test account credentials for the login suite. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | Optional custom Chrome/Chromium binary path. |
| `PLAYWRIGHT_CDP_ENDPOINT` | Optional CDP relay URL (e.g. `http://127.0.0.1:19988/`). |

- Hardcoded credentials from the original repository's `inputs/input.txt` were removed.
- Client-supplied `cdpEndpoint` overrides are strictly restricted to localhost (`127.0.0.1`, `localhost`, `::1`) with `http:`, `https:`, `ws:`, or `wss:` protocols to prevent SSRF.
- Screenshot serving validates requested names against the in-memory report record (no raw filesystem path traversal) and sets `X-Content-Type-Options: nosniff`.
- All UI rendering uses safe DOM APIs (`createElement` + `textContent`).
- Single-run concurrency locking returns HTTP `409` if a browser run is already active.
