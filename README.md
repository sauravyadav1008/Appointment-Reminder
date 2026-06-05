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

2. Configure environment variables (optional for real messaging):

   - `TWILIO_ACCOUNT_SID`
   - `TWILIO_AUTH_TOKEN`
   - `TWILIO_WHATSAPP_FROM`
   - `TWILIO_SMS_FROM`

   Example `.env` values:

   ```text
   TWILIO_ACCOUNT_SID=ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
   TWILIO_AUTH_TOKEN=your_auth_token
   TWILIO_WHATSAPP_FROM=whatsapp:+14155238886
   TWILIO_SMS_FROM=+1234567890
   ```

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
