const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

export function loadConfig(env = process.env) {
  const port = Number(env.PORT || 10000);
  return {
    port: Number.isFinite(port) ? port : 10000,
    geminiApiKey: env.GEMINI_API_KEY || '',
    geminiModel: (env.GEMINI_MODEL || DEFAULT_MODEL).trim(),
    twilioAuthToken: env.TWILIO_AUTH_TOKEN || '',
    publicWebhookUrl: (env.PUBLIC_WEBHOOK_URL || '').trim(),
    requestTimeoutMs: Number(env.GEMINI_TIMEOUT_MS || 15000),
  };
}
