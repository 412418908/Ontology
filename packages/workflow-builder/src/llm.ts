const BASE = process.env.AIP_BASE_URL || 'http://127.0.0.1:8731/v1';
const MODEL = process.env.AIP_MODEL || 'halogen-qwen3.8-flash-next';
const KEY = process.env.AIP_API_KEY || '';

export async function runLlm(prompt: string, system?: string, model?: string): Promise<string> {
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(KEY ? { Authorization: `Bearer ${KEY}` } : {}) },
    body: JSON.stringify({
      model: model || MODEL,
      temperature: 0.2,
      max_tokens: 1000,
      messages: [
        ...(system ? [{ role: 'system', content: system }] : []),
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`LLM provider ${res.status}`);
  const data: any = await res.json();
  return String(data?.choices?.[0]?.message?.content ?? '');
}
