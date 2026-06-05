# Notes

## What it does
You fill in a form with a customer name, phone number and appointment time. It saves
the appointment to a database, sends a WhatsApp confirmation, and shows all the
appointments in a live list. If an appointment is within the next hour, it also sends
a reminder.

## Tools I used
- Node.js with Express for the server and the API
- SQLite for the database
- Twilio for sending the WhatsApp messages
- Plain HTML, CSS and JavaScript for the page

## How the data flows
The form sends the appointment to the server. The server checks the input, saves it
to SQLite, then sends the confirmation through Twilio. The dashboard asks the server
for the list of appointments and refreshes every 15 seconds, so it always shows
what's actually in the database. A timer runs once a minute and sends a reminder for
any appointment starting in the next hour.

## Hardest part
Making sure the reminder only goes out once. I added a reminder_sent column and the
timer only picks rows where that flag is still 0 and the appointment is in the next
hour, then sets the flag after sending. I also had to format phone numbers as
+countrycode so Twilio would accept them.

## How long it took
About 3 hours, including testing the form, the live list, and the reminder.

## Running it
```
npm install
npm start
```
Then open http://localhost:3000. Twilio keys go in a .env file (see .env.example).
