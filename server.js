require('dotenv').config();

const express = require('express');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const twilio = require('twilio');

const app = express();
const PORT = process.env.PORT || 3000;
// DATABASE_PATH lets a host (e.g. Render) point this at a persistent disk.
const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'appointments.sqlite3');

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID || '';
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN || '';
const TWILIO_WHATSAPP_FROM = process.env.TWILIO_WHATSAPP_FROM || '';
const TWILIO_SMS_FROM = process.env.TWILIO_SMS_FROM || '';

const twilioClient = TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN
  ? twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN)
  : null;

// WhatsApp Cloud API (Meta) — the preferred WhatsApp provider when configured.
const WHATSAPP_CLOUD_TOKEN = process.env.WHATSAPP_CLOUD_TOKEN || '';
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
const WHATSAPP_API_VERSION = process.env.WHATSAPP_API_VERSION || 'v21.0';
const cloudApiEnabled = Boolean(WHATSAPP_CLOUD_TOKEN && WHATSAPP_PHONE_NUMBER_ID);

// Send over the WhatsApp channel if any WhatsApp provider is configured.
const whatsAppEnabled = cloudApiEnabled || Boolean(TWILIO_WHATSAPP_FROM);

const db = new sqlite3.Database(DB_PATH, (err) => {
  if (err) {
    console.error('Unable to open database:', err.message);
    process.exit(1);
  }
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const initSql = `
CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  appointment_time TEXT NOT NULL,
  created_at TEXT NOT NULL,
  confirmed_sent INTEGER NOT NULL DEFAULT 0,
  reminder_sent INTEGER NOT NULL DEFAULT 0
);
`;

db.run(initSql, (err) => {
  if (err) {
    console.error('Error creating appointments table:', err.message);
  }
});

// Twilio/WhatsApp require E.164 format (e.g. +19155551234). The form collects a
// local number, so we default to the US/El Paso country code (+1). Set
// DEFAULT_COUNTRY_CODE to support other regions.
const DEFAULT_COUNTRY_CODE = process.env.DEFAULT_COUNTRY_CODE || '1';

function normalizePhone(phone) {
  const trimmed = String(phone).trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');

  // Already E.164 with a country code (e.g. +44... or +19155551234).
  if (hasPlus && digits.length >= 11 && digits.length <= 15) {
    return `+${digits}`;
  }
  // 11 digits already starting with the US country code (e.g. 19155551234).
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+${digits}`;
  }
  // Bare 10-digit local number — prepend the default country code.
  if (digits.length === 10) {
    return `+${DEFAULT_COUNTRY_CODE}${digits}`;
  }
  return null;
}

// Sends a free-form text via Meta's WhatsApp Cloud API. Note: WhatsApp only allows
// free-form text inside the 24h customer-service window; outside it, a business must
// use a pre-approved template. For the test, message the number once to open the window.
async function sendViaWhatsAppCloud({ to, body }) {
  // Meta expects the recipient in international format WITHOUT a leading "+".
  const recipient = to.replace(/^\+/, '');
  const url = `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${WHATSAPP_CLOUD_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: recipient,
      type: 'text',
      text: { body },
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    const detail = data && data.error ? data.error.message : `HTTP ${response.status}`;
    throw new Error(`WhatsApp Cloud API error: ${detail}`);
  }

  const messageId = data.messages && data.messages[0] && data.messages[0].id;
  return { provider: 'whatsapp-cloud', id: messageId };
}

// Provider priority: WhatsApp Cloud API -> Twilio -> simulation (logged).
async function sendMessage({ to, body, useWhatsApp }) {
  if (cloudApiEnabled && useWhatsApp) {
    return sendViaWhatsAppCloud({ to, body });
  }

  if (!twilioClient) {
    console.log('[SIMULATION] sendMessage', { to, body, useWhatsApp });
    return { simulated: true, to, body, useWhatsApp };
  }

  const from = useWhatsApp ? `whatsapp:${TWILIO_WHATSAPP_FROM}` : TWILIO_SMS_FROM;
  const destination = useWhatsApp ? `whatsapp:${to}` : to;

  if (!from) {
    throw new Error('Missing Twilio sender configuration for the selected channel.');
  }

  const message = await twilioClient.messages.create({
    body,
    from,
    to: destination,
  });

  return { provider: 'twilio', sid: message.sid, status: message.status };
}

app.get('/api/appointments', (req, res) => {
  db.all('SELECT * FROM appointments ORDER BY appointment_time ASC', (err, rows) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json(rows);
  });
});

app.post('/api/appointments', async (req, res) => {
  const { customerName, phone, appointmentTime } = req.body;

  if (!customerName || !phone || !appointmentTime) {
    return res.status(400).json({ error: 'customerName, phone, and appointmentTime are required.' });
  }

  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) {
    return res.status(400).json({ error: 'Enter a valid phone number (10-digit US, or include a country code like +44...).' });
  }

  const appointmentDate = new Date(appointmentTime);
  if (Number.isNaN(appointmentDate.getTime())) {
    return res.status(400).json({ error: 'Invalid appointmentTime format.' });
  }

  const now = new Date();
  if (appointmentDate < now) {
    return res.status(400).json({ error: 'Appointment time must be today or later.' });
  }

  const appointmentIso = appointmentDate.toISOString();
  const createdAt = new Date().toISOString();

  const insertSql = `INSERT INTO appointments (customer_name, phone, appointment_time, created_at) VALUES (?, ?, ?, ?)`;
  db.run(insertSql, [customerName, normalizedPhone, appointmentIso, createdAt], function (err) {
    if (err) {
      return res.status(500).json({ error: err.message });
    }

    const appointmentId = this.lastID;
    const confirmationBody = `Hello ${customerName}, your appointment is scheduled for ${appointmentDate.toLocaleString()}.`;
    const useWhatsApp = whatsAppEnabled;

    sendMessage({ to: normalizedPhone, body: confirmationBody, useWhatsApp })
      .then(() => {
        db.run('UPDATE appointments SET confirmed_sent = 1 WHERE id = ?', [appointmentId]);
      })
      .catch((err) => {
        console.error('Failed to send confirmation message:', err.message);
      });

    res.status(201).json({ id: appointmentId, customerName, phone: normalizedPhone, appointmentTime: appointmentIso });
  });
});

function scheduleReminders() {
  const now = new Date();
  const oneHourLater = new Date(now.getTime() + 60 * 60 * 1000);

  db.all(
    'SELECT * FROM appointments WHERE reminder_sent = 0 AND appointment_time > ? AND appointment_time <= ?',
    [now.toISOString(), oneHourLater.toISOString()],
    (err, rows) => {
      if (err) {
        return console.error('Reminder query error:', err.message);
      }

      rows.forEach((appointment) => {
        const appointmentDate = new Date(appointment.appointment_time);
        const message = `Reminder: ${appointment.customer_name}, your appointment is in less than one hour at ${appointmentDate.toLocaleString()}.`;
        const useWhatsApp = whatsAppEnabled;

        sendMessage({ to: appointment.phone, body: message, useWhatsApp })
          .then(() => {
            db.run('UPDATE appointments SET reminder_sent = 1 WHERE id = ?', [appointment.id]);
            console.log('Reminder sent for appointment', appointment.id);
          })
          .catch((err) => {
            console.error('Reminder send failed for appointment', appointment.id, err.message);
          });
      });
    }
  );
}

setInterval(scheduleReminders, 60 * 1000);

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
  console.log(`Database: ${DB_PATH}`);
  const provider = cloudApiEnabled ? 'WhatsApp Cloud API (Meta)' : (twilioClient ? 'Twilio' : null);
  console.log(provider
    ? `Messaging provider: ${provider} — messages will be sent for real.`
    : 'No messaging provider configured — messages are SIMULATED and logged. Set WHATSAPP_CLOUD_TOKEN + WHATSAPP_PHONE_NUMBER_ID (Cloud API) or TWILIO_* to send for real.');
});
