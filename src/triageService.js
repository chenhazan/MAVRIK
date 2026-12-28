const ALLOWED_URGENCY = new Set(['high', 'medium', 'low']);
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
export class GeminiTriageService {
  constructor({ apiKey, model, timeoutMs = 15000, fetchImpl = fetch }) {
    this.apiKey = apiKey;
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;
  }

  async triageMessage(messageBody) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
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
}
