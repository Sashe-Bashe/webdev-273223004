// The only file that knows the model provider (Google Gemini, REST API).
// It exposes one function, generateJson(prompt) -> parsed JSON, and throws a ModelError with a
// `reason` on anything that is not a clean answer. Deciding what to do about a failure is the
// service's job (src/services/suggest.js), not this file's.
import { config } from '../config.js';

export class ModelError extends Error {
  constructor(reason, message) {
    super(message);
    this.reason = reason; // no_key | timeout | rate_limited | error | invalid
  }
}

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export function geminiClient({ apiKey = config.model.apiKey, model = config.model.name, timeoutMs = config.model.timeoutMs, fetchImpl = fetch } = {}) {
  return {
    name: model,
    async generateJson(prompt) {
      if (!apiKey) throw new ModelError('no_key', 'No model key is configured');
      let res;
      try {
        res = await fetchImpl(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          // The key goes in a header, not the URL, so it never lands in a proxy or access log.
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            // thinkingBudget 0: 2.5 Flash "thinks" by default and those tokens count against
            // maxOutputTokens, which can leave no room for the JSON answer itself.
            generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 200, thinkingConfig: { thinkingBudget: 0 } },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        if (error.name === 'TimeoutError' || error.name === 'AbortError') throw new ModelError('timeout', 'The model took too long');
        throw new ModelError('error', `Could not reach the model: ${error.message}`);
      }
      if (res.status === 429) throw new ModelError('rate_limited', 'The model is rate-limited');
      if (!res.ok) throw new ModelError('error', `The model answered ${res.status}`);
      const body = await res.json();
      const text = body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      try {
        return JSON.parse(text);
      } catch {
        throw new ModelError('invalid', 'The model did not answer with JSON');
      }
    },
  };
}
