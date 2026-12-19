import { Router } from 'express';
import { httpError } from './http.js';
import { transaction } from './db.js';

const eventFields = `
  events.id, events.slug, events.title, events.category, events.summary, events.description,
  events.venue, events.city, events.time_zone AS "timeZone",
  events.starts_at AS "startsAt", events.ends_at AS "endsAt", events.capacity,
  events.image_path AS "imagePath", events.starts_at > now() AS "registrationOpen",
  (events.capacity - (
    SELECT count(*)::int FROM registrations
    WHERE registrations.event_id = events.id AND cancelled_at IS NULL
  )) AS "spotsRemaining"
`;

const registrationFields = `
  id, event_id AS "eventId", registered_at AS "registeredAt",
  cancelled_at AS "cancelledAt",
  CASE WHEN cancelled_at IS NULL THEN 'confirmed' ELSE 'cancelled' END AS status
`;

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function queryText(value, maxLength) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > maxLength || value.includes('\0')) {
    throw httpError(400, 'Invalid event filter.');
  }
  return value.trim();
}

export function createEvents(pool, requireUser) {
  const router = Router();

  router.get('/events', async (req, res) => {
    const search = queryText(req.query.q, 120);
    const category = queryText(req.query.category, 40);
    const sort = req.query.sort ?? 'soonest';
    if (sort !== 'soonest' && sort !== 'latest') throw httpError(400, 'Invalid sort order.');
    const direction = sort === 'latest' ? 'DESC' : 'ASC';
    const { rows } = await pool.query(`
      SELECT ${eventFields} FROM events
      WHERE starts_at > now()
        AND ($1 = '' OR strpos(lower(concat_ws(' ', title, category, summary, venue, city)), lower($1)) > 0)
        AND ($2 = '' OR lower(category) = lower($2))
      ORDER BY starts_at ${direction}, id
    `, [search, category]);
    res.json({ events: rows });
  });

  router.get('/events/:slug', async (req, res) => {
    if (!slugPattern.test(req.params.slug)) throw httpError(404, 'Event not found.');
    const { rows: [event] } = await pool.query(`
      SELECT ${eventFields} FROM events WHERE slug = $1
    `, [req.params.slug]);
    if (!event) throw httpError(404, 'Event not found.');
    res.json({ event });
  });

  router.post('/events/:slug/registrations', requireUser, async (req, res) => {
    if (!slugPattern.test(req.params.slug)) throw httpError(404, 'Event not found.');
    const registration = await transaction(pool, async (client) => {
      // Serialize bookings for this event before reading its current seat count.
      const { rows: [event] } = await client.query(`
        SELECT id, capacity, starts_at FROM events WHERE slug = $1 FOR NO KEY UPDATE
      `, [req.params.slug]);
      if (!event) throw httpError(404, 'Event not found.');
      const { rows: [state] } = await client.query(`
        SELECT
          count(*)::int AS booked,
          coalesce(bool_or(user_id = $2), false) AS "alreadyBooked",
          clock_timestamp() < $3::timestamptz AS "isOpen"
        FROM registrations WHERE event_id = $1 AND cancelled_at IS NULL
      `, [event.id, req.user.id, event.starts_at]);
      if (!state.isOpen) throw httpError(409, 'Registration has closed for this event.');
      if (state.alreadyBooked) throw httpError(409, 'You already have a spot at this event.');
      if (state.booked >= event.capacity) throw httpError(409, 'This event is full.');

      const { rows: [registration] } = await client.query(`
        INSERT INTO registrations (user_id, event_id)
        VALUES ($1, $2)
        ON CONFLICT (user_id, event_id) DO UPDATE
        SET cancelled_at = NULL, registered_at = clock_timestamp()
        RETURNING ${registrationFields}
      `, [req.user.id, event.id]);
      return registration;
    });
    res.status(201).json({ registration });
  });

  router.get('/registrations', requireUser, async (req, res) => {
    const { rows } = await pool.query(`
      SELECT
        registrations.id, registered_at AS "registeredAt", cancelled_at AS "cancelledAt",
        CASE WHEN cancelled_at IS NULL THEN 'confirmed' ELSE 'cancelled' END AS status,
        jsonb_build_object(
          'id', events.id, 'slug', events.slug, 'title', events.title, 'category', events.category,
          'venue', events.venue, 'city', events.city, 'timeZone', events.time_zone,
          'startsAt', events.starts_at, 'endsAt', events.ends_at, 'imagePath', events.image_path
        ) AS event
      FROM registrations JOIN events ON events.id = registrations.event_id
      WHERE registrations.user_id = $1
      ORDER BY cancelled_at IS NOT NULL, events.starts_at, registrations.id
    `, [req.user.id]);
    res.json({ registrations: rows });
  });

  router.delete('/registrations/:id', requireUser, async (req, res) => {
    const { id } = req.params;
    if (!uuidPattern.test(id)) throw httpError(404, 'Registration not found.');
    await transaction(pool, async (client) => {
      const event = await client.query(`
        SELECT events.id FROM events JOIN registrations ON registrations.event_id = events.id
        WHERE registrations.id = $1 AND registrations.user_id = $2
        FOR NO KEY UPDATE OF events
      `, [id, req.user.id]);
      if (!event.rowCount) throw httpError(404, 'Registration not found.');
      await client.query(`
        UPDATE registrations SET cancelled_at = clock_timestamp()
        WHERE id = $1 AND user_id = $2 AND cancelled_at IS NULL
      `, [id, req.user.id]);
    });
    res.sendStatus(204);
  });

  return router;
}
