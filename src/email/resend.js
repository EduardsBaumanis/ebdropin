export function createResendSender({ apiKey, from, fetch: fetchFn = fetch }) {
  return {
    async send({ to, subject, html, text }) {
      const res = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, html, text }),
      });
      if (!res.ok) throw new Error(`Resend send failed: HTTP ${res.status}`);
    },
  };
}
