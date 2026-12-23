import { ScreenshotArtifact, TestStepLog } from './types.js';

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/**
 * Simulated Selenium WebDriver replacing webdriver.Chrome + webdriver-manager,
 * which cannot run inside the Node.js 22-slim container.
 */
export class MockWebDriver {
  public currentUrl = 'about:blank';
  public windowHandles: string[] = ['window-main'];
  public activeWindow = 'window-main';
  public activeFrame = 'default';
  public scrollY = 0;
  public readonly steps: TestStepLog[] = [];
  public readonly screenshots: ScreenshotArtifact[] = [];

  private stepCounter = 1;

  public get(url: string): void {
    this.currentUrl = url;
    this.record('navigate', url, `Simulated Chrome navigation to ${url}`, 'passed');
  }

  public implicitlyWait(seconds: number): void {
    this.record('configure', 'implicitly_wait', `Set implicit wait to ${seconds}s`, 'passed');
  }

  public maximizeWindow(): void {
    this.record('configure', 'maximize_window', 'Simulated maximized browser window (1440x900)', 'passed');
  }

  public switchToFrame(frameId: string): void {
    this.activeFrame = frameId;
    this.record('switch_frame', frameId, `Switched into iframe #${frameId}`, 'passed');
  }

  public switchToDefaultContent(): void {
    this.activeFrame = 'default';
    this.record('switch_frame', 'default_content', 'Switched back to default document content', 'passed');
  }

  public sendKeys(selector: string, value: string, masked = false): void {
    const displayValue = masked ? '********' : value;
    this.record('send_keys', selector, `Entered "${displayValue}"`, 'passed');
  }

  public clear(selector: string): void {
    this.record('clear', selector, `Cleared existing input value`, 'passed');
  }

  public click(selector: string, description: string): void {
    this.record('click', selector, description, 'passed');
  }

  public doubleClick(selector: string, description: string): void {
    this.record('double_click', selector, description, 'passed');
  }

  public moveToElement(selector: string, description: string): void {
    this.record('hover', selector, description, 'passed');
  }

  public scrollTo(y: number): void {
    this.scrollY = y;
    this.record('scroll', `window.scrollTo(0, ${y})`, `Scrolled viewport to y=${y}`, 'passed');
  }

  public scrollBy(deltaY: number): void {
    this.scrollY = Math.max(0, this.scrollY + deltaY);
    this.record('scroll', `window.scrollBy(0, ${deltaY})`, `Scrolled viewport to y=${this.scrollY}`, 'passed');
  }

  public scrollIntoView(selector: string): void {
    this.record('scroll', selector, `Scrolled element into view`, 'passed');
  }

  public openAndSwitchToWindow(url: string, prefix = 'tab'): void {
    const handle = `${prefix}-${this.windowHandles.length}`;
    this.windowHandles.push(handle);
    this.activeWindow = handle;
    this.currentUrl = url;
    this.record('switch_window', handle, `Switched focus to ${prefix} (${url})`, 'passed');
  }

  public switchToMainWindow(): void {
    this.activeWindow = this.windowHandles[0] ?? 'window-main';
    this.currentUrl = process.env.MAKEMYTRIP_BASE_URL || 'https://www.makemytrip.com/';
    this.record('switch_window', this.activeWindow, 'Switched focus back to main window', 'passed');
  }

  public waitNote(selector: string, detail: string, status: 'passed' | 'failed' | 'skipped' = 'passed'): void {
    this.record('wait', selector, detail, status);
  }

  public takeScreenshot(name: string, subtitleLines: string[]): void {
    const safeName = name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `${safeName}.png`;
    const capturedAt = new Date().toISOString();

    const lineNodes = subtitleLines
      .slice(0, 6)
      .map((line, i) => {
        const y = 136 + i * 26;
        return `<text x="36" y="${y}" fill="#2b3440" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13">${escapeXml(line)}</text>`;
      })
      .join('');

    const svgContent = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="760" height="330" viewBox="0 0 760 330">',
      '<rect width="760" height="330" fill="#f4f6f8" stroke="#cfd8e3" stroke-width="2" rx="8"/>',
      '<rect x="0" y="0" width="760" height="44" fill="#0f2942" rx="8"/>',
      '<rect x="0" y="32" width="760" height="12" fill="#0f2942"/>',
      '<circle cx="22" cy="22" r="5" fill="#ef4444"/>',
      '<circle cx="38" cy="22" r="5" fill="#f59e0b"/>',
      '<circle cx="54" cy="22" r="5" fill="#22c55e"/>',
      `<text x="76" y="27" fill="#e2e8f0" font-family="ui-sans-serif, system-ui, sans-serif" font-size="13">${escapeXml(this.currentUrl)}</text>`,
      `<text x="36" y="84" fill="#0f172a" font-family="ui-sans-serif, system-ui, sans-serif" font-size="18" font-weight="600">Simulated Screenshot: ${escapeXml(fileName)}</text>`,
      `<text x="36" y="106" fill="#64748b" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12">Window: ${escapeXml(this.activeWindow)} | Frame: ${escapeXml(this.activeFrame)} | Scroll Y: ${this.scrollY}</text>`,
      '<line x1="36" y1="118" x2="724" y2="118" stroke="#cbd5e1" stroke-width="1"/>',
      lineNodes,
      '<rect x="36" y="286" width="688" height="24" fill="#e2e8f0" rx="4"/>',
      '<text x="48" y="302" fill="#475569" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11">Simulated WebDriver artifact (headless Chrome/Selenium is unavailable in Node.js 22-slim).</text>',
      '</svg>',
    ].join('');

    this.screenshots.push({
      name: safeName,
      fileName,
      capturedAt,
      svgContent,
    });
    this.record('screenshot', fileName, `Saved simulated screenshot ${fileName}`, 'passed');
  }

  public quit(): void {
    this.record('quit', 'driver.quit()', 'Closed simulated WebDriver session', 'passed');
  }

  private record(
    action: string,
    target: string,
    detail: string,
    status: 'passed' | 'failed' | 'skipped'
  ): void {
    this.steps.push({
      index: this.stepCounter++,
      action,
      target,
      detail,
      status,
      timestamp: new Date().toISOString(),
    });
  }
}

/**
 * Port of src/makemytrip.py (`MakeMyTrip` class navigating to https://www.makemytrip.com/).
 */
export class MakeMyTrip {
  public readonly baseUrl: string;
  private readonly driver: MockWebDriver;

  constructor(driver: MockWebDriver, baseUrl?: string) {
    this.driver = driver;
    this.baseUrl = baseUrl || process.env.MAKEMYTRIP_BASE_URL || 'https://www.makemytrip.com/';
  }

  public navigateToWebsite(): void {
    this.driver.get(this.baseUrl);
  }
}
