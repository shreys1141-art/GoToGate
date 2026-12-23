# MakeMyTripBot

Automated flight booking and login test runner modeled after `Shrey995/MakeMyTripBot`, migrated from Python Selenium to Node.js, TypeScript, and Express.

## Features
- **Booking suite (`TestFlightBooking`)**: simulates Webklipper & overlay popup dismissal, origin/destination autosuggestion (`#fromCity`, `#toCity`), departure date selection, fare expansion, Book Now tab switch, insurance opt-out, traveller/GST billing form entry, confirmation modal, seat/add-on steps, and reaching the payment gateway with step screenshots (`Remove_First_Popup`, `Search_Flight`, `Select_Flight`, `Confirm_Details`, `Payment_Gateway`).
- **Login suite (`TestLoginWithSecondGoogleAccount`)**: simulates notification iframe dismissal and Google Sign-In popup authentication reading credentials from environment variables (`MAKEMYTRIP_USERNAME`, `MAKEMYTRIP_PASSWORD`).
- **Web Runner UI**: edit flight and traveller inputs, execute individual or combined test suites, and inspect step logs and generated SVG screenshot previews.

## Setup
```bash
npm install
cp .env.example .env
npm run dev
```
The server runs on `http://0.0.0.0:3000`.