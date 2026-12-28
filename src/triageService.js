const ALLOWED_URGENCY = new Set(['high', 'medium', 'low']);
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAbortError(err) {
  return err instanceof Error && (err.name === 'AbortError' || /aborted/i.test(err.message));
}

function parseRetryableHttpStatus(err) {
  if (!(err instanceof Error)) return null;
  const match = err.message.match(/Gemini HTTP (\d{3}):/);
  if (!match) return null;
  const status = Number(match[1]);
  return RETRYABLE_STATUS.has(status) ? status : null;
}

export class GeminiTriageService {
  constructor({
    apiKey,
    model,
    fallbackModel = '',
    timeoutMs = 15000,
    maxRetries = 2,
    baseDelayMs = 400,
    fetchImpl = fetch,
  }) {
    this.apiKey = apiKey;
    this.model = model;
    this.fallbackModel = (fallbackModel || '').trim();
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.baseDelayMs = baseDelayMs;
    this.fetchImpl = fetchImpl;
  }

  async requestModel(modelName, messageBody) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
      const res = await this.fetchImpl(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: messageBody }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              required: ['issueType', 'carModel', 'needsAppraiser', 'needsLoanerCar', 'urgency', 'summary'],
              properties: {
                issueType: { type: 'STRING' },
                carModel: { type: 'STRING' },
                needsAppraiser: { type: 'BOOLEAN' },
                needsLoanerCar: { type: 'BOOLEAN' },
                urgency: { type: 'STRING', enum: ['high', 'medium', 'low'] },
                summary: { type: 'STRING' },
              },
            },
          },
        }),
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Gemini HTTP ${res.status}: ${text}`);
      }

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
      const parsed = JSON.parse(rawText);

      return {
        issueType: String(parsed.issueType || 'general_inquiry'),
        carModel: String(parsed.carModel || 'לא צוין'),
        needsAppraiser: Boolean(parsed.needsAppraiser),
        needsLoanerCar: Boolean(parsed.needsLoanerCar),
        urgency: ALLOWED_URGENCY.has(parsed.urgency) ? parsed.urgency : 'medium',
        summary: String(parsed.summary || messageBody).trim(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async triageWithRetry(modelName, messageBody) {
    let lastError;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        return await this.requestModel(modelName, messageBody);
      } catch (err) {
        lastError = err;
        const retryable = Boolean(parseRetryableHttpStatus(err)) || isAbortError(err);
        if (!retryable || attempt === this.maxRetries) {
          throw err;
        }

        const backoff = this.baseDelayMs * (attempt + 1);
        const jitter = Math.floor(Math.random() * 250);
        await sleep(backoff + jitter);
      }
    }

    throw lastError;
  }

  async triageMessage(messageBody) {
    try {
      return await this.triageWithRetry(this.model, messageBody);
    } catch (err) {
      const retryable = Boolean(parseRetryableHttpStatus(err)) || isAbortError(err);
      if (retryable && this.fallbackModel && this.fallbackModel !== this.model) {
        return this.triageWithRetry(this.fallbackModel, messageBody);
      }
      throw err;
    }
  }
}
