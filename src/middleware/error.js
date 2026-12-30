// Centralised error handler. Errors with a `.status` are honoured; everything
// everything else is a 500. In production the stack details are kept out of responses.
export function errorHandler(err, _req, res, _next) {
  const status = err.status || 500;
  const message = err.message || 'Internal server error.';
  // eslint-disable-next-line no-console
  if (status >= 500) console.error('[error]', err);
  res.status(status).json({ error: message });
}

export function notFound(_req, res) {
  res.status(404).json({ error: 'Not found.' });
}
