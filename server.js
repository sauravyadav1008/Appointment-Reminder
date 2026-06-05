const express = require('express');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const twilio = require('twilio');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'appointments.sqlite3');

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID || '';
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN || '';
const TWILIO_WHATSAPP_FROM = process.env.TWILIO_WHATSAPP_FROM || '';
const TWILIO_SMS_FROM = process.env.TWILIO_SMS_FROM || '';

const twilioClient = TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN
  ? twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN)
  : null;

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

function normalizePhone(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.length !== 10) {
    return null;
  }
  return `+${digits}`;
}

async function sendMessage({ to, body, useWhatsApp }) {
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

  return { sid: message.sid, status: message.status };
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
    return res.status(400).json({ error: 'Phone number must contain exactly 10 digits.' });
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
    const useWhatsApp = Boolean(TWILIO_WHATSAPP_FROM);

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
        const useWhatsApp = Boolean(TWILIO_WHATSAPP_FROM);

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
  console.log('If using Twilio, set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM, and TWILIO_SMS_FROM.');
});
