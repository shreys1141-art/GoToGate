import { randomUUID } from 'node:crypto';
import { MakeMyTrip, MockWebDriver } from './makemytrip.js';
import { nextFolderName, saveReport } from './store.js';
import { BookingInputs, TestReport } from './types.js';

function removeFirstPopup(driver: MockWebDriver): void {
  driver.waitNote(
    '#webklipper-publisher-widget-container-notification-frame',
    'Waited for notification iframe'
  );
  driver.switchToFrame('webklipper-publisher-widget-container-notification-frame');
  driver.click("//a[@class='close']", 'Closed first promotional notification popup');
  driver.switchToDefaultContent();
}

function removeSecondPopup(driver: MockWebDriver): void {
  driver.scrollIntoView('.imageSlideContainer');
  driver.click('.imageSlideContainer', 'Dismissed second popup by clicking imageSlideContainer');
}

function removeThirdPopup(driver: MockWebDriver): void {
  driver.scrollIntoView('.overlayBg');
  driver.click('.overlayBg', 'Dismissed results overlay popup');
}

function selectDepartureDate(driver: MockWebDriver, departureDate: string): boolean {
  if (!departureDate) {
    driver.waitNote('[aria-label^="Sun "]', 'Departure date is empty', 'failed');
    return false;
  }
  driver.waitNote('[aria-label^="Sun "]', `Scanning date picker elements for "${departureDate}"`);
  driver.click(`[aria-label="${departureDate}"]`, `Selected departure date: ${departureDate}`);
  return true;
}

/**
 * Port of Shrey995/MakeMyTripBot test/test_booking.py (`TestFlightBooking`).
 */
export function runFlightBookingTest(inputs: BookingInputs): TestReport {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const folderName = nextFolderName();
  const driver = new MockWebDriver();
  const site = new MakeMyTrip(driver);

  let status: 'passed' | 'failed' = 'passed';
  let summary = 'Simulated MakeMyTrip flight booking flow reached the payment gateway.';

  try {
    driver.implicitlyWait(10);
    driver.maximizeWindow();
    site.navigateToWebsite();

    // Popups
    removeFirstPopup(driver);
    driver.takeScreenshot('Remove_First_Popup', [
      'Dismissed Webklipper notification iframe',
      `Route configured: ${inputs.origin} -> ${inputs.destination}`,
      `Departure date: ${inputs.departure_date}`,
    ]);
    removeSecondPopup(driver);

    if (!inputs.origin || !inputs.destination) {
      throw new Error('Origin and destination are required.');
    }
    if (inputs.origin.toLowerCase() === inputs.destination.toLowerCase()) {
      throw new Error('Origin and destination must be different.');
    }

    // Origin
    driver.sendKeys('#fromCity', inputs.origin);
    driver.click(
      '#react-autowhatever-1-section-0-item-0',
      `Selected first autosuggestion for origin "${inputs.origin}"`
    );

    // Destination
    driver.sendKeys('#toCity', inputs.destination);
    driver.click(
      '#react-autowhatever-1-section-0-item-0',
      `Selected first autosuggestion for destination "${inputs.destination}"`
    );

    // Departure date
    if (!selectDepartureDate(driver, inputs.departure_date)) {
      throw new Error(`Departure date '${inputs.departure_date}' not found in the date picker`);
    }

    // Search flights
    driver.moveToElement("//a[text()='Search']", 'Moved pointer to Search button');
    driver.takeScreenshot('Search_Flight', [
      `Origin (#fromCity): ${inputs.origin}`,
      `Destination (#toCity): ${inputs.destination}`,
      `Departure: ${inputs.departure_date}`,
      "Next action: Click //a[text()='Search']",
    ]);
    driver.click("//a[text()='Search']", 'Clicked Search button');

    // Results page
    removeThirdPopup(driver);
    driver.scrollBy(200);
    driver.click("//span[contains(@class, 'appendRight8')]", 'Clicked View Prices button');
    driver.scrollBy(200);
    driver.takeScreenshot('Select_Flight', [
      `Results loaded for ${inputs.origin} -> ${inputs.destination}`,
      'Expanded fare options',
      "Next action: Click //button[text()='Book Now']",
    ]);
    driver.click("//button[text()='Book Now']", 'Clicked Book Now button');

    // Review tab
    driver.openAndSwitchToWindow('https://www.makemytrip.com/flight/reviewDetails/', 'booking-tab');
    driver.scrollTo(0);
    driver.click(
      "//span[contains(text(), 'I will risk my trip')]",
      'Selected travel insurance opt-out ("I will risk my trip")'
    );

    // Traveller form validation
    if (!inputs.first_name || !inputs.last_name || !inputs.phone_number || !inputs.email) {
      throw new Error('Traveller name, phone number, and email are required.');
    }

    driver.click("//button[text()='+ ADD NEW ADULT']", 'Clicked "+ ADD NEW ADULT"');
    driver.scrollBy(200);
    driver.sendKeys('input[placeholder="Last Name"]', inputs.last_name);
    driver.sendKeys('input[placeholder="First & Middle Name"]', inputs.first_name);
    const genderSelector =
      inputs.gender === 'male' ? 'input[value="MALE"]' : 'input[value="FEMALE"]';
    driver.click(genderSelector, `Selected gender: ${inputs.gender.toUpperCase()}`);

    // Contact & GST state
    driver.scrollBy(200);
    driver.sendKeys('input[placeholder="Mobile No"]', inputs.phone_number);
    driver.sendKeys('input[placeholder="Email"]', inputs.email);
    driver.clear('input[placeholder="Your Pincode"]');
    driver.sendKeys('input[placeholder="Your Pincode"]', inputs.pincode);

    driver.doubleClick('#dt_state_gst_info', 'Double-clicked state dropdown (#dt_state_gst_info)');
    driver.waitNote(
      '//*[@class="dropdownListWpr"]',
      `Scrolled .dropdownListWpr__liItem options and selected "${inputs.state}"`
    );
    driver.click(
      `//li[contains(@class,'dropdownListWpr__liItem') and contains(.,'${inputs.state}')]`,
      `Selected state: ${inputs.state}`
    );

    driver.click(
      "//p[contains(text(), 'Confirm and save billing details to your profile')]",
      'Checked confirm and save billing details'
    );
    driver.click('//button[text()="Continue"]', 'Clicked Continue (traveller details)');

    // Confirmation overlay
    driver.takeScreenshot('Confirm_Details', [
      `Traveller: ${inputs.first_name} ${inputs.last_name} (${inputs.gender.toUpperCase()})`,
      `Contact: ${inputs.email} | ${inputs.phone_number}`,
      `Billing: ${inputs.state} - ${inputs.pincode}`,
      'Next action: Confirm overlay details & proceed to seats/add-ons',
    ]);
    driver.click(
      'div.detailsPopupFooter button.buttonPrimary.buttonBig.fontSize14',
      'Confirmed traveller details in modal'
    );

    // Seat & add-on steps
    driver.click(
      'div.seatBookingOverlayOuter button.lato-black.button.buttonPrimary.buttonBig.fontSize12',
      'Proceeded past seat booking overlay'
    );
    driver.click('//button[text()="Continue"]', 'Clicked Continue (add-ons step 2)');
    driver.click('//button[text()="Continue"]', 'Clicked Continue (add-ons step 3)');
    driver.click(
      'div#ACKNOWLEDGE_SECTION button.lato-black.button.buttonPrimary.extraPadBtn.fontSize16',
      'Clicked final Proceed to Pay button'
    );

    driver.openAndSwitchToWindow('https://www.makemytrip.com/payment/', 'payment-page');
    driver.takeScreenshot('Payment_Gateway', [
      `Booking ready for ${inputs.origin} -> ${inputs.destination}`,
      `Departure: ${inputs.departure_date}`,
      `Traveller: ${inputs.first_name} ${inputs.last_name}`,
      'Status: Reached simulated payment gateway',
    ]);
  } catch (err) {
    status = 'failed';
    summary = err instanceof Error ? err.message : 'An error occurred during flight booking.';
    driver.waitNote('TestFlightBooking', summary, 'failed');
  } finally {
    driver.takeScreenshot(`${Math.floor(Date.now() / 1000)}`, [
      `Teardown screenshot (${folderName})`,
      `Status: ${status.toUpperCase()}`,
      `Summary: ${summary}`,
    ]);
    driver.quit();
  }

  const finishedMs = Date.now();
  return saveReport({
    id: randomUUID(),
    suite: 'booking',
    testClass: 'TestFlightBooking',
    folderName,
    status,
    summary,
    startedAt,
    finishedAt: new Date(finishedMs).toISOString(),
    durationMs: finishedMs - startedMs,
    steps: driver.steps,
    screenshots: driver.screenshots,
  });
}

/**
 * Port of Shrey995/MakeMyTripBot test/test_login.py (`TestLoginWithSecondGoogleAccount`).
 * Reads optional credentials from environment variables only (never hardcoded).
 */
export function runGoogleLoginTest(): TestReport {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const folderName = nextFolderName();
  const driver = new MockWebDriver();
  const site = new MakeMyTrip(driver);

  const username = process.env.MAKEMYTRIP_USERNAME?.trim();
  const password = process.env.MAKEMYTRIP_PASSWORD?.trim();

  let status: 'passed' | 'failed' = 'passed';
  let summary = 'Simulated MakeMyTrip Google login flow completed.';

  try {
    driver.implicitlyWait(10);
    driver.maximizeWindow();
    site.navigateToWebsite();

    driver.takeScreenshot('step1', [
      'Loaded MakeMyTrip homepage',
      'Next action: Close Webklipper notification iframe',
    ]);

    removeFirstPopup(driver);
    driver.takeScreenshot('step2', [
      'Closed notification popup inside iframe',
      'Next action: Click .g_id_signin',
    ]);

    driver.click('.g_id_signin', 'Clicked Google Sign-In button');
    driver.openAndSwitchToWindow('https://accounts.google.com/o/oauth2/auth', 'oauth-popup');

    driver.takeScreenshot('step3', [
      'Switched to Google login popup window',
      'Reading credentials from MAKEMYTRIP_USERNAME / MAKEMYTRIP_PASSWORD env vars',
    ]);

    if (!username || !password) {
      throw new Error(
        'Missing MAKEMYTRIP_USERNAME or MAKEMYTRIP_PASSWORD environment variables (no hardcoded credentials are stored).'
      );
    }

    driver.sendKeys('#identifierId', username);
    driver.takeScreenshot('step4', [
      'Filled Google email field (#identifierId)',
      'Next action: Click #identifierNext',
    ]);
    driver.click('#identifierNext', 'Clicked Next after email');

    driver.waitNote('input[name="Passwd"]', 'Password field became visible');
    driver.sendKeys('input[name="Passwd"]', password, true);
    driver.takeScreenshot('step5', [
      'Filled Google password field (masked)',
      'Next action: Click #passwordNext',
    ]);
    driver.click('#passwordNext', 'Clicked Next to submit login');

    driver.waitNote('#success_element_id', 'Verified simulated login success element');
    driver.switchToMainWindow();
  } catch (err) {
    status = 'failed';
    summary = err instanceof Error ? err.message : 'An error occurred while logging in.';
    driver.waitNote('TestLoginWithSecondGoogleAccount', summary, 'failed');
  } finally {
    driver.takeScreenshot(`${Math.floor(Date.now() / 1000)}`, [
      `Teardown screenshot (${folderName})`,
      `Status: ${status.toUpperCase()}`,
      `Summary: ${summary}`,
    ]);
    driver.quit();
  }

  const finishedMs = Date.now();
  return saveReport({
    id: randomUUID(),
    suite: 'login',
    testClass: 'TestLoginWithSecondGoogleAccount',
    folderName,
    status,
    summary,
    startedAt,
    finishedAt: new Date(finishedMs).toISOString(),
    durationMs: finishedMs - startedMs,
    steps: driver.steps,
    screenshots: driver.screenshots,
  });
}
