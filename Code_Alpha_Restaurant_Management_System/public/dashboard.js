const $ = (selector) => document.querySelector(selector);
const signInForm = $('#sign-in-form');
const orderForm = $('#order-form');
const reservationForm = $('#reservation-form');
const salesForm = $('#sales-form');
const stockForm = $('#stock-form');
const message = $('#message');
const reservationMessage = $('#reservation-message');
const dashboardNav = $('#dashboard-nav');
const retryKeys = new WeakMap();
const pageSize = 25;
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const clock = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const orderActions = {
  pending: [['preparing', 'Start preparing'], ['cancelled', 'Cancel']],
  preparing: [['ready', 'Mark ready']],
  ready: [['completed', 'Complete']]
};
const dishPhotos = new Map([
  ['paneer tikka bowl', 'dish-paneer'],
  ['chana masala bowl', 'dish-chana'],
  ['jeera rice', 'dish-rice'],
  ['mango lassi', 'dish-lassi']
]);
const ingredientPhotos = new Map([
  ['basmati rice', 'ingredient-rice'],
  ['paneer', 'ingredient-paneer'],
  ['tomatoes', 'ingredient-tomato'],
  ['cooked chickpeas', 'ingredient-chickpea'],
  ['yogurt', 'ingredient-yogurt'],
  ['mango pulp', 'ingredient-mango']
]);
let session;
let menu = [];
let tables = [];
let orders = [];
let reservations = [];

function notify(text, error = false, target = message) {
  target.textContent = text;
  target.hidden = !text;
  target.classList.toggle('error', error);
}

async function api(path, { method = 'GET', body, key } = {}) {
  const requestSession = session;
  const headers = { Authorization: `Bearer ${requestSession.token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;

  const response = await fetch(`/api${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json();
  if (session !== requestSession) throw new Error('Session changed.');
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

async function run(button, work, feedback = message) {
  const currentSession = session;
  button.disabled = true;
  notify('', false, feedback);
  try {
    await work();
  } catch (error) {
    if (session === currentSession) notify(error.message, true, feedback);
  } finally {
    button.disabled = false;
  }
}

function submit(form, work, feedback = message) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const button = event.submitter ?? form.querySelector('button[type="submit"]');
    run(button, () => work(new FormData(form)), feedback);
  });
}

async function mutate(form, path, method, body) {
  const payload = JSON.stringify([path, body]);
  if (retryKeys.get(form)?.payload !== payload) {
    retryKeys.set(form, { payload, key: crypto.randomUUID() });
  }
  const result = await api(path, { method, body, key: retryKeys.get(form).key });
  retryKeys.delete(form);
  return result;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function badge(status, tone = '') {
  return element('span', status, `badge ${tone}`);
}

function action(label, work) {
  const button = element('button', label, 'secondary');
  button.type = 'button';
  button.addEventListener('click', () => run(button, () => work(button)));
  return button;
}

function row(...values) {
  const line = element('tr');
  for (const value of values) {
    const cell = element('td');
    cell.append(value instanceof Node ? value : String(value));
    line.append(cell);
  }
  return line;
}

function fillRows(id, rows, columns, emptyMessage) {
  if (!rows.length) {
    const empty = row(emptyMessage);
    empty.firstChild.colSpan = columns;
    empty.firstChild.className = 'empty';
    rows = [empty];
  }
  $(id).replaceChildren(...rows);
}

function fillOptions(select, placeholder, entries, label) {
  const selected = select.value;
  select.replaceChildren(new Option(placeholder, ''), ...entries.map((item) => new Option(label(item), item.id)));
  if (entries.some((item) => String(item.id) === selected)) select.value = selected;
}

function statusTone(status) {
  if (status === 'cancelled' || status === 'ended') return 'muted';
  return status === 'pending' ? 'warning' : '';
}

function localDate(value) {
  return clock.format(new Date(value));
}

function tableLabel(table) {
  return `${table.name} · ${table.capacity} seats`;
}

function quantityLabel(quantity, item) {
  return `${quantity.toLocaleString()} ${item.unit}`;
}

function photo(name, className, photos) {
  const frame = element('div', undefined, className);
  const imageClass = photos.get(name.toLowerCase());
  if (imageClass) frame.classList.add('has-photo', imageClass);
  frame.setAttribute('aria-hidden', 'true');
  return frame;
}

function ingredientLabel(item) {
  const label = element('div', undefined, 'ingredient-label');
  label.append(photo(item.name, 'ingredient-photo', ingredientPhotos), element('span', item.name));
  return label;
}

function addOrderLine() {
  const line = element('div', undefined, 'order-line');
  const select = element('select');
  select.name = 'menuItemId';
  select.required = true;
  const menuLabel = element('label', 'Menu item');
  menuLabel.append(select);
  const quantity = element('input');
  Object.assign(quantity, { name: 'quantity', type: 'number', min: 1, max: 100, value: 1, required: true });
  const quantityLabel = element('label', 'Quantity');
  quantityLabel.append(quantity);
  const remove = element('button', 'Remove', 'secondary');
  remove.type = 'button';
  remove.addEventListener('click', () => {
    if ($('#order-lines').children.length > 1) line.remove();
  });
  fillOptions(select, 'Choose an item', menu.filter((item) => item.available),
    (item) => `${item.name} · ${currency.format(item.priceMinor / 100)}`);
  line.append(menuLabel, quantityLabel, remove);
  $('#order-lines').append(line);
}

function resetOrder() {
  orderForm.reset();
  $('#order-lines').replaceChildren();
  addOrderLine();
}

async function loadTables() {
  tables = await api('/tables');
  fillOptions($('#order-table'), 'Takeaway', tables, tableLabel);
  updateReservationTables();
}

function dishCard(item) {
  const card = element('article', undefined, 'card dish-card');
  const body = element('div', undefined, 'dish-body');
  body.append(element('span', item.category, 'dish-category'), element('h3', item.name));
  if (item.description) body.append(element('p', item.description, 'dish-description'));

  const meta = element('div', undefined, 'dish-meta');
  const status = item.active ? item.available ? 'Available' : 'Out of stock' : 'Hidden';
  meta.append(
    element('strong', currency.format(item.priceMinor / 100), 'dish-price'),
    badge(status, item.active ? item.available ? '' : 'warning' : 'muted')
  );
  const buttons = element('div', undefined, 'dish-actions');
  const label = item.active ? 'Hide from menu' : 'Show on menu';
  const toggle = action(label, async () => {
    await api(`/admin/menu/${item.id}`, { method: 'PATCH', body: { active: !item.active } });
    await loadMenu();
    notify(item.active ? 'Menu item hidden.' : 'Menu item shown.');
  });
  toggle.setAttribute('aria-label', `${label} · ${item.name}`);
  buttons.append(toggle);
  body.append(meta, buttons);
  card.append(photo(item.name, 'dish-photo', dishPhotos), body);
  return card;
}

async function loadMenu() {
  menu = await api('/admin/menu');
  const cards = menu.map(dishCard);
  if (cards.length === 0) cards.push(element('p', 'No menu items. Add items through the staff API.', 'card empty'));
  $('#menu-list').replaceChildren(...cards);
  for (const select of document.querySelectorAll('#order-lines select')) {
    fillOptions(select, 'Choose an item', menu.filter((item) => item.available),
      (item) => `${item.name} · ${currency.format(item.priceMinor / 100)}`);
  }
}

async function loadInventory() {
  const stock = await api('/inventory');
  fillOptions($('#stock-item'), 'Choose an ingredient', stock, (item) => `${item.name} (${item.unit})`);
  fillRows('#stock-list', stock.map((item) => row(ingredientLabel(item), quantityLabel(item.quantity, item),
    quantityLabel(item.lowStockThreshold, item), badge(item.lowStock ? 'Low' : 'In stock', item.lowStock ? 'warning' : '')
  )), 4, 'No ingredients. Add inventory through the staff API.');
}

async function loadOverview() {
  const date = salesForm.elements.date.value;
  const [sales, alerts] = await Promise.all([
    api(`/reports/daily-sales?date=${encodeURIComponent(date)}`), api('/reports/stock-alerts')
  ]);
  $('#sales').textContent = currency.format(sales.salesMinor / 100);
  $('#completed-count').textContent = sales.completedOrders;
  $('#alert-count').textContent = alerts.length;
  fillRows('#alerts-list', alerts.map((item) => row(ingredientLabel(item), quantityLabel(item.quantity, item),
    quantityLabel(item.lowStockThreshold, item))), 3, 'No ingredients below or at their stock threshold.');
}

function orderRow(order) {
  const buttons = element('div', undefined, 'actions');
  const details = row('');
  details.firstChild.colSpan = 6;
  details.hidden = true;
  buttons.append(action('View items', async (button) => {
    if (details.hidden && !details.firstChild.firstElementChild) {
      const fullOrder = await api(`/orders/${order.id}`);
      const list = element('ul');
      for (const item of fullOrder.items) {
        list.append(element('li', `${item.quantity} × ${item.name} · ${currency.format(item.unitPriceMinor / 100)} each`));
      }
      details.firstChild.replaceChildren(list);
    }
    details.hidden = !details.hidden;
    button.textContent = details.hidden ? 'View items' : 'Hide items';
    button.setAttribute('aria-expanded', String(!details.hidden));
  }));
  for (const [status, label] of orderActions[order.status] ?? []) {
    buttons.append(action(label, async () => {
      await api(`/orders/${order.id}/status`, { method: 'PATCH', body: { status } });
      await Promise.all([loadOrders(), loadMenu(), loadInventory(), loadOverview()]);
      notify(`Order #${order.id} is ${status}.`);
    }));
  }
  return [row(`#${order.id}`, order.tableName ?? 'Takeaway', localDate(order.createdAt),
    currency.format(order.totalMinor / 100), badge(order.status, statusTone(order.status)), buttons), details];
}

async function loadOrders(older = false) {
  const cursor = older ? `&beforeId=${orders.at(-1).id}` : '';
  const page = await api(`/orders?limit=${pageSize}${cursor}`);
  orders = older ? [...orders, ...page] : page;
  fillRows('#order-list', orders.flatMap(orderRow), 6, 'No orders have been placed.');
  $('#more-orders').hidden = page.length < pageSize;
}

function reservationRow(booking) {
  const buttons = element('div', undefined, 'actions');
  const status = booking.status === 'confirmed' && Date.parse(booking.endsAt) <= Date.now()
    ? 'ended' : booking.status;
  if (status === 'confirmed') {
    buttons.append(action('Cancel', async () => {
      await api(`/reservations/${booking.id}`, { method: 'PATCH', body: { status: 'cancelled' } });
      await loadReservations();
      updateReservationTables();
      notify(`Reservation #${booking.id} cancelled.`);
    }));
  }
  return row(booking.guestName, booking.tableName, booking.partySize, localDate(booking.startsAt),
    localDate(booking.endsAt), badge(status, statusTone(status)), buttons);
}

async function loadReservations(older = false) {
  const cursor = older ? `&beforeId=${reservations.at(-1).id}` : '';
  const page = await api(`/reservations?limit=${pageSize}${cursor}`);
  reservations = older ? [...reservations, ...page] : page;
  fillRows('#reservation-list', reservations.map(reservationRow), 7, 'No reservations have been made.');
  $('#more-reservations').hidden = page.length < pageSize;
}

function updateReservationTables(choices = tables) {
  const partySize = Number(reservationForm.elements.partySize.value);
  fillOptions($('#reservation-table'), 'Best available', choices.filter((table) => table.capacity >= partySize),
    tableLabel);
}

function resetReservation() {
  const quarterHour = 15 * 60_000;
  const nextSlot = Math.ceil((Date.now() + 5 * 60_000) / quarterHour) * quarterHour;
  const toLocalInput = (timestamp) => {
    const date = new Date(timestamp);
    return new Date(timestamp - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  };
  reservationForm.reset();
  reservationForm.elements.startsAt.value = toLocalInput(nextSlot);
  reservationForm.elements.endsAt.value = toLocalInput(nextSlot + 60 * 60_000);
  updateReservationTables();
}

function reservationDates(data) {
  const startsAt = new Date(data.get('startsAt'));
  const endsAt = new Date(data.get('endsAt'));
  const partySize = Number(data.get('partySize'));

  if (startsAt <= new Date()) throw new Error('Choose a start time after the current local time.');
  if (endsAt <= startsAt) throw new Error('Choose an end time after the start time.');
  if (tables.length === 0) throw new Error('No tables are configured.');
  if (!tables.some((table) => table.capacity >= partySize)) {
    const maxCapacity = Math.max(...tables.map((table) => table.capacity));
    throw new Error(`The largest table seats ${maxCapacity} guests. Choose a smaller party size.`);
  }
  return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), partySize };
}

function showSection() {
  const links = [...dashboardNav.querySelectorAll('a')];
  const current = links.find((link) => link.hash === location.hash) ?? links[0];
  for (const link of links) {
    const selected = link === current;
    if (selected) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    document.getElementById(link.hash.slice(1)).hidden = !selected;
  }
  window.scrollTo(0, 0);
}

function clearSession() {
  session = undefined;
  menu = [];
  tables = [];
  orders = [];
  reservations = [];
  for (const id of ['#order-list', '#reservation-list', '#stock-list', '#alerts-list', '#menu-list']) {
    $(id).replaceChildren();
  }
  for (const id of ['#stock-item', '#order-table', '#reservation-table', '#order-lines']) {
    $(id).replaceChildren();
  }
  for (const id of ['#sales', '#completed-count', '#alert-count']) $(id).textContent = '—';
  for (const form of [signInForm, orderForm, reservationForm, stockForm]) {
    form.reset();
    retryKeys.delete(form);
  }
  notify('', false, reservationMessage);
  $('#dashboard').hidden = true;
  dashboardNav.hidden = true;
  $('#sign-out').hidden = true;
  $('#sign-in').hidden = false;
}

signInForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter ?? signInForm.querySelector('button');
  button.disabled = true;
  notify('');
  session = { token: signInForm.elements.token.value.trim() };
  try {
    await Promise.all([loadOverview(), loadTables(), loadMenu(), loadInventory(), loadOrders(), loadReservations()]);
    resetOrder();
    resetReservation();
    signInForm.reset();
    $('#sign-in').hidden = true;
    $('#dashboard').hidden = false;
    dashboardNav.hidden = false;
    $('#sign-out').hidden = false;
    showSection();
    dashboardNav.querySelector('a[aria-current]').focus();
  } catch (error) {
    clearSession();
    notify(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$('#sign-out').addEventListener('click', () => {
  clearSession();
  notify('');
  signInForm.elements.token.focus();
});
window.addEventListener('hashchange', showSection);
document.addEventListener('click', (event) => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey ||
      event.shiftKey) return;
  event.preventDefault();
  if (link.hash !== location.hash) history.pushState(null, '', link.hash);
  showSection();
});
$('#back-to-top').addEventListener('click', () => {
  window.scrollTo(0, 0);
  $('.site-header .brand').focus({ preventScroll: true });
});
$('#add-line').addEventListener('click', () => {
  if ($('#order-lines').children.length < 50) addOrderLine();
});
$('#more-orders').addEventListener('click', (event) => run(event.currentTarget, () => loadOrders(true)));
$('#more-reservations').addEventListener('click', (event) => run(event.currentTarget, () => loadReservations(true)));

submit(salesForm, loadOverview);
submit(orderForm, async (data) => {
  const quantities = data.getAll('quantity');
  const items = data.getAll('menuItemId').map((id, index) => ({
    menuItemId: Number(id), quantity: Number(quantities[index])
  }));
  const order = await mutate(orderForm, '/orders', 'POST', {
    tableId: Number(data.get('tableId')) || null, items
  });
  resetOrder();
  await Promise.all([loadOrders(), loadMenu(), loadInventory(), loadOverview()]);
  notify(`Order #${order.id} placed.`);
});
submit(reservationForm, async (data) => {
  const booking = await mutate(reservationForm, '/reservations', 'POST', {
    ...reservationDates(data), guestName: data.get('guestName'), tableId: Number(data.get('tableId')) || null
  });
  resetReservation();
  notify(`${booking.tableName} reserved for ${booking.guestName}.`, false, reservationMessage);
  await loadReservations();
}, reservationMessage);
submit(stockForm, async (data) => {
  const stock = await mutate(stockForm, `/inventory/${data.get('id')}`, 'PATCH', { delta: Number(data.get('delta')) });
  stockForm.elements.delta.value = '';
  await Promise.all([loadInventory(), loadMenu(), loadOverview()]);
  notify(`${stock.name} now has ${quantityLabel(stock.quantity, stock)} on hand.`);
});

const availabilityFields = ['startsAt', 'endsAt', 'partySize'];
for (const name of availabilityFields) {
  reservationForm.elements[name].addEventListener('input', () => {
    notify('', false, reservationMessage);
    updateReservationTables();
  });
}
$('#check-tables').addEventListener('click', (event) => {
  for (const name of availabilityFields) {
    if (!reservationForm.elements[name].reportValidity()) return;
  }
  run(event.currentTarget, async () => {
    const inputs = new FormData(reservationForm);
    const query = new URLSearchParams(reservationDates(inputs));
    const available = await api(`/tables/availability?${query}`);
    if (availabilityFields.some((name) => reservationForm.elements[name].value !== inputs.get(name))) return;
    updateReservationTables(available);
    const text = available.length === 1 ? `${available[0].name} is available for this time.`
      : `${available.length} matching tables are available for this time.`;
    notify(available.length ? text : 'No matching tables are available. Try a different time.',
      !available.length, reservationMessage);
  }, reservationMessage);
});
salesForm.elements.date.value = new Date().toISOString().slice(0, 10);
