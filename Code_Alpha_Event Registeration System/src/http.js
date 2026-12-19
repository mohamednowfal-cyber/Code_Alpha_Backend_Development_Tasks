export function httpError(status, message) {
  return Object.assign(new Error(message), { status, publicMessage: message });
}

export function requireSameOriginWrites(req, res, next) {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const fetchSite = req.get('Sec-Fetch-Site');
    if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      throw httpError(403, 'This request must come from the event site.');
    }
    if (req.method !== 'DELETE' && !req.is('application/json')) {
      throw httpError(415, 'Send an application/json request body.');
    }
  }
  next();
}

export function apiError(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error.publicMessage) return res.status(error.status).json({ error: error.publicMessage });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
  if (error.status === 413) return res.status(413).json({ error: 'Request body is too large.' });
  if (error.status === 415) return res.status(415).json({ error: 'Unsupported request encoding.' });
  if (error instanceof URIError) return res.status(400).json({ error: 'Invalid URL.' });
  console.error(error);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}
