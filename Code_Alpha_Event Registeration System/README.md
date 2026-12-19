# Gather Event Registration

Gather runs on Node.js, Express, and PostgreSQL. Visitors can browse, search, and filter upcoming events. Attendees can create an account, reserve one spot per event, and view or cancel their registrations.

## Run locally

Use Node.js 22.13 or newer. From the project directory, install the dependencies once and start Gather.

```powershell
npm.cmd ci
npm.cmd start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). On macOS or Linux, use `npm` in place of `npm.cmd`. For later launches, run `npm.cmd start` on its own. If Gather is already running, open the same link. Stop Gather with Ctrl+C before reinstalling dependencies so Windows can release the PostgreSQL binaries.

The first start initializes a local PostgreSQL cluster in `.data/`, applies the schema, and adds six fictional Bengaluru events dated relative to the first start. It keeps users and registrations across restarts. Press Ctrl+C to stop the server.

To use an existing PostgreSQL instance, create an empty database and give the application role permission to create tables and indexes in its schema. Copy [.env.example](.env.example) to `.env` and set `DATABASE_URL`. Development loads the demo events by default. Set `SEED_DEMO_EVENTS=false` to disable the seed. Set `NODE_ENV=production` for an HTTPS deployment to enable Secure cookies and require an explicit database URL.

## Try the attendee flow

1. Browse the cards or narrow the list using search, category, and sort controls.
2. Open an event, choose **Register for free**, and create an account or sign in.
3. Confirm the reservation. The event page shows your confirmed spot.
4. Open **My registrations**, choose **Cancel**, and confirm. The registration shows as cancelled and its spot becomes available again.

## API

Authentication returns a session cookie. Retain that cookie when calling attendee endpoints. Use `Content-Type: application/json` for POST requests and send `{}` for a reservation or logout.

| Method | Route | Access | Result |
| --- | --- | --- | --- |
| GET | `/api/health` | Public | Checks the PostgreSQL connection |
| GET | `/api/events` | Public | Lists upcoming events with optional `q`, `category`, and `sort` query parameters |
| GET | `/api/events/:slug` | Public | Returns schedule, location, and availability |
| POST | `/api/auth/signup` | Public | Creates an account from `name`, `email`, and `password` |
| POST | `/api/auth/login` | Public | Starts a session using `email` and `password` |
| POST | `/api/auth/logout` | Public | Ends the current session |
| GET | `/api/auth/me` | Public | Returns the current user or `null` |
| POST | `/api/events/:slug/registrations` | Signed in | Reserves a spot for the current user |
| GET | `/api/registrations` | Signed in | Lists the current user’s confirmed and cancelled registrations |
| DELETE | `/api/registrations/:id` | Owner | Cancels the registration and returns `204` |

`sort` accepts `soonest` and `latest`. Booking returns `409` if the event is full, registration has closed, or the attendee already has a confirmed spot. Cancelling an owned registration again returns `204`.

## How it works

- [The Express app](src/app.js) serves the browser interface and JSON API from the same origin. The browser renders results from the API as users browse and manage their registrations.
- [The PostgreSQL schema](db/001_initial.sql) links each registration to a user and an event through foreign keys. A unique user–event pair ensures one registration per attendee. A cancelled reservation keeps its record and can be reactivated.
- [The booking routes](src/events.js) lock the event row inside a transaction before counting confirmed reservations. Concurrent bookings for the same event run in sequence, so both requests cannot take the last spot. Cancellation uses the same lock and checks ownership.
- [The authentication routes](src/auth.js) hash passwords using Node.js scrypt. The browser stores an HTTP-only session cookie, and PostgreSQL stores its token hash and expiration.

## Verify

```powershell
npm.cmd test
```

The suite starts an isolated PostgreSQL cluster and checks event browsing, account access, the last-seat race, duplicate booking, ownership, cancellation, rebooking, logout, and whether registrations survive a restart.

## Assets

Photo sources on Unsplash include the [hero](https://images.unsplash.com/photo-1501386761578-eac5c94b800a), [music](https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f), [technology](https://images.unsplash.com/photo-1540575467063-178a50c2df87), [pottery](https://unsplash.com/photos/WsCbZNBQEjk), [food](https://images.unsplash.com/photo-1555396273-367ea4eb4db5), [art](https://images.unsplash.com/photo-1577720580479-7d839d829c73), and [community](https://unsplash.com/photos/96DW4Pow3qI) images. See the [Unsplash License](https://unsplash.com/license) and [Manrope license](public/fonts/manrope-OFL.txt).
