const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

function parsePositiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

export function loadConfig(env = process.env) {
  const port = parsePositiveInt(env.PORT, 10000);

  return {
    port: port > 0 ? port : 10000,
    geminiApiKey: (env.GEMINI_API_KEY || '').trim(),
    geminiModel: (env.GEMINI_MODEL || DEFAULT_MODEL).trim(),
    geminiFallbackModel: (env.GEMINI_FALLBACK_MODEL || '').trim(),
    twilioAuthToken: (env.TWILIO_AUTH_TOKEN || '').trim(),
    publicWebhookUrl: (env.PUBLIC_WEBHOOK_URL || '').trim(),
    requestTimeoutMs: parsePositiveInt(env.GEMINI_TIMEOUT_MS, 15000) || 15000,
    maxRetries: parsePositiveInt(env.GEMINI_MAX_RETRIES, 2),
    retryBaseDelayMs: parsePositiveInt(env.GEMINI_RETRY_BASE_DELAY_MS, 400) || 400,
    demoSeed: env.DEMO_SEED === 'true',
  };
}
