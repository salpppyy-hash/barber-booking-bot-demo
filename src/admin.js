const crypto = require('crypto');
const express = require('express');
const {
  ADMIN_PASSWORD,
  BARBERS,
  getNextDays,
  getTodayDateStr,
  formatDateRu,
} = require('./config');
const db = require('./db');
const {
  escapeHtml,
  formatPrice,
  notifyAdminCancelledBooking,
  notifyClientBookingCancelled,
} = require('./notifications');

const COOKIE_NAME = 'barber_admin_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret() {
  return ADMIN_PASSWORD ? `barber:${ADMIN_PASSWORD}` : EPHEMERAL_SECRET;
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest();
}

function verifyPassword(inputPassword) {
  if (!ADMIN_PASSWORD) return false;
  return crypto.timingSafeEqual(sha256(inputPassword), sha256(ADMIN_PASSWORD));
}

function signToken(issuedAt) {
  const payload = String(issuedAt);
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || !ADMIN_PASSWORD) return false;
  const parts = String(token).split('.');
  if (parts.length !== 2) return false;

  const [payload, sig] = parts;
  const issuedAt = Number(payload);
  if (!Number.isFinite(issuedAt) || Date.now() - issuedAt > SESSION_TTL_MS) {
    return false;
  }

  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('hex');

  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isAuthenticated(req) {
  const cookies = parseCookies(req.headers.cookie);
  return verifyToken(cookies[COOKIE_NAME]);
}

function requireAuth(req, res, next) {
  if (!isAuthenticated(req)) {
    return res.redirect('/login');
  }
  return next();
}

function buildReturnUrl(query = {}) {
  const params = new URLSearchParams();
  if (query.date) params.set('date', query.date);
  if (query.barber) params.set('barber', query.barber);
  if (query.status) params.set('status', query.status);
  if (query.slotDate) params.set('slotDate', query.slotDate);
  if (query.msg) params.set('msg', query.msg);
  if (query.err) params.set('err', query.err);
  const qs = params.toString();
  return qs ? `/?${qs}` : '/';
}

const COMMON_STYLES = `
  :root {
    --bg: #0b0f17;
    --surface: #131924;
    --surface-2: #1a2232;
    --border: #263145;
    --text: #e6edf7;
    --muted: #8b9bb4;
    --accent: #f59e0b;
    --accent-hover: #d97706;
    --green: #22c55e;
    --green-bg: rgba(34, 197, 94, 0.14);
    --red: #ef4444;
    --red-bg: rgba(239, 68, 68, 0.14);
    --amber-bg: rgba(245, 158, 11, 0.14);
    --slate-bg: rgba(148, 163, 184, 0.14);
    --radius: 12px;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.5;
  }
  a { color: var(--accent); text-decoration: none; }
  .container {
    max-width: 1200px;
    margin: 0 auto;
    padding: 20px 16px 48px;
  }
  .topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 20px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--border);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 1.35rem;
    font-weight: 700;
  }
  .brand-badge {
    background: var(--amber-bg);
    color: var(--accent);
    border: 1px solid rgba(245, 158, 11, 0.35);
    border-radius: 8px;
    padding: 4px 10px;
    font-size: 0.78rem;
    font-weight: 600;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 18px;
    margin-bottom: 20px;
  }
  .card-title {
    margin: 0 0 14px;
    font-size: 1.08rem;
    font-weight: 600;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 12px;
    margin-bottom: 20px;
  }
  .stat-box {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 14px 16px;
  }
  .stat-label {
    color: var(--muted);
    font-size: 0.82rem;
  }
  .stat-value {
    font-size: 1.55rem;
    font-weight: 700;
    margin-top: 4px;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: flex-end;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 150px;
    flex: 1 1 160px;
  }
  .field label {
    font-size: 0.8rem;
    color: var(--muted);
    font-weight: 500;
  }
  input, select {
    background: var(--surface-2);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 9px 12px;
    font-size: 0.92rem;
    outline: none;
  }
  input:focus, select:focus {
    border-color: var(--accent);
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border: 1px solid transparent;
    border-radius: 8px;
    padding: 9px 14px;
    font-size: 0.88rem;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s, opacity 0.15s;
    color: var(--text);
    background: var(--surface-2);
    border-color: var(--border);
  }
  .btn:hover { border-color: var(--muted); }
  .btn-primary {
    background: var(--accent);
    color: #111827;
    border-color: var(--accent);
  }
  .btn-primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
  .btn-danger {
    background: var(--red-bg);
    color: #fca5a5;
    border-color: rgba(239, 68, 68, 0.35);
  }
  .btn-danger:hover { background: rgba(239, 68, 68, 0.25); }
  .btn-sm { padding: 5px 10px; font-size: 0.8rem; }
  .alert {
    padding: 11px 14px;
    border-radius: 8px;
    margin-bottom: 16px;
    font-size: 0.9rem;
    border: 1px solid transparent;
  }
  .alert-success {
    background: var(--green-bg);
    border-color: rgba(34, 197, 94, 0.35);
    color: #86efac;
  }
  .alert-error {
    background: var(--red-bg);
    border-color: rgba(239, 68, 68, 0.35);
    color: #fca5a5;
  }
  .quick-dates {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }
  .chip {
    padding: 5px 10px;
    border-radius: 999px;
    font-size: 0.8rem;
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--muted);
  }
  .chip:hover, .chip.active {
    color: var(--accent);
    border-color: var(--accent);
  }
  .table-wrap {
    overflow-x: auto;
    border-radius: 8px;
    border: 1px solid var(--border);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    min-width: 760px;
    font-size: 0.9rem;
  }
  th, td {
    text-align: left;
    padding: 11px 12px;
    border-bottom: 1px solid var(--border);
    vertical-align: middle;
  }
  th {
    background: var(--surface-2);
    color: var(--muted);
    font-weight: 600;
    font-size: 0.8rem;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  tr:last-child td { border-bottom: none; }
  tr:hover td { background: rgba(255, 255, 255, 0.02); }
  .badge {
    display: inline-block;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 0.78rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .badge-active {
    background: var(--green-bg);
    color: #86efac;
    border: 1px solid rgba(34, 197, 94, 0.3);
  }
  .badge-cancelled {
    background: var(--slate-bg);
    color: var(--muted);
    border: 1px solid rgba(148, 163, 184, 0.25);
  }
  .slots-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: 14px;
  }
  .barber-col {
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px;
  }
  .barber-name {
    font-weight: 700;
    margin-bottom: 12px;
    font-size: 1rem;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .slot-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .slot-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface);
  }
  .slot-item.free { border-color: rgba(34, 197, 94, 0.3); }
  .slot-item.blocked { border-color: rgba(245, 158, 11, 0.35); background: rgba(245, 158, 11, 0.06); }
  .slot-item.booked { border-color: rgba(239, 68, 68, 0.35); background: rgba(239, 68, 68, 0.06); }
  .slot-meta {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .slot-time { font-weight: 700; font-size: 0.92rem; }
  .slot-desc {
    font-size: 0.78rem;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .empty {
    text-align: center;
    color: var(--muted);
    padding: 28px 12px;
  }
  @media (max-width: 640px) {
    .container { padding: 14px 10px 36px; }
    .card { padding: 14px; }
  }
`;

function renderLoginPage(errorMsg = '') {
  const missingPassword = !ADMIN_PASSWORD;
  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Вход — Барбершоп Админка</title>
  <style>
    ${COMMON_STYLES}
    body {
      display: flex;
      min-height: 100vh;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .login-card {
      width: 100%;
      max-width: 390px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 26px 22px;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.35);
    }
    .login-title {
      margin: 0 0 6px;
      font-size: 1.35rem;
      font-weight: 700;
    }
    .login-sub {
      margin: 0 0 18px;
      color: var(--muted);
      font-size: 0.9rem;
    }
    .login-form {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
  </style>
</head>
<body>
  <div class="login-card">
    <h1 class="login-title">💈 Барбершоп Admin</h1>
    <p class="login-sub">Введите пароль администратора для доступа к записям и слотам.</p>
    ${missingPassword ? '<div class="alert alert-error">ADMIN_PASSWORD не задан в .env файле.</div>' : ''}
    ${errorMsg ? `<div class="alert alert-error">${escapeHtml(errorMsg)}</div>` : ''}
    <form class="login-form" method="POST" action="/login">
      <div class="field">
        <label for="password">Пароль</label>
        <input id="password" name="password" type="password" required autofocus placeholder="••••••••" />
      </div>
      <button class="btn btn-primary" type="submit">Войти</button>
    </form>
  </div>
</body>
</html>`;
}

function renderDashboardPage({
  bookings,
  allActiveCount,
  totalCount,
  filters,
  slotDate,
  slotGrid,
  flashMsg,
  flashErr,
}) {
  const nextDays = getNextDays(5);
  const currentFilters = {
    date: filters.date || '',
    barber: filters.barber || '',
    status: filters.status || '',
    slotDate,
  };

  const hiddenFilterInputs = `
    <input type="hidden" name="filterDate" value="${escapeHtml(currentFilters.date)}" />
    <input type="hidden" name="filterBarber" value="${escapeHtml(currentFilters.barber)}" />
    <input type="hidden" name="filterStatus" value="${escapeHtml(currentFilters.status)}" />
    <input type="hidden" name="slotDate" value="${escapeHtml(slotDate)}" />
  `;

  const bookingsRows = bookings.length === 0
    ? `<tr><td colspan="9" class="empty">Записи не найдены</td></tr>`
    : bookings
        .map((b) => {
          const isActive = b.status === 'active';
          const statusBadge = isActive
            ? '<span class="badge badge-active">Активна</span>'
            : '<span class="badge badge-cancelled">Отменена</span>';
          const actionCell = isActive
            ? `<form method="POST" action="/bookings/${b.id}/cancel" onsubmit="return confirm('Отменить запись #${b.id}?');">
                ${hiddenFilterInputs}
                <button class="btn btn-danger btn-sm" type="submit">Отменить</button>
              </form>`
            : '<span style="color: var(--muted); font-size: 0.82rem;">—</span>';

          const username = b.telegram_username ? ` (@${escapeHtml(b.telegram_username)})` : '';
          return `
            <tr>
              <td>#${b.id}</td>
              <td>${escapeHtml(formatDateRu(b.date))}</td>
              <td><strong>${escapeHtml(b.time)}</strong></td>
              <td>${escapeHtml(b.barber_name)}</td>
              <td>${escapeHtml(b.service_name)}<br><span style="color:var(--muted);font-size:0.8rem;">${formatPrice(b.service_price)}</span></td>
              <td>${escapeHtml(b.client_name)}<span style="color:var(--muted);font-size:0.8rem;">${username}</span></td>
              <td>${escapeHtml(b.client_phone)}</td>
              <td>${statusBadge}</td>
              <td>${actionCell}</td>
            </tr>
          `;
        })
        .join('');

  const slotCols = slotGrid
    .map(({ barber, slots }) => {
      const freeCount = slots.filter((s) => s.state === 'free').length;
      const slotItems = slots
        .map((slot) => {
          if (slot.state === 'booked') {
            return `
              <div class="slot-item booked">
                <div class="slot-meta">
                  <span class="slot-time">${escapeHtml(slot.time)}</span>
                  <span class="slot-desc">Занято: ${escapeHtml(slot.booking.client_name)} (${escapeHtml(slot.booking.service_name)})</span>
                </div>
                <span class="badge badge-cancelled" style="color:#fca5a5;border-color:rgba(239,68,68,0.35);">Запись #${slot.booking.id}</span>
              </div>
            `;
          }
          if (slot.state === 'blocked') {
            return `
              <div class="slot-item blocked">
                <div class="slot-meta">
                  <span class="slot-time">${escapeHtml(slot.time)}</span>
                  <span class="slot-desc" style="color:#fcd34d;">Заблокирован вручную</span>
                </div>
                <form method="POST" action="/slots/unblock">
                  ${hiddenFilterInputs}
                  <input type="hidden" name="barberId" value="${escapeHtml(barber.id)}" />
                  <input type="hidden" name="date" value="${escapeHtml(slotDate)}" />
                  <input type="hidden" name="time" value="${escapeHtml(slot.time)}" />
                  <button class="btn btn-sm" type="submit">Разблокировать</button>
                </form>
              </div>
            `;
          }
          return `
            <div class="slot-item free">
              <div class="slot-meta">
                <span class="slot-time">${escapeHtml(slot.time)}</span>
                <span class="slot-desc" style="color:#86efac;">Свободен</span>
              </div>
              <form method="POST" action="/slots/block">
                ${hiddenFilterInputs}
                <input type="hidden" name="barberId" value="${escapeHtml(barber.id)}" />
                <input type="hidden" name="date" value="${escapeHtml(slotDate)}" />
                <input type="hidden" name="time" value="${escapeHtml(slot.time)}" />
                <button class="btn btn-danger btn-sm" type="submit">Заблокировать</button>
              </form>
            </div>
          `;
        })
        .join('');

      return `
        <div class="barber-col">
          <div class="barber-name">
            <span>💈 ${escapeHtml(barber.name)}</span>
            <span style="font-size:0.8rem;color:var(--muted);font-weight:500;">Свободно: ${freeCount}/${slots.length}</span>
          </div>
          <div class="slot-list">${slotItems}</div>
        </div>
      `;
    })
    .join('');

  const barberOptions = BARBERS.map(
    (b) => `<option value="${escapeHtml(b.id)}" ${filters.barber === b.id ? 'selected' : ''}>${escapeHtml(b.name)}</option>`
  ).join('');

  const quickDateLinks = nextDays
    .map((d) => {
      const active = slotDate === d.dateStr ? 'active' : '';
      const href = buildReturnUrl({ ...currentFilters, slotDate: d.dateStr });
      return `<a class="chip ${active}" href="${escapeHtml(href)}">${escapeHtml(d.label)}</a>`;
    })
    .join('');

  const freeSlotsOnDate = slotGrid.reduce(
    (acc, col) => acc + col.slots.filter((s) => s.state === 'free').length,
    0
  );

  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Панель администратора — Барбершоп</title>
  <style>${COMMON_STYLES}</style>
</head>
<body>
  <div class="container">
    <header class="topbar">
      <div class="brand">
        <span>💈 Барбершоп Admin</span>
        <span class="brand-badge">Онлайн-запись</span>
      </div>
      <form method="POST" action="/logout">
        <button class="btn" type="submit">Выйти</button>
      </form>
    </header>

    ${flashMsg ? `<div class="alert alert-success">${escapeHtml(flashMsg)}</div>` : ''}
    ${flashErr ? `<div class="alert alert-error">${escapeHtml(flashErr)}</div>` : ''}

    <div class="stats-grid">
      <div class="stat-box">
        <div class="stat-label">Активных записей</div>
        <div class="stat-value" style="color: var(--green);">${allActiveCount}</div>
      </div>
      <div class="stat-box">
        <div class="stat-label">Всего записей в базе</div>
        <div class="stat-value">${totalCount}</div>
      </div>
      <div class="stat-box">
        <div class="stat-label">Свободно слотов (${escapeHtml(formatDateRu(slotDate))})</div>
        <div class="stat-value" style="color: var(--accent);">${freeSlotsOnDate}</div>
      </div>
    </div>

    <section class="card">
      <h2 class="card-title">Фильтры записей</h2>
      <form class="filters" method="GET" action="/">
        <input type="hidden" name="slotDate" value="${escapeHtml(slotDate)}" />
        <div class="field">
          <label for="date">Дата</label>
          <input id="date" type="date" name="date" value="${escapeHtml(filters.date)}" />
        </div>
        <div class="field">
          <label for="barber">Мастер</label>
          <select id="barber" name="barber">
            <option value="">Все мастера</option>
            ${barberOptions}
          </select>
        </div>
        <div class="field">
          <label for="status">Статус</label>
          <select id="status" name="status">
            <option value="" ${!filters.status ? 'selected' : ''}>Все статусы</option>
            <option value="active" ${filters.status === 'active' ? 'selected' : ''}>Активные</option>
            <option value="cancelled" ${filters.status === 'cancelled' ? 'selected' : ''}>Отмененные</option>
          </select>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary" type="submit">Применить</button>
          <a class="btn" href="/">Сбросить</a>
        </div>
      </form>
    </section>

    <section class="card">
      <h2 class="card-title">
        <span>📋 Все записи (${bookings.length})</span>
      </h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Дата</th>
              <th>Время</th>
              <th>Мастер</th>
              <th>Услуга</th>
              <th>Клиент</th>
              <th>Телефон</th>
              <th>Статус</th>
              <th>Действие</th>
            </tr>
          </thead>
          <tbody>
            ${bookingsRows}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <div class="card-title">
        <span>🔒 Управление слотами — ${escapeHtml(formatDateRu(slotDate))}</span>
        <form method="GET" action="/" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input type="hidden" name="date" value="${escapeHtml(filters.date)}" />
          <input type="hidden" name="barber" value="${escapeHtml(filters.barber)}" />
          <input type="hidden" name="status" value="${escapeHtml(filters.status)}" />
          <input type="date" name="slotDate" value="${escapeHtml(slotDate)}" />
          <button class="btn btn-sm" type="submit">Показать дату</button>
        </form>
      </div>
      <div class="quick-dates">${quickDateLinks}</div>
      <div style="height:14px;"></div>
      <div class="slots-grid">
        ${slotCols}
      </div>
    </section>
  </div>
</body>
</html>`;
}

function createAdminApp() {
  const app = express();
  app.use(express.urlencoded({ extended: false }));

  app.get('/login', (req, res) => {
    if (isAuthenticated(req)) {
      return res.redirect('/');
    }
    return res.send(renderLoginPage());
  });

  app.post('/login', (req, res) => {
    const password = String(req.body.password || '');
    if (!verifyPassword(password)) {
      return res.status(401).send(renderLoginPage('Неверный пароль.'));
    }

    const token = signToken(Date.now());
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; SameSite=Lax`
    );
    return res.redirect('/');
  });

  app.post('/logout', (req, res) => {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`
    );
    return res.redirect('/login');
  });

  app.get('/', requireAuth, (req, res) => {
    const date = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const barber = typeof req.query.barber === 'string' ? req.query.barber.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const rawSlotDate = typeof req.query.slotDate === 'string' ? req.query.slotDate.trim() : '';
    const slotDate = /^\d{4}-\d{2}-\d{2}$/.test(rawSlotDate)
      ? rawSlotDate
      : (/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getTodayDateStr());

    const bookings = db.getBookings({ date, barberId: barber, status });
    const allBookings = db.getBookings();
    const allActiveCount = allBookings.filter((b) => b.status === 'active').length;
    const slotGrid = db.getSlotGrid(slotDate, barber);

    return res.send(
      renderDashboardPage({
        bookings,
        allActiveCount,
        totalCount: allBookings.length,
        filters: { date, barber, status },
        slotDate,
        slotGrid,
        flashMsg: typeof req.query.msg === 'string' ? req.query.msg : '',
        flashErr: typeof req.query.err === 'string' ? req.query.err : '',
      })
    );
  });

  app.post('/bookings/:id/cancel', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    const cancelled = db.cancelBooking(id, { cancelledBy: 'admin' });

    const redirectBase = {
      date: req.body.filterDate || '',
      barber: req.body.filterBarber || '',
      status: req.body.filterStatus || '',
      slotDate: req.body.slotDate || '',
    };

    if (!cancelled) {
      return res.redirect(
        buildReturnUrl({ ...redirectBase, err: 'Запись не найдена или уже отменена.' })
      );
    }

    await notifyAdminCancelledBooking(cancelled, 'администратором (веб-панель)');
    await notifyClientBookingCancelled(cancelled);

    return res.redirect(
      buildReturnUrl({ ...redirectBase, msg: `Запись #${cancelled.id} отменена, слот освобожден.` })
    );
  });

  app.post('/slots/block', requireAuth, (req, res) => {
    const { barberId, date, time } = req.body;
    const result = db.blockSlot(barberId, date, time);

    const redirectBase = {
      date: req.body.filterDate || '',
      barber: req.body.filterBarber || '',
      status: req.body.filterStatus || '',
      slotDate: req.body.slotDate || date || '',
    };

    if (!result.ok) {
      const errText =
        result.reason === 'BOOKED'
          ? 'Нельзя заблокировать слот — на него уже есть активная запись.'
          : 'Некорректные параметры слота.';
      return res.redirect(buildReturnUrl({ ...redirectBase, err: errText }));
    }

    return res.redirect(
      buildReturnUrl({ ...redirectBase, msg: `Слот ${time} (${formatDateRu(date)}) заблокирован.` })
    );
  });

  app.post('/slots/unblock', requireAuth, (req, res) => {
    const { barberId, date, time } = req.body;
    db.unblockSlot(barberId, date, time);

    const redirectBase = {
      date: req.body.filterDate || '',
      barber: req.body.filterBarber || '',
      status: req.body.filterStatus || '',
      slotDate: req.body.slotDate || date || '',
    };

    return res.redirect(
      buildReturnUrl({ ...redirectBase, msg: `Слот ${time} (${formatDateRu(date)}) разблокирован.` })
    );
  });

  return app;
}

module.exports = {
  createAdminApp,
};
