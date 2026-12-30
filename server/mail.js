// Письма уходят через HTTP API Brevo: на бесплатных серверах Render обычные
// почтовые порты закрыты.
export function createMailer({ key, from }) {
  if (!key || !from) return null;
  return async (to, subject, text) => {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'Nova', email: from }, to: [{ email: to }], subject, textContent: text }),
    });
    if (!res.ok) throw new Error(`Brevo ответил ${res.status}`);
  };
}
