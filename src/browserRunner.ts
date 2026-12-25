import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Browser, BrowserContext, chromium, Page } from 'playwright-core';
import { ensureReportsDir, nextFolderName, saveReport } from './store.js';
import { BookingInputs, RunMode, ScreenshotArtifact, TestReport, TestStepLog } from './types.js';

function findBinaryInPlaywrightDir(baseDir: string): string | undefined {
  if (!baseDir || !fs.existsSync(baseDir)) return undefined;
  const directCandidates = [
    path.join(baseDir, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
    path.join(baseDir, 'chrome-linux64', 'chrome'),
  ];
  for (const candidate of directCandidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  try {
    const entries = fs.readdirSync(baseDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('chromium_headless_shell-') || entry.name.startsWith('chromium-')) {
        const nested = [
          path.join(baseDir, entry.name, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
          path.join(baseDir, entry.name, 'chrome-linux64', 'chrome'),
          path.join(baseDir, entry.name, 'chrome-linux', 'chrome'),
        ];
        for (const candidate of nested) {
          if (fs.existsSync(candidate)) return candidate;
        }
      }
    }
  } catch {
    // ignore unreadable directories
  }
  return undefined;
}

export function findChromiumExecutable(): string | undefined {
  const explicit = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (explicit && fs.existsSync(explicit)) {
    return explicit;
  }

  const playwrightDirs = [
    process.env.PLAYWRIGHT_BROWSERS_PATH?.trim() || '',
    '/ms-playwright',
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    '/www-data-home/.cache/ms-playwright',
    '/home/appuser/.cache/ms-playwright',
    '/root/.cache/ms-playwright',
  ];

  for (const dir of playwrightDirs) {
    const found = findBinaryInPlaywrightDir(dir);
    if (found) return found;
  }

  const systemCandidates = [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/opt/google/chrome/chrome',
  ];
  return systemCandidates.find((candidate) => fs.existsSync(candidate));
}

class RunLogger {
  public readonly steps: TestStepLog[] = [];
  public readonly screenshots: ScreenshotArtifact[] = [];
  private stepIndex = 1;
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  public add(
    action: string,
    target: string,
    detail: string,
    status: 'passed' | 'failed' | 'skipped' = 'passed'
  ): void {
    this.steps.push({
      index: this.stepIndex++,
      action,
      target,
      detail,
      status,
      timestamp: new Date().toISOString(),
    });
  }

  public async capture(page: Page, name: string, caption: string): Promise<void> {
    const safeName = name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `${safeName}.png`;
    const filePath = path.join(this.dir, fileName);
    await page.screenshot({ path: filePath, fullPage: false, timeout: 15000 });
    this.screenshots.push({
      name: safeName,
      fileName,
      filePath,
      mimeType: 'image/png',
      caption,
      capturedAt: new Date().toISOString(),
    });
    this.add('screenshot', fileName, caption, 'passed');
  }

  public async captureErrorCard(context: BrowserContext, name: string, caption: string, errorMessage: string): Promise<void> {
    const safeName = name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `${safeName}.png`;
    const filePath = path.join(this.dir, fileName);
    let errPage: Page | null = null;
    try {
      errPage = await context.newPage();
      await errPage.setContent(`<!DOCTYPE html>
        <html>
          <head><meta charset="utf-8" /></head>
          <body style="margin:0;font-family:ui-sans-serif,system-ui,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;height:100vh;">
            <div style="max-width:760px;background:#fff;border:1px solid #fecaca;border-radius:12px;padding:28px 32px;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
              <div style="display:inline-block;background:#fee2e2;color:#991b1b;font-size:12px;font-weight:700;padding:4px 10px;border-radius:4px;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:12px;">Navigation / Execution Error</div>
              <h1 style="margin:0 0 10px;font-size:20px;">${escapeHtml(caption)}</h1>
              <pre style="margin:0;padding:12px;background:#f1f5f9;border-radius:6px;font-size:12.5px;white-space:pre-wrap;word-break:break-word;color:#334155;">${escapeHtml(errorMessage)}</pre>
              <p style="margin:14px 0 0;font-size:12.5px;color:#64748b;">Captured by Playwright Chromium inside MakeMyTripBot.</p>
            </div>
          </body>
        </html>`);
      await errPage.screenshot({ path: filePath, fullPage: false, timeout: 10000 });
      this.screenshots.push({
        name: safeName,
        fileName,
        filePath,
        mimeType: 'image/png',
        caption,
        capturedAt: new Date().toISOString(),
      });
      this.add('screenshot', fileName, caption, 'failed');
    } catch {
      // ignore fallback screenshot failures
    } finally {
      if (errPage) {
        await errPage.close().catch(() => undefined);
      }
    }
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

interface BrowserSession {
  browser: Browser;
  isExternal: boolean;
  label: string;
}

export function validateCdpEndpoint(raw: string | undefined, allowRemote = false): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) {
      return undefined;
    }
    if (!allowRemote && !['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsed.hostname)) {
      return undefined;
    }
    return trimmed;
  } catch {
    return undefined;
  }
}

export function getCdpEndpoint(): string | undefined {
  return validateCdpEndpoint(process.env.PLAYWRIGHT_CDP_ENDPOINT, true);
}

async function launchBrowser(
  mode: RunMode,
  logger: RunLogger,
  overrideCdpEndpoint?: string
): Promise<BrowserSession> {
  const explicitCdp = validateCdpEndpoint(overrideCdpEndpoint, false);
  const envCdp = mode === 'live' ? getCdpEndpoint() : undefined;
  const cdpEndpoint = explicitCdp ?? envCdp;

  if (cdpEndpoint) {
    try {
      const browser = await chromium.connectOverCDP(cdpEndpoint, { timeout: 10000 });
      return {
        browser,
        isExternal: true,
        label: `Connected to Chrome extension / CDP relay (${cdpEndpoint})`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const hasLocalChromium = Boolean(findChromiumExecutable());
      if (!explicitCdp && hasLocalChromium) {
        logger.add(
          'configure',
          cdpEndpoint,
          `PLAYWRIGHT_CDP_ENDPOINT was unreachable from this server (${msg.split('\n')[0]}); falling back to built-in headless Chromium.`,
          'skipped'
        );
      } else {
        throw new Error(
          `Could not connect to Chrome extension / CDP endpoint at ${cdpEndpoint}. Run "npx playwriter session new" locally and click the Playwriter icon on a Chrome tab (${msg.split('\n')[0]}).`
        );
      }
    }
  }

  const executablePath = findChromiumExecutable();
  try {
    const browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    return {
      browser,
      isExternal: false,
      label: 'Launched real headless Chromium',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Executable doesn't exist") || msg.includes('Failed to launch')) {
      throw new Error(
        'Chromium is not installed in this runtime environment. To run Playwright tests and capture real screenshots, run the app locally after executing "npm run install:browser", set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, or set PLAYWRIGHT_CDP_ENDPOINT to your Playwriter Chrome extension relay (http://127.0.0.1:19988).'
      );
    }
    throw err;
  }
}

async function createContext(session: BrowserSession): Promise<BrowserContext> {
  if (session.isExternal) {
    const existing = session.browser.contexts()[0];
    if (existing) return existing;
  }
  return session.browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  });
}

async function tryRemoveFirstPopup(page: Page, logger: RunLogger): Promise<void> {
  try {
    const iframe = page.locator('#webklipper-publisher-widget-container-notification-frame');
    await iframe.waitFor({ state: 'attached', timeout: 5000 });
    const closeBtn = page
      .frameLocator('#webklipper-publisher-widget-container-notification-frame')
      .locator("xpath=//a[@class='close']");
    await closeBtn.click({ timeout: 4000 });
    logger.add('click', '#webklipper-publisher-widget-container-notification-frame -> //a[@class="close"]', 'Closed Webklipper notification popup inside iframe', 'passed');
  } catch {
    logger.add('wait', '#webklipper-publisher-widget-container-notification-frame', 'Notification iframe not present or already dismissed', 'skipped');
  }
}

async function tryDismissSecondPopup(page: Page, logger: RunLogger): Promise<void> {
  try {
    const closeModal = page.locator('[data-cy="closeModal"], .commonModal__close');
    if ((await closeModal.count()) > 0 && (await closeModal.first().isVisible())) {
      await closeModal.first().click({ timeout: 3000 });
      logger.add('click', '[data-cy="closeModal"], .commonModal__close', 'Closed login/promo modal overlay', 'passed');
      return;
    }
    const imageSlide = page.locator('.imageSlideContainer').first();
    if ((await imageSlide.count()) > 0) {
      await imageSlide.scrollIntoViewIfNeeded().catch(() => undefined);
      await imageSlide.click({ timeout: 3000, force: true });
      logger.add('click', '.imageSlideContainer', 'Clicked imageSlideContainer to dismiss popup', 'passed');
      return;
    }
    logger.add('wait', '.imageSlideContainer', 'Second popup not present', 'skipped');
  } catch {
    logger.add('wait', '.imageSlideContainer', 'Could not interact with second popup (skipped)', 'skipped');
  }
}

async function tryDismissThirdPopup(page: Page, logger: RunLogger): Promise<void> {
  try {
    const overlay = page.locator('.overlayBg').first();
    if ((await overlay.count()) > 0 && (await overlay.isVisible())) {
      await overlay.click({ timeout: 3000, force: true });
      logger.add('click', '.overlayBg', 'Dismissed results page overlay popup', 'passed');
      return;
    }
    logger.add('wait', '.overlayBg', 'Overlay popup not present on results page', 'skipped');
  } catch {
    logger.add('wait', '.overlayBg', 'Overlay dismissal skipped', 'skipped');
  }
}

export async function runPlaywrightBookingTest(
  inputs: BookingInputs,
  mode: RunMode,
  targetUrl: string,
  cdpEndpoint?: string
): Promise<TestReport> {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const folderName = nextFolderName();
  const reportDir = ensureReportsDir(folderName);
  const logger = new RunLogger(reportDir);

  let status: 'passed' | 'failed' = 'passed';
  let summary =
    mode === 'live'
      ? 'Playwright booking flow completed on live MakeMyTrip.'
      : 'Playwright booking flow completed on the local MakeMyTrip test mirror with real Chromium PNG screenshots.';

  let session: BrowserSession | null = null;
  let context: BrowserContext | null = null;
  let activePage: Page | null = null;
  let navigated = false;

  try {
    if (!inputs.origin || !inputs.destination) {
      throw new Error('Origin and destination are required.');
    }
    if (inputs.origin.toLowerCase() === inputs.destination.toLowerCase()) {
      throw new Error('Origin and destination must be different.');
    }

    session = await launchBrowser(mode, logger, cdpEndpoint);
    logger.add(
      'configure',
      session.isExternal ? 'chromium.connectOverCDP()' : 'chromium.launch()',
      `${session.label} (${mode} mode)`,
      'passed'
    );

    context = await createContext(session);
    activePage = await context.newPage();
    activePage.setDefaultTimeout(mode === 'live' ? 12000 : 8000);

    logger.add('navigate', targetUrl, `Navigating to ${targetUrl}`, 'passed');
    const resp = await activePage.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: mode === 'live' ? 20000 : 12000,
    });
    navigated = true;
    await activePage.waitForTimeout(mode === 'live' ? 2500 : 400);
    logger.add(
      'response',
      activePage.url(),
      `HTTP ${resp?.status() ?? 'unknown'} — "${await activePage.title()}"`,
      'passed'
    );

    // 1. Popups
    await tryRemoveFirstPopup(activePage, logger);
    await logger.capture(activePage, 'Remove_First_Popup', 'After dismissing initial notification popup');
    await tryDismissSecondPopup(activePage, logger);

    // 2. Origin (#fromCity)
    const fromInput = activePage.locator('#fromCity').first();
    await fromInput.click();
    await activePage.locator('#fromCity, input[placeholder="From"]').first().fill(inputs.origin);
    logger.add('send_keys', '#fromCity', `Entered origin "${inputs.origin}"`, 'passed');
    await activePage.waitForTimeout(300);
    const originOption = activePage.locator('#react-autowhatever-1-section-0-item-0').first();
    await originOption.click();
    logger.add('click', '#react-autowhatever-1-section-0-item-0', `Selected first autosuggestion for ${inputs.origin}`, 'passed');

    // 3. Destination (#toCity)
    const toInput = activePage.locator('#toCity').first();
    await toInput.click();
    await activePage.locator('#toCity, input[placeholder="To"]').first().fill(inputs.destination);
    logger.add('send_keys', '#toCity', `Entered destination "${inputs.destination}"`, 'passed');
    await activePage.waitForTimeout(300);
    const destOption = activePage.locator('#react-autowhatever-1-section-0-item-0').first();
    await destOption.click();
    logger.add('click', '#react-autowhatever-1-section-0-item-0', `Selected first autosuggestion for ${inputs.destination}`, 'passed');

    // 4. Departure date
    const dateTarget = activePage.locator(`[aria-label="${inputs.departure_date}"]`).first();
    await dateTarget.click();
    logger.add('click', `[aria-label="${inputs.departure_date}"]`, `Selected departure date "${inputs.departure_date}"`, 'passed');

    // 5. Search
    const searchBtn = activePage.locator("xpath=//a[text()='Search']").first();
    await searchBtn.hover();
    await logger.capture(activePage, 'Search_Flight', `Ready to search ${inputs.origin} → ${inputs.destination}`);
    await searchBtn.click();
    logger.add('click', "//a[text()='Search']", 'Clicked Search button', 'passed');
    await activePage.waitForTimeout(mode === 'live' ? 5000 : 500);

    // 6. Results & Book Now
    await tryDismissThirdPopup(activePage, logger);
    await activePage.evaluate(() => window.scrollBy(0, 200));
    const viewPricesBtn = activePage.locator("xpath=//span[contains(@class, 'appendRight8')]").first();
    await viewPricesBtn.click();
    logger.add('click', "//span[contains(@class, 'appendRight8')]", 'Expanded flight fare options', 'passed');
    await activePage.waitForTimeout(300);

    const bookNowBtn = activePage.locator("xpath=//button[text()='Book Now']").first();
    await logger.capture(activePage, 'Select_Flight', 'Selected flight fare on results page');

    // Handle Book Now opening a new tab
    const popupPromise = context.waitForEvent('page', { timeout: 6000 }).catch(() => null);
    await bookNowBtn.click();
    logger.add('click', "//button[text()='Book Now']", 'Clicked Book Now', 'passed');
    const newTab = await popupPromise;
    if (newTab) {
      await newTab.waitForLoadState('domcontentloaded');
      newTab.setDefaultTimeout(mode === 'live' ? 12000 : 8000);
      activePage = newTab;
      logger.add('switch_window', newTab.url(), 'Switched to newly opened booking review tab', 'passed');
    } else {
      await activePage.waitForTimeout(500);
    }

    // 7. Insurance opt-out
    const riskSpan = activePage.locator("xpath=//span[contains(text(), 'I will risk my trip')]").first();
    await riskSpan.scrollIntoViewIfNeeded();
    await riskSpan.click();
    logger.add('click', "//span[contains(text(), 'I will risk my trip')]", 'Selected insurance opt-out', 'passed');

    // 8. Traveller details
    const addAdultBtn = activePage.locator("xpath=//button[text()='+ ADD NEW ADULT']").first();
    await addAdultBtn.scrollIntoViewIfNeeded();
    await addAdultBtn.click();
    logger.add('click', "//button[text()='+ ADD NEW ADULT']", 'Opened traveller form', 'passed');

    await activePage.locator('input[placeholder="Last Name"]').first().fill(inputs.last_name);
    logger.add('send_keys', 'input[placeholder="Last Name"]', `Entered last name "${inputs.last_name}"`, 'passed');

    await activePage.locator('input[placeholder="First & Middle Name"]').first().fill(inputs.first_name);
    logger.add('send_keys', 'input[placeholder="First & Middle Name"]', `Entered first name "${inputs.first_name}"`, 'passed');

    const genderSelector = inputs.gender === 'male' ? 'input[value="MALE"]' : 'input[value="FEMALE"]';
    await activePage.locator(genderSelector).first().click();
    logger.add('click', genderSelector, `Selected gender: ${inputs.gender.toUpperCase()}`, 'passed');

    await activePage.locator('input[placeholder="Mobile No"]').first().fill(inputs.phone_number);
    logger.add('send_keys', 'input[placeholder="Mobile No"]', `Entered phone number "${inputs.phone_number}"`, 'passed');

    await activePage.locator('input[placeholder="Email"]').first().fill(inputs.email);
    logger.add('send_keys', 'input[placeholder="Email"]', `Entered email "${inputs.email}"`, 'passed');

    const pincodeInput = activePage.locator('input[placeholder="Your Pincode"]').first();
    await pincodeInput.fill(inputs.pincode);
    logger.add('send_keys', 'input[placeholder="Your Pincode"]', `Entered pincode "${inputs.pincode}"`, 'passed');

    const stateInput = activePage.locator('#dt_state_gst_info').first();
    await stateInput.dblclick();
    logger.add('double_click', '#dt_state_gst_info', 'Opened GST billing state dropdown', 'passed');

    const stateOption = activePage
      .locator('.dropdownListWpr .dropdownListWpr__liItem')
      .filter({ hasText: inputs.state })
      .first();
    await stateOption.scrollIntoViewIfNeeded();
    await stateOption.click();
    logger.add('click', `.dropdownListWpr__liItem (${inputs.state})`, `Selected billing state "${inputs.state}"`, 'passed');

    await activePage
      .locator("xpath=//p[contains(text(), 'Confirm and save billing details to your profile')]")
      .first()
      .click();
    logger.add('click', '//p[contains(text(), "Confirm and save billing details...")]', 'Confirmed billing details checkbox', 'passed');

    // 9. Continue -> Confirmation modal
    await activePage.locator("xpath=//button[text()='Continue']").locator('visible=true').first().click();
    logger.add('click', "//button[text()='Continue']", 'Submitted traveller details', 'passed');
    await activePage.waitForTimeout(300);

    await logger.capture(activePage, 'Confirm_Details', 'Review & confirm traveller details modal');
    await activePage
      .locator('div.detailsPopupFooter button.buttonPrimary.buttonBig.fontSize14')
      .first()
      .click();
    logger.add('click', 'div.detailsPopupFooter button.buttonPrimary', 'Confirmed traveller details', 'passed');

    // 10. Seats & Add-ons
    await activePage
      .locator('div.seatBookingOverlayOuter button.buttonPrimary.buttonBig.fontSize12')
      .first()
      .click();
    logger.add('click', 'div.seatBookingOverlayOuter button.buttonPrimary', 'Proceeded past seat selection overlay', 'passed');

    await activePage.locator("xpath=//button[text()='Continue']").locator('visible=true').first().click();
    logger.add('click', "//button[text()='Continue']", 'Completed add-ons step 2', 'passed');
    await activePage.waitForTimeout(200);

    await activePage.locator("xpath=//button[text()='Continue']").locator('visible=true').first().click();
    logger.add('click', "//button[text()='Continue']", 'Completed add-ons step 3', 'passed');
    await activePage.waitForTimeout(200);

    await activePage
      .locator('#ACKNOWLEDGE_SECTION button.buttonPrimary.extraPadBtn.fontSize16')
      .first()
      .click();
    logger.add('click', '#ACKNOWLEDGE_SECTION button.buttonPrimary', 'Clicked Proceed to Pay', 'passed');
    await activePage.waitForTimeout(400);

    await logger.capture(activePage, 'Payment_Gateway', 'Reached payment gateway view');
  } catch (err) {
    status = 'failed';
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isAkamaiBlock =
      rawMsg.includes('ERR_HTTP2_PROTOCOL_ERROR') || rawMsg.includes('Timeout') && mode === 'live';

    summary = isAkamaiBlock
      ? `Live MakeMyTrip blocked or dropped the headless Chromium connection from this server IP (${rawMsg.split('\n')[0]}). Run locally from a residential IP for live booking, or use Test Mirror mode to verify the full Playwright flow and PNG screenshots.`
      : rawMsg.split('\n')[0];

    logger.add('error', targetUrl, summary, 'failed');

    if (activePage) {
      if (navigated && !isAkamaiBlock) {
        await logger.capture(activePage, 'Error_State', `Failure state: ${summary}`).catch(() => undefined);
      } else if (context) {
        await logger.captureErrorCard(context, 'Error_State', `Could not complete run on ${targetUrl}`, summary);
      }
    }
  } finally {
    if (activePage && navigated) {
      await logger
        .capture(activePage, `${Math.floor(Date.now() / 1000)}`, `Teardown screenshot (${status.toUpperCase()})`)
        .catch(() => undefined);
    }
    if (session?.isExternal && activePage) {
      await activePage.close().catch(() => undefined);
    }
    if (session) {
      await session.browser.close().catch(() => undefined);
      logger.add(
        'quit',
        session.isExternal ? 'cdp.disconnect()' : 'browser.close()',
        session.isExternal ? 'Disconnected from Chrome extension / CDP session' : 'Closed Playwright Chromium session',
        'passed'
      );
    }
  }

  const finishedMs = Date.now();
  return saveReport({
    id: randomUUID(),
    suite: 'booking',
    mode,
    targetUrl,
    testClass: 'TestFlightBooking',
    folderName,
    status,
    summary,
    startedAt,
    finishedAt: new Date(finishedMs).toISOString(),
    durationMs: finishedMs - startedMs,
    steps: logger.steps,
    screenshots: logger.screenshots,
  });
}

export async function runPlaywrightLoginTest(
  mode: RunMode,
  targetUrl: string,
  cdpEndpoint?: string
): Promise<TestReport> {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const folderName = nextFolderName();
  const reportDir = ensureReportsDir(folderName);
  const logger = new RunLogger(reportDir);

  const username = process.env.MAKEMYTRIP_USERNAME?.trim();
  const password = process.env.MAKEMYTRIP_PASSWORD?.trim();

  let status: 'passed' | 'failed' = 'passed';
  let summary =
    mode === 'live'
      ? 'Playwright login flow completed on live MakeMyTrip.'
      : 'Playwright login flow completed on the local test mirror with real Chromium PNG screenshots.';

  let session: BrowserSession | null = null;
  let context: BrowserContext | null = null;
  let activePage: Page | null = null;
  let navigated = false;

  try {
    session = await launchBrowser(mode, logger, cdpEndpoint);
    logger.add(
      'configure',
      session.isExternal ? 'chromium.connectOverCDP()' : 'chromium.launch()',
      `${session.label} (${mode} mode)`,
      'passed'
    );

    context = await createContext(session);
    activePage = await context.newPage();
    activePage.setDefaultTimeout(mode === 'live' ? 12000 : 8000);

    logger.add('navigate', targetUrl, `Navigating to ${targetUrl}`, 'passed');
    const resp = await activePage.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: mode === 'live' ? 20000 : 12000,
    });
    navigated = true;
    await activePage.waitForTimeout(mode === 'live' ? 2500 : 400);
    logger.add('response', activePage.url(), `HTTP ${resp?.status() ?? 'unknown'}`, 'passed');

    await logger.capture(activePage, 'step1', 'Initial homepage load');
    await tryRemoveFirstPopup(activePage, logger);
    await logger.capture(activePage, 'step2', 'After closing notification popup');

    const popupPromise = context.waitForEvent('page', { timeout: 6000 }).catch(() => null);
    await activePage.locator('.g_id_signin').first().click();
    logger.add('click', '.g_id_signin', 'Clicked Google Sign-In trigger', 'passed');

    const popupPage = await popupPromise;
    if (popupPage) {
      await popupPage.waitForLoadState('domcontentloaded');
      activePage = popupPage;
      logger.add('switch_window', popupPage.url(), 'Switched to login popup window', 'passed');
    }
    await logger.capture(activePage, 'step3', 'Opened login popup');

    if (!username || !password) {
      if (mode === 'sandbox') {
        throw new Error(
          'Missing MAKEMYTRIP_USERNAME or MAKEMYTRIP_PASSWORD in .env. Set them to run the login form submission step.'
        );
      }
      throw new Error(
        'Missing MAKEMYTRIP_USERNAME or MAKEMYTRIP_PASSWORD environment variables (hardcoded credentials were removed).'
      );
    }

    await activePage.locator('#identifierId').first().fill(username);
    logger.add('send_keys', '#identifierId', 'Entered email from MAKEMYTRIP_USERNAME', 'passed');
    await logger.capture(activePage, 'step4', 'Filled email field');
    await activePage.locator('#identifierNext').first().click();
    logger.add('click', '#identifierNext', 'Clicked Next after email', 'passed');

    await activePage.locator('input[name="Passwd"]').first().fill(password);
    logger.add('send_keys', 'input[name="Passwd"]', 'Entered password from MAKEMYTRIP_PASSWORD (masked)', 'passed');
    await logger.capture(activePage, 'step5', 'Filled password field (masked)');
    await activePage.locator('#passwordNext').first().click();
    logger.add('click', '#passwordNext', 'Submitted login form', 'passed');

    await activePage.locator('#success_element_id').waitFor({ state: 'visible', timeout: 8000 });
    logger.add('wait', '#success_element_id', 'Verified login success element', 'passed');
  } catch (err) {
    status = 'failed';
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isAkamaiBlock =
      rawMsg.includes('ERR_HTTP2_PROTOCOL_ERROR') || rawMsg.includes('Timeout') && mode === 'live';

    summary = isAkamaiBlock
      ? `Live MakeMyTrip blocked or dropped the headless Chromium connection from this server IP (${rawMsg.split('\n')[0]}).`
      : rawMsg.split('\n')[0];

    logger.add('error', targetUrl, summary, 'failed');
    if (activePage) {
      if (navigated && !isAkamaiBlock) {
        await logger.capture(activePage, 'Error_State', `Failure state: ${summary}`).catch(() => undefined);
      } else if (context) {
        await logger.captureErrorCard(context, 'Error_State', `Could not complete login on ${targetUrl}`, summary);
      }
    }
  } finally {
    if (activePage && navigated) {
      await logger
        .capture(activePage, `${Math.floor(Date.now() / 1000)}`, `Teardown screenshot (${status.toUpperCase()})`)
        .catch(() => undefined);
    }
    if (session?.isExternal && activePage) {
      await activePage.close().catch(() => undefined);
    }
    if (session) {
      await session.browser.close().catch(() => undefined);
      logger.add(
        'quit',
        session.isExternal ? 'cdp.disconnect()' : 'browser.close()',
        session.isExternal ? 'Disconnected from Chrome extension / CDP session' : 'Closed Playwright Chromium session',
        'passed'
      );
    }
  }

  const finishedMs = Date.now();
  return saveReport({
    id: randomUUID(),
    suite: 'login',
    mode,
    targetUrl,
    testClass: 'TestLoginWithSecondGoogleAccount',
    folderName,
    status,
    summary,
    startedAt,
    finishedAt: new Date(finishedMs).toISOString(),
    durationMs: finishedMs - startedMs,
    steps: logger.steps,
    screenshots: logger.screenshots,
  });
}
