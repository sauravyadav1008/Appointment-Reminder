# WhatsApp Appointment Reminder

A small appointment reminder system built with Node.js, Express, SQLite, and Twilio. It stores appointments in a local database, shows a live dashboard, sends confirmation messages, and can automatically send reminders for appointments within one hour.

## Features

- Web form to collect customer name, phone number, and appointment time
- Saves appointments to a SQLite database
- Live dashboard reading directly from the database
- Confirmation message logic using Twilio WhatsApp or SMS
- Reminder scheduler checks for appointments within one hour

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Configure environment variables (optional — without them, sends are simulated):

   Copy `.env.example` to `.env` and fill it in. The app loads `.env` automatically
   via `dotenv`.

   ```text
   TWILIO_ACCOUNT_SID=ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
   TWILIO_AUTH_TOKEN=your_auth_token
   TWILIO_WHATSAPP_FROM=+14155238886
   TWILIO_SMS_FROM=+1234567890
   ```

   Note: `TWILIO_WHATSAPP_FROM` is the plain number — do **not** add a `whatsapp:`
   prefix, the code adds it.

3. Start the server:

   ```bash
   npm start
   ```

4. Open the app in your browser:

   ```text
   http://localhost:3000
   ```

## Notes

- If Twilio credentials are not provided, the server will simulate message sends and log them to the console.
- The app stores appointment records in `appointments.sqlite3`.
- The front-end reloads appointment data every 15 seconds for a live dashboard.

## How it works

- The browser sends appointment submissions to `POST /api/appointments`.
- The server saves data to SQLite and sends a confirmation message.
- A periodic scheduler runs every minute and sends reminders for appointments within the next hour.

## Choosing a messaging provider

`sendMessage()` picks a provider in this order: **WhatsApp Cloud API → Twilio → simulation**.
Set the env vars for whichever you want; with none set, sends are simulated and logged.

### Option A — WhatsApp Cloud API (Meta)

1. [developers.facebook.com](https://developers.facebook.com) → create an app → add the **WhatsApp** product.
2. From **WhatsApp → API Setup**, copy the temporary **access token** and the
   **Phone number ID**; add your test phone under **recipients** (free test number
   delivers to up to 5 verified numbers).
3. Set `WHATSAPP_CLOUD_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` in `.env`, then `npm start`.

Note: WhatsApp allows free-form text only inside the 24-hour customer-service window.
For the test, send any message *to* the test number first to open that window; outside
it, a business must use a pre-approved template.

### Option B — Twilio Sandbox

1. Sign up at [twilio.com/try-twilio](https://www.twilio.com/try-twilio) and copy your
   **Account SID** and **Auth Token** into `.env`.
2. In the Console: **Messaging → Try it out → Send a WhatsApp message**. Note the
   sandbox number (e.g. `+14155238886`) and set it as `TWILIO_WHATSAPP_FROM`.
3. From the phone you'll test with, send the shown `join <code>` to that sandbox
   number on WhatsApp. (Sandbox only delivers to numbers that have joined.)
4. `npm start`, submit the form with that phone number, and the confirmation arrives.

Phone numbers are normalized to E.164 (`+19155551234`). A bare 10-digit number is
treated as US (`+1`); set `DEFAULT_COUNTRY_CODE` to change that, or type a full
`+<country>...` number in the form.

## Deploy it live (Render)

This app is a long-running Node server with a `setInterval` reminder scheduler, so it
needs an always-on host (not plain serverless). A `render.yaml` blueprint is included:

1. Push the repo to GitHub.
2. On [render.com](https://render.com): **New → Blueprint** → select the repo.
3. Paste the `TWILIO_*` values when prompted; Render builds and gives you a public URL.

The free plan's filesystem is **ephemeral** — the SQLite file resets on each
deploy/restart (the dashboard still reads live during a session). For data that
survives restarts, follow the comments in `render.yaml` to attach a persistent disk
(paid) and set `DATABASE_PATH`, or swap SQLite for a hosted database.
