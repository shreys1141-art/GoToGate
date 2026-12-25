# MakeMyTripBot

Automated flight booking and login test runner based on `Shrey995/MakeMyTripBot`, migrated from Python Selenium to Node.js, TypeScript, Express, and Playwright Chromium.

## Features
- **Booking suite (`TestFlightBooking`)**: automates notification iframe and overlay dismissal, origin/destination autosuggestions (`#fromCity`, `#toCity`), departure date selection, fare expansion, `Book Now` tab switch, insurance opt-out, traveller/GST billing form entry, confirmation modal, seat/add-on steps, and payment gateway navigation with real PNG screenshots (`Remove_First_Popup.png`, `Search_Flight.png`, `Select_Flight.png`, `Confirm_Details.png`, `Payment_Gateway.png`, and teardown).
- **Login suite (`TestLoginWithSecondGoogleAccount`)**: automates notification iframe dismissal and login popup steps reading optional credentials from environment variables (`MAKEMYTRIP_USERNAME`, `MAKEMYTRIP_PASSWORD`).
- **Dual run modes**:
  - **Local Test Mirror**: runs real headless Chromium end-to-end against the built-in MakeMyTrip DOM mirror (`/sandbox/makemytrip.html`) to verify all steps and review PNG screenshots in cloud or CI environments.
  - **Live MakeMyTrip**: runs Playwright directly against `https://www.makemytrip.com/` (intended for local/residential IPs).
- **Screenshot Review UI**: configure booking/traveller inputs, run suites, inspect selector-level execution logs, zoom through captured PNG screenshots in a lightbox viewer (Prev/Next + keyboard navigation), and download PNG files.

## Local Setup (Live MakeMyTrip & Real Screenshots)
```bash
npm install
npm run install:browser
cp .env.example .env
npm run dev
```
1. Open `http://localhost:3000`.
2. (Optional) Set `MAKEMYTRIP_USERNAME` and `MAKEMYTRIP_PASSWORD` in `.env` if running the login test.
3. Choose **Local Test Mirror** to run the full end-to-end flow against the built-in mirror, or **Live MakeMyTrip** to run against `https://www.makemytrip.com/`.
4. Click **Run Booking Test**, **Run Login Test**, or **Run Both**, then review and download the PNG screenshots under `reports/testXX_screenshots/` directly in the web interface.

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` if Chromium is installed at a custom location.

### Connect to Your Chrome Browser (Playwriter Extension)
To drive your real Chrome browser locally using the Playwriter extension (residential IP, existing cookies):
1. Run `npx playwriter session new` in your local terminal and click the **Playwriter** icon on a Chrome tab (turns green).
2. Add this to `.env`:
   ```env
   PLAYWRIGHT_CDP_ENDPOINT=http://127.0.0.1:19988
   ```
3. Start the server with `.env` loaded:
   ```bash
   npx tsx --env-file=.env server.ts
   ```
(Or for built production mode: `npm run build && node --env-file=.env dist/server.js`.)

## Cloud / Hosted Environment Notes
- Live `https://www.makemytrip.com/` typically drops headless Chromium connections from cloud datacenter IPs (`net::ERR_HTTP2_PROTOCOL_ERROR`) due to edge bot protection; the runner records this failure and captures a diagnostic `Error_State.png`.
- Use **Local Test Mirror** mode in hosted environments with Chromium installed, or run locally from a residential IP for live `makemytrip.com` tests.

## Project Summary (LinkedIn)
**Title:** MakeMyTripBot — Automated Flight Booking Test Runner

**Description:** End-to-end automated flight booking and login test runner based on `Shrey995/MakeMyTripBot`, originally built with Python and Selenium WebDriver and modernized into a Node.js, TypeScript, Express, and Playwright Chromium web app. Automates iframe/overlay dismissal, flight search autosuggestions, date selection, fare expansion, multi-tab checkout, traveller and GST billing details, confirmation modal, seat/add-on steps, payment gateway navigation, and login popup testing. Saves real PNG screenshots at every step and provides a browser UI with a lightbox review gallery, keyboard navigation, PNG downloads, and selector-level execution logs. Supports both a **Local Test Mirror** for cloud/CI verification and **Live MakeMyTrip** execution from a local residential IP (`npm install && npm run install:browser && npm run dev`), with environment-based credential handling and no hardcoded secrets.

**Skills:** Playwright · TypeScript · Node.js · Express.js · Python · Selenium WebDriver · End-to-End Testing · Test Automation · REST APIs · HTML/CSS/JavaScript