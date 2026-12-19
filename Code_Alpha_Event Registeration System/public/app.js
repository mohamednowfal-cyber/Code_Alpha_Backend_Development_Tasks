const byId = (id) => document.getElementById(id);
const home = byId('home-view');
const eventView = byId('event-view');
const registrationsView = byId('registrations-view');
const grid = byId('event-grid');
const catalogStatus = byId('catalog-status');
const searchInput = byId('search-input');
const sortInput = byId('sort-events');
const dialog = byId('action-dialog');
const dialogContent = byId('dialog-content');

let user = null;
let search = '';
let category = '';
let catalogRequest = 0;
let pageRequest = 0;
let toastTimer;

const htmlCharacters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => htmlCharacters[char]);
const eventLink = (event) => `#event/${encodeURIComponent(event.slug)}`;

async function api(path, { method = 'GET', data } = {}) {
  const response = await fetch(`/api${path}`, {
    method,
    headers: data === undefined ? {} : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(result.error ?? 'Something went wrong. Please try again.'), {
      status: response.status,
    });
  }
  return result;
}

function updateAccount() {
  byId('account-name').textContent = user?.name ?? '';
  byId('account-name').hidden = !user;
  byId('account-button').textContent = user ? 'Sign out' : 'Sign in';
}

const sessionReady = api('/auth/me').then((session) => {
  user = session.user;
  updateAccount();
}).catch(() => {});

function formatDate(event, long = false) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: event.timeZone, weekday: long ? 'long' : 'short',
    day: 'numeric', month: long ? 'long' : 'short', year: long ? 'numeric' : undefined,
  }).format(new Date(event.startsAt));
}

function formatTime(event, value, zone = false) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: event.timeZone, hour: 'numeric', minute: '2-digit',
    timeZoneName: zone ? 'short' : undefined,
  }).format(new Date(value));
}

function imagePath(event) {
  return /^\/images\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/i.test(event.imagePath)
    ? event.imagePath : '/images/hero.jpg';
}

function categoryTag(event) {
  const name = event.category.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `<span class="tag tag-${name}">${escapeHtml(event.category)}</span>`;
}

function venue(event) {
  return escapeHtml(`${event.venue}, ${event.city}`);
}

function card(event) {
  return `
    <a class="event-card" href="${eventLink(event)}" aria-labelledby="title-${escapeHtml(event.id)}">
      <div class="card-image">
        <img src="${imagePath(event)}" alt="" loading="lazy" width="720" height="365">
        ${categoryTag(event)}
      </div>
      <div class="card-content">
        <time class="card-date" datetime="${escapeHtml(event.startsAt)}">
          ${formatDate(event)} · ${formatTime(event, event.startsAt)}
        </time>
        <h3 class="card-title" id="title-${escapeHtml(event.id)}">${escapeHtml(event.title)}</h3>
        <p class="card-summary">${escapeHtml(event.summary)}</p>
        <p class="card-meta"><span class="icon icon-pin" aria-hidden="true"></span><span>${venue(event)}</span></p>
        <div class="card-bottom">
          <span class="card-price">${event.spotsRemaining > 0 ? 'Free' : 'Sold out'}</span>
          <span class="card-arrow" aria-hidden="true">↗</span>
        </div>
      </div>
    </a>`;
}

async function loadCatalog() {
  const request = ++catalogRequest;
  const params = new URLSearchParams({ q: search, category, sort: sortInput.value });
  grid.setAttribute('aria-busy', 'true');
  catalogStatus.hidden = true;
  byId('clear-search').hidden = !search;
  byId('result-count').textContent = 'Loading events…';

  try {
    const { events } = await api(`/events?${params}`);
    if (request !== catalogRequest) return;
    const count = `${events.length} ${events.length === 1 ? 'event' : 'events'}`;
    byId('result-count').textContent = search ? `${count} for “${search}”` : count;
    grid.innerHTML = events.map(card).join('');
    if (events.length === 0) {
      catalogStatus.innerHTML = '<h3>No events found</h3><p>Try a different search or category.</p>';
      if (!search && !category) catalogStatus.innerHTML = '<h3>No upcoming events</h3>';
      catalogStatus.hidden = false;
    }
  } catch (error) {
    if (request !== catalogRequest) return;
    grid.replaceChildren();
    byId('result-count').textContent = '';
    catalogStatus.innerHTML = `
      <h3>Events couldn’t load</h3><p>${escapeHtml(error.message)}</p>
      <button class="button button-secondary" type="button">Try again</button>`;
    catalogStatus.querySelector('button').addEventListener('click', loadCatalog);
    catalogStatus.hidden = false;
  } finally {
    if (request === catalogRequest) grid.setAttribute('aria-busy', 'false');
  }
}

function revealCatalog() {
  byId('events-heading').focus({ preventScroll: true });
  byId('events').scrollIntoView();
}

const backLink = '<a class="back-link" href="#events"><span aria-hidden="true">←</span> Explore events</a>';

async function loadEvent(slug, request, focus) {
  eventView.innerHTML = `${backLink}<p role="status">Loading event…</p>`;
  try {
    const [{ event }, { registrations }] = await Promise.all([
      api(`/events/${encodeURIComponent(slug)}`),
      user ? api('/registrations').catch((error) => {
        if (error.status !== 401) throw error;
        user = null;
        updateAccount();
        return { registrations: [] };
      }) : { registrations: [] },
    ]);
    if (request !== pageRequest) return;

    const booked = registrations.some((item) => item.event.id === event.id && item.status === 'confirmed');
    const available = event.registrationOpen && event.spotsRemaining > 0;
    let booking = '<p>Registration is closed for this event.</p>';
    if (booked) {
      booking = '<p class="booking-status">You have a confirmed spot.</p><a class="button button-secondary" href="#registrations">Manage registration</a>';
    } else if (available) {
      const spots = `${event.spotsRemaining} ${event.spotsRemaining === 1 ? 'spot' : 'spots'} left`;
      booking = `<p>Free admission · ${spots}</p><button class="button button-primary" id="book-event" type="button">Register for free <span aria-hidden="true">→</span></button>`;
    } else if (event.registrationOpen) {
      booking = '<p>All spots have been reserved.</p>';
    }

    document.title = `${event.title} — Gather`;
    eventView.innerHTML = `
      ${backLink}
      <img src="${imagePath(event)}" class="detail-image" alt="">
      <div class="detail-layout">
        <div class="detail-content">
          ${categoryTag(event)}
          <h1 class="page-title" tabindex="-1">${escapeHtml(event.title)}</h1>
          <p>${escapeHtml(event.summary)}</p>
          <ul class="detail-meta">
            <li><span class="icon icon-calendar" aria-hidden="true"></span>
              <time datetime="${escapeHtml(event.startsAt)}">${formatDate(event, true)} · ${formatTime(event, event.startsAt)}–${formatTime(event, event.endsAt, true)}</time>
            </li>
            <li><span class="icon icon-pin" aria-hidden="true"></span>${venue(event)}</li>
          </ul>
          <h2>About this event</h2>
          <p>${escapeHtml(event.description)}</p>
        </div>
        <aside class="booking" aria-label="Event registration">
          <h2>${booked ? 'Your registration' : 'Reserve a spot'}</h2>
          ${booking}
        </aside>
      </div>`;
    byId('book-event')?.addEventListener('click', () => {
      if (user) showBooking(event);
      else showAuth('login', () => showBooking(event));
    });
    if (focus) eventView.querySelector('h1').focus({ preventScroll: true });
  } catch (error) {
    if (request !== pageRequest) return;
    eventView.innerHTML = `${backLink}<div class="empty-state"><h2>${escapeHtml(error.message)}</h2></div>`;
  }
}

async function loadRegistrations(request) {
  const list = byId('registration-list');
  if (user) {
    list.className = 'registration-list';
    list.innerHTML = '<p role="status">Loading registrations…</p>';
    try {
      const { registrations } = await api('/registrations');
      if (request !== pageRequest) return;
      if (registrations.length === 0) {
        list.innerHTML = `<div class="empty-state"><h2>No registrations yet</h2>
          <p>Find an event and reserve your first spot.</p>
          <a class="button button-primary" href="#events">Explore events</a></div>`;
        return;
      }
      list.innerHTML = registrations.map((item, index) => {
        const event = item.event;
        const cancelled = item.status === 'cancelled';
        return `
          <article class="registration-row">
            <img src="${imagePath(event)}" alt="" loading="lazy">
            <div>
              <h2><a href="${eventLink(event)}">${escapeHtml(event.title)}</a></h2>
              <p>${formatDate(event)} · ${formatTime(event, event.startsAt)} · ${venue(event)}</p>
            </div>
            <div class="registration-actions">
              <span class="status ${cancelled ? 'status-cancelled' : ''}">${cancelled ? 'Cancelled' : 'Confirmed'}</span>
              ${cancelled ? '' : `<button type="button" class="button button-secondary" data-cancel="${index}">Cancel<span class="sr-only"> ${escapeHtml(event.title)} registration</span></button>`}
            </div>
          </article>`;
      }).join('');
      for (const button of list.querySelectorAll('[data-cancel]')) {
        button.addEventListener('click', () => showCancellation(registrations[Number(button.dataset.cancel)]));
      }
      return;
    } catch (error) {
      if (request !== pageRequest) return;
      if (error.status !== 401) {
        list.innerHTML = `<div class="empty-state"><h2>Registrations couldn’t load</h2>
          <p>${escapeHtml(error.message)}</p></div>`;
        return;
      }
      user = null;
      updateAccount();
    }
  }

  list.innerHTML = `<div class="empty-state"><h2>Sign in to view your registrations</h2>
    <button class="button button-primary" type="button">Sign in</button></div>`;
  list.querySelector('button').addEventListener('click', () => showAuth());
}

async function renderPage(focus = false) {
  const request = ++pageRequest;
  const page = location.hash.slice(1);
  const detail = page.startsWith('event/');
  const managing = page === 'registrations';
  home.hidden = detail || managing;
  eventView.hidden = !detail;
  registrationsView.hidden = !managing;
  byId('explore-link').removeAttribute('aria-current');
  byId('registrations-link').removeAttribute('aria-current');
  byId(managing ? 'registrations-link' : 'explore-link').setAttribute('aria-current', 'page');

  if (focus && page !== 'events') window.scrollTo(0, 0);
  if (detail || managing) {
    await sessionReady;
    if (request !== pageRequest) return;
    if (detail) {
      let slug = page.slice('event/'.length);
      try { slug = decodeURIComponent(slug); } catch { /* The API returns a missing event. */ }
      await loadEvent(slug, request, focus);
    } else {
      document.title = 'My registrations — Gather';
      if (focus) byId('registrations-heading').focus({ preventScroll: true });
      await loadRegistrations(request);
    }
  } else {
    document.title = 'Gather — Find your next event';
    await loadCatalog();
    if (page === 'events' && request === pageRequest) revealCatalog();
  }
}

function showToast(message) {
  const toast = byId('toast');
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
}

function openDialog(markup, submit) {
  dialogContent.innerHTML = markup;
  if (!dialog.open) dialog.showModal();
  const form = dialogContent.querySelector('form');
  (form.querySelector('input') ?? form.querySelector('button')).focus();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const message = form.querySelector('.form-error');
    button.disabled = true;
    message.hidden = true;
    try {
      await submit(Object.fromEntries(new FormData(form)));
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
}

function showAuth(mode = 'login', onSuccess) {
  const signingUp = mode === 'signup';
  const title = signingUp ? 'Create an account' : 'Sign in';
  openDialog(`
    <h2 id="dialog-title">${title}</h2>
    <p class="dialog-copy">${signingUp ? 'Register for events and manage your spots.' : 'Access your account to register for events and manage your spots.'}</p>
    <form class="dialog-form">
      ${signingUp ? '<label>Name<input name="name" autocomplete="name" maxlength="80" required></label>' : ''}
      <label>Email address<input type="email" name="email" autocomplete="email" maxlength="254" required></label>
      <label>Password<input type="password" name="password" autocomplete="${signingUp ? 'new-password' : 'current-password'}"
        ${signingUp ? 'minlength="12" aria-describedby="password-hint"' : ''} maxlength="128" required>
        ${signingUp ? '<small id="password-hint">Use at least 12 characters.</small>' : ''}
      </label>
      <p class="form-error" role="alert" hidden></p>
      <button class="button button-primary" type="submit">${title}</button>
    </form>
    <p class="dialog-switch">${signingUp ? 'Already have an account?' : 'New to Gather?'}
      <button class="text-button" id="switch-auth" type="button">${signingUp ? 'Sign in' : 'Create an account'}</button>
    </p>`, async (data) => {
    ({ user } = await api(`/auth/${mode}`, { method: 'POST', data }));
    updateAccount();
    if (dialog.open && onSuccess) onSuccess();
    else {
      dialog.close();
      await renderPage();
    }
  });
  byId('switch-auth').addEventListener('click', () => showAuth(signingUp ? 'login' : 'signup', onSuccess));
}

function showBooking(event) {
  openDialog(`
    <h2 id="dialog-title">Confirm registration</h2>
    <p class="dialog-copy">Reserve one spot for <strong>${escapeHtml(user.name)}</strong> at
      <strong>${escapeHtml(event.title)}</strong> on ${formatDate(event)}.</p>
    <form class="dialog-form">
      <p class="form-error" role="alert" hidden></p>
      <button class="button button-primary" type="submit">Confirm registration</button>
    </form>`, async () => {
    try {
      await api(`/events/${encodeURIComponent(event.slug)}/registrations`, { method: 'POST', data: {} });
    } catch (error) {
      if (error.status !== 401) throw error;
      user = null;
      updateAccount();
      showAuth('login', () => showBooking(event));
      return;
    }
    dialog.close();
    showToast(`You’re registered for ${event.title}.`);
    await renderPage();
  });
}

function showCancellation(item) {
  openDialog(`
    <h2 id="dialog-title">Cancel registration?</h2>
    <p class="dialog-copy">This will release your spot at <strong>${escapeHtml(item.event.title)}</strong>.</p>
    <form class="dialog-form">
      <p class="form-error" role="alert" hidden></p>
      <div class="dialog-actions">
        <button class="button button-secondary" id="keep-registration" type="button">Keep registration</button>
        <button class="button button-danger" type="submit">Cancel registration</button>
      </div>
    </form>`, async () => {
    try {
      await api(`/registrations/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
    } catch (error) {
      if (error.status !== 401) throw error;
      user = null;
      updateAccount();
      showAuth('login', () => showCancellation(item));
      return;
    }
    dialog.close();
    showToast('Registration cancelled.');
    await renderPage();
  });
  byId('keep-registration').addEventListener('click', () => dialog.close());
}

byId('search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  search = searchInput.value.trim();
  revealCatalog();
  loadCatalog();
});
byId('clear-search').addEventListener('click', () => {
  search = searchInput.value = '';
  loadCatalog();
  byId('events-heading').focus({ preventScroll: true });
});
byId('filters').addEventListener('click', (event) => {
  const button = event.target.closest('[data-category]');
  if (!button || button.dataset.category === category) return;
  byId('filters').querySelector('[aria-pressed="true"]').setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-pressed', 'true');
  category = button.dataset.category;
  loadCatalog();
});
sortInput.addEventListener('change', loadCatalog);

byId('account-button').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  await sessionReady;
  if (!user) {
    showAuth();
    return;
  }
  button.disabled = true;
  try {
    await api('/auth/logout', { method: 'POST', data: {} });
    user = null;
    updateAccount();
    await renderPage();
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
});

document.querySelector('.skip-link').addEventListener('click', (event) => {
  event.preventDefault();
  byId('main').focus();
});
window.addEventListener('hashchange', () => {
  if (dialog.open) dialog.close();
  renderPage(true);
});
renderPage();
