const crypto = require('crypto');
const express = require('express');
const twilio = require('twilio');

const app = express();

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const PUBLIC_WEBHOOK_URL = process.env.PUBLIC_WEBHOOK_URL;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS) || 12000;
const MAX_MESSAGE_CHARS = 2000;
const MAX_STORED_TICKETS = 500;
const TICKET_ID_OFFSET = 1040;

if (!GEMINI_API_KEY) {
  throw new Error('Missing required environment variable: GEMINI_API_KEY');
}

app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false, limit: '64kb' }));
app.use(express.json({ limit: '64kb' }));

const tickets = [];
let ticketCounter = 0;

const SYSTEM_INSTRUCTION = [
  'You are the intake triage engine for Mosach HaMavrik in Be\'er Sheva (EV, Tesla, bodywork, paint, and insurance appraisals).',
  'Analyze the incoming customer WhatsApp message and return strictly valid JSON matching the schema.',
  'Draft suggested_reply in natural, concise Hebrew (up to 3 sentences), confirming ticket creation and inviting a damage photo when relevant.'
].join(' ');

const TRIAGE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: [
    'issue_type',
    'car_model',
    'needs_appraiser',
    'needs_loaner_car',
    'urgency',
    'summary',
    'suggested_reply'
  ],
  properties: {
    issue_type: {
      type: 'STRING',
      enum: ['collision_bodywork', 'paint', 'appraiser', 'status_inquiry', 'other']
    },
    car_model: { type: 'STRING' },
    needs_appraiser: { type: 'BOOLEAN' },
    needs_loaner_car: { type: 'BOOLEAN' },
    urgency: {
      type: 'STRING',
      enum: ['high', 'medium', 'low']
    },
    summary: { type: 'STRING' },
    suggested_reply: { type: 'STRING' }
  }
};

function logEvent(level, event, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...meta
  };
  const output = JSON.stringify(entry);
  if (level === 'error') {
    console.error(output);
  } else {
    console.log(output);
  }
}

function maskPhone(value) {
  if (!value || typeof value !== 'string') {
    return 'unknown';
  }
  const digits = value.replace(/\D/g, '');
  if (digits.length <= 4) {
    return '****';
  }
  return `***${digits.slice(-4)}`;
}

function verifyTwilioSignature(req) {
  if (!TWILIO_AUTH_TOKEN) {
    return process.env.NODE_ENV !== 'production';
  }

  const signature = req.header('X-Twilio-Signature');
  if (!signature) {
    return false;
  }

  const proto = req.header('X-Forwarded-Proto') || req.protocol;
  const host = req.header('X-Forwarded-Host') || req.get('host');
  const url = PUBLIC_WEBHOOK_URL || `${proto}://${host}${req.originalUrl}`;
  const params = req.body && typeof req.body === 'object' ? req.body : {};

  return twilio.validateRequest(TWILIO_AUTH_TOKEN, signature, url, params);
}

async function analyzeWithGemini(userMessage) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': GEMINI_API_KEY
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }]
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userMessage }]
          }
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: TRIAGE_RESPONSE_SCHEMA
        }
      })
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      throw new Error(`Gemini HTTP ${response.status}: ${errorBody.slice(0, 300)}`);
    }

    const payload = await response.json();
    const candidateText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!candidateText) {
      throw new Error('Empty Gemini response payload');
    }

    return JSON.parse(candidateText);
  } finally {
    clearTimeout(timer);
  }
}

app.get('/healthz', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.get('/tickets', (_req, res) => {
  res.status(200).json({ tickets });
});

app.post('/whatsapp', async (req, res) => {
  const requestId = crypto.randomUUID();
  const rawBody = typeof req.body?.Body === 'string' ? req.body.Body.trim() : '';
  const sender = typeof req.body?.From === 'string' ? req.body.From : '';

  if (!verifyTwilioSignature(req)) {
    logEvent('warn', 'twilio_signature_invalid', { requestId, from: maskPhone(sender) });
    return res.status(403).type('text/plain').send('Forbidden');
  }

  const twiml = new twilio.twiml.MessagingResponse();

  if (!rawBody) {
    twiml.message('נשמח לקבל הודעת טקסט קצרה עם פרטי הרכב והתקלה כדי לפתוח פנייה.');
    return res.status(200).type('text/xml').send(twiml.toString());
  }

  const boundedMessage = rawBody.slice(0, MAX_MESSAGE_CHARS);

  try {
    const triage = await analyzeWithGemini(boundedMessage);
    ticketCounter += 1;
    const ticketId = TICKET_ID_OFFSET + ticketCounter;

    const ticket = {
      id: ticketId,
      from: maskPhone(sender),
      createdAt: new Date().toISOString(),
      issueType: triage.issue_type,
      carModel: triage.car_model,
      needsAppraiser: Boolean(triage.needs_appraiser),
      needsLoanerCar: Boolean(triage.needs_loaner_car),
      urgency: triage.urgency,
      summary: triage.summary
    };

    tickets.unshift(ticket);
    if (tickets.length > MAX_STORED_TICKETS) {
      tickets.length = MAX_STORED_TICKETS;
    }

    logEvent('info', 'ticket_created', {
      requestId,
      ticketId,
      issueType: ticket.issueType,
      urgency: ticket.urgency
    });

    twiml.message(`פנייה #${ticketId}\n${triage.suggested_reply}`);
  } catch (err) {
    logEvent('error', 'triage_failed', {
      requestId,
      from: maskPhone(sender),
      error: err instanceof Error ? err.message : 'Unknown error'
    });
    twiml.message('קיבלנו את פנייתך למוסך המבריק. נציג יחזור אליך בהקדם.');
  }

  return res.status(200).type('text/xml').send(twiml.toString());
});

app.use((err, _req, res, _next) => {
  logEvent('error', 'unhandled_express_error', {
    error: err instanceof Error ? err.message : 'Unknown error'
  });
  res.status(500).json({ error: 'Internal server error' });
});

const server = app.listen(PORT, () => {
  logEvent('info', 'server_started', { port: PORT, model: GEMINI_MODEL });
});

function shutdown(signal) {
  logEvent('info', 'shutdown_initiated', { signal });
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
