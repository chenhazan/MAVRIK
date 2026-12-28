import crypto from 'node:crypto';
import express from 'express';
import { loadConfig } from './src/config.js';
import { InMemoryTicketRepository } from './src/ticketRepository.js';
import { GeminiTriageService } from './src/triageService.js';
import { renderDashboardHtml } from './src/dashboardView.js';

const DEMO_SEED_TICKETS = [
  {
    from: '+972507949444',
    createdAt: '2026-12-28T16:16:12.392Z',
    issueType: 'collision_bodywork',
    carModel: 'Tesla Model 3',
    needsAppraiser: true,
    needsLoanerCar: true,
    urgency: 'high',
    summary: 'נזק לכנף האחורית בטסלה מודל 3, דורש פחחות, שמאי ורכב חלופי בדחיפות.',
  },
];

const config = loadConfig();
const repository = new InMemoryTicketRepository(
  config.demoSeed ? DEMO_SEED_TICKETS : [],
  1041 + (config.demoSeed ? DEMO_SEED_TICKETS.length : 0),
);
const triageService = new GeminiTriageService({
  apiKey: config.geminiApiKey,
  model: config.geminiModel,
  fallbackModel: config.geminiFallbackModel,
  timeoutMs: config.requestTimeoutMs,
  maxRetries: config.maxRetries,
  baseDelayMs: config.retryBaseDelayMs,
});

const app = express();

app.use((req, _res, next) => {
  req.requestId = crypto.randomUUID();
  next();
});

// Twilio sends application/x-www-form-urlencoded; keep fields intact for signature check
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

function normalizePhone(value = '') {
  return String(value).replace(/^whatsapp:/i, '').trim();
}

function maskPhone(value = '') {
  const digits = String(value).replace(/\D/g, '');
  if (digits.length <= 4) return '***';
  return `***${digits.slice(-4)}`;
}

function logEvent(level, event, fields = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...fields,
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

function computeTwilioSignature(authToken, url, params) {
  const sortedKeys = Object.keys(params || {}).sort();
  let payload = url;
  for (const key of sortedKeys) {
    payload += key + String(params[key] ?? '');
  }
  return crypto
    .createHmac('sha1', authToken)
    .update(Buffer.from(payload, 'utf-8'))
    .digest('base64');
}

function verifyTwilioSignature(req, res, next) {
  if (process.env.SKIP_TWILIO_SIGNATURE_CHECK === 'true') {
    return next();
  }

  const signature = req.get('X-Twilio-Signature') || '';
  if (!config.twilioAuthToken || !signature) {
    logEvent('warn', 'twilio_signature_missing', {
      requestId: req.requestId,
      from: maskPhone(req.body?.From),
    });
    return res.status(403).send('Forbidden');
  }

  const forwardedProto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const forwardedHost = req.get('x-forwarded-host') || req.get('host');
  const computedUrl = `${forwardedProto}://${forwardedHost}${req.originalUrl}`;
  const candidateUrls = config.publicWebhookUrl
    ? [config.publicWebhookUrl, computedUrl]
    : [computedUrl];

  const sigBuf = Buffer.from(signature, 'utf8');
  const isValid = candidateUrls.some((url) => {
    const expected = computeTwilioSignature(config.twilioAuthToken, url, req.body);
    const expBuf = Buffer.from(expected, 'utf8');
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  });

  if (!isValid) {
    logEvent('warn', 'twilio_signature_invalid', {
      requestId: req.requestId,
      from: maskPhone(req.body?.From),
      candidateUrls,
    });
    return res.status(403).send('Invalid signature');
  }

  return next();
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

app.get('/healthz', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    model: config.geminiModel,
    fallbackModel: config.geminiFallbackModel || null,
    ticketsCount: repository.getStats().total,
  });
});

app.get('/', (_req, res) => {
  res.status(200).type('html').send(renderDashboardHtml({ model: config.geminiModel }));
});

app.get('/tickets', (req, res) => {
  const { urgency, appraiser, loaner, q, includeStats } = req.query;
  const tickets = repository.list({
    urgency: typeof urgency === 'string' ? urgency : 'all',
    onlyAppraiser: appraiser === '1' || appraiser === 'true',
    onlyLoaner: loaner === '1' || loaner === 'true',
    query: typeof q === 'string' ? q : '',
  });

  const payload = { tickets };
  if (includeStats === '1' || includeStats === 'true') {
    payload.stats = repository.getStats();
  }

  res.status(200).json(payload);
});

app.post('/whatsapp', verifyTwilioSignature, async (req, res) => {
  const fromRaw = String(req.body?.From || '');
  const body = String(req.body?.Body || '').trim();
  const customerPhone = normalizePhone(fromRaw) || 'לא צוין';
  const maskedFrom = maskPhone(fromRaw);

  if (!body) {
    res.type('text/xml').status(200).send('<Response><Message>לא התקבל טקסט להודעה.</Message></Response>');
    return;
  }

  try {
    const triage = await triageService.triageMessage(body);
    const ticket = repository.create({
      from: customerPhone,
      ...triage,
    });

    logEvent('info', 'ticket_created', {
      requestId: req.requestId,
      ticketId: ticket.id,
      from: maskedFrom,
      urgency: ticket.urgency,
      issueType: ticket.issueType,
    });

    const reply = `מוסך המבריק · פנייה #${ticket.id} נפתחה וקיבלה סיווג (${ticket.urgency}). נחזור אליך בהקדם.`;
    res.type('text/xml').status(200).send(`<Response><Message>${escapeXml(reply)}</Message></Response>`);
  } catch (err) {
    logEvent('error', 'triage_failed', {
      requestId: req.requestId,
      from: maskedFrom,
      error: err instanceof Error ? err.message : String(err),
    });

    res
      .type('text/xml')
      .status(200)
      .send('<Response><Message>קיבלנו את ההודעה, נציג מוסך המבריק יחזור אליך בקרוב.</Message></Response>');
  }
});

const server = app.listen(config.port, () => {
  logEvent('info', 'server_started', {
    port: config.port,
    model: config.geminiModel,
    fallbackModel: config.geminiFallbackModel || undefined,
  });
});

function shutdown(signal) {
  logEvent('info', 'shutdown_started', { signal });
  server.close(() => {
    logEvent('info', 'shutdown_complete', { signal });
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
