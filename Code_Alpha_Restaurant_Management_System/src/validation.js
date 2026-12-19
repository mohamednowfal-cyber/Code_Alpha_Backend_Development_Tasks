export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function object(value, name = 'Request body') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, `${name} must be a JSON object.`);
  }
  return value;
}

export function text(value, name, max = 100, allowEmpty = false) {
  if (typeof value !== 'string' || value.trim().length > max || (!allowEmpty && !value.trim())) {
    throw new HttpError(400, `${name} must be ${allowEmpty ? 'a' : 'a non-empty'} string of at most ${max} characters.`);
  }
  return value.trim();
}

export function integer(value, name, min = 1, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new HttpError(400, `${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

export function queryInteger(value, name, min, max) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new HttpError(400, `${name} must be an integer.`);
  }
  return integer(Number(value), name, min, max);
}

export function flag(value, name) {
  if (typeof value !== 'boolean') throw new HttpError(400, `${name} must be a boolean.`);
  return value;
}

export function array(value, name, min, max) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new HttpError(400, `${name} must contain between ${min} and ${max} entries.`);
  }
  return value;
}

export function utcDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, 'Date must use YYYY-MM-DD.');
  }
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, 'Date must be a valid calendar date.');
  }
  return timestamp;
}

function timestamp(value, name) {
  const dateTime = typeof value === 'string' &&
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!dateTime) throw new HttpError(400, `${name} must be an ISO 8601 timestamp with an explicit time zone.`);
  utcDay(dateTime[1]);
  return Date.parse(value);
}

export function reservationWindow(startsAt, endsAt) {
  const start = timestamp(startsAt, 'startsAt');
  const end = timestamp(endsAt, 'endsAt');
  if (end <= start) throw new HttpError(400, 'endsAt must be later than startsAt.');
  return { start, end };
}

export function requestKey(req) {
  const key = req.get('Idempotency-Key');
  if (key !== undefined && !/^[A-Za-z0-9._-]{1,100}$/.test(key)) {
    throw new HttpError(400, 'Idempotency-Key must contain 1 to 100 letters, digits, dots, underscores, or hyphens.');
  }
  return key;
}
