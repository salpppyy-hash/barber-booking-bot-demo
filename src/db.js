const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const {
  DATA_DIR,
  DB_PATH,
  BARBERS,
  TIME_SLOTS,
  isSlotInPast,
} = require('./config');

let db = null;

function ensureDb() {
  if (!db) {
    throw new Error('Database has not been initialized. Call initDb() first.');
  }
  return db;
}

function saveDb() {
  const instance = ensureDb();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const data = instance.export();
  const buffer = Buffer.from(data);
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, DB_PATH);
}

function queryAll(sql, params = []) {
  const instance = ensureDb();
  const stmt = instance.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    return rows;
  } finally {
    stmt.free();
  }
}

function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows[0] || null;
}

function runSql(sql, params = []) {
  const instance = ensureDb();
  const stmt = instance.prepare(sql);
  try {
    stmt.bind(params);
    stmt.step();
  } finally {
    stmt.free();
  }
}

async function initDb() {
  if (db) return db;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const SQL = await initSqlJs();

  const fileExists = fs.existsSync(DB_PATH);
  if (fileExists) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      telegram_id TEXT NOT NULL,
      telegram_username TEXT DEFAULT '',
      client_name TEXT NOT NULL,
      client_phone TEXT NOT NULL,
      service_id TEXT NOT NULL,
      service_name TEXT NOT NULL,
      service_price INTEGER NOT NULL,
      barber_id TEXT NOT NULL,
      barber_name TEXT NOT NULL,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      cancelled_by TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      cancelled_at TEXT DEFAULT ''
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_active_slot
      ON bookings(barber_id, date, time)
      WHERE status = 'active';

    CREATE INDEX IF NOT EXISTS idx_bookings_telegram_status
      ON bookings(telegram_id, status);

    CREATE INDEX IF NOT EXISTS idx_bookings_date_barber
      ON bookings(date, barber_id);

    CREATE TABLE IF NOT EXISTS blocked_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      barber_id TEXT NOT NULL,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(barber_id, date, time)
    );
  `);

  saveDb();
  return db;
}

function getOccupiedTimes(barberId, date) {
  const booked = queryAll(
    `SELECT time FROM bookings WHERE barber_id = ? AND date = ? AND status = 'active'`,
    [barberId, date]
  );
  const blocked = queryAll(
    `SELECT time FROM blocked_slots WHERE barber_id = ? AND date = ?`,
    [barberId, date]
  );
  const set = new Set();
  for (const row of booked) set.add(row.time);
  for (const row of blocked) set.add(row.time);
  return set;
}

function getAvailableSlots(barberId, date) {
  const occupied = getOccupiedTimes(barberId, date);
  return TIME_SLOTS.filter(
    (time) => !occupied.has(time) && !isSlotInPast(date, time)
  );
}

function isSlotAvailable(barberId, date, time) {
  if (!TIME_SLOTS.includes(time) || isSlotInPast(date, time)) {
    return false;
  }
  const booked = queryOne(
    `SELECT id FROM bookings WHERE barber_id = ? AND date = ? AND time = ? AND status = 'active'`,
    [barberId, date, time]
  );
  if (booked) return false;

  const blocked = queryOne(
    `SELECT id FROM blocked_slots WHERE barber_id = ? AND date = ? AND time = ?`,
    [barberId, date, time]
  );
  return !blocked;
}

function createBooking({
  telegramId,
  telegramUsername = '',
  clientName,
  clientPhone,
  serviceId,
  serviceName,
  servicePrice,
  barberId,
  barberName,
  date,
  time,
}) {
  if (!isSlotAvailable(barberId, date, time)) {
    const err = new Error('Selected time slot is no longer available.');
    err.code = 'SLOT_UNAVAILABLE';
    throw err;
  }

  const nowIso = new Date().toISOString();
  try {
    runSql(
      `INSERT INTO bookings (
        telegram_id, telegram_username, client_name, client_phone,
        service_id, service_name, service_price,
        barber_id, barber_name, date, time, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
      [
        String(telegramId),
        telegramUsername || '',
        clientName,
        clientPhone,
        serviceId,
        serviceName,
        Number(servicePrice),
        barberId,
        barberName,
        date,
        time,
        nowIso,
      ]
    );
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE constraint failed')) {
      const err = new Error('Selected time slot is already booked.');
      err.code = 'SLOT_UNAVAILABLE';
      throw err;
    }
    throw e;
  }

  const row = queryOne(`SELECT * FROM bookings WHERE id = last_insert_rowid()`);
  saveDb();
  return row;
}

function getBookingById(id) {
  return queryOne(`SELECT * FROM bookings WHERE id = ?`, [Number(id)]);
}

function getActiveBookingsByTelegramId(telegramId) {
  return queryAll(
    `SELECT * FROM bookings
     WHERE telegram_id = ? AND status = 'active'
     ORDER BY date ASC, time ASC, id ASC`,
    [String(telegramId)]
  );
}

function cancelBooking(id, { telegramId = null, cancelledBy = 'client' } = {}) {
  const bookingId = Number(id);
  const existing = telegramId !== null
    ? queryOne(
        `SELECT * FROM bookings WHERE id = ? AND telegram_id = ? AND status = 'active'`,
        [bookingId, String(telegramId)]
      )
    : queryOne(
        `SELECT * FROM bookings WHERE id = ? AND status = 'active'`,
        [bookingId]
      );

  if (!existing) {
    return null;
  }

  const nowIso = new Date().toISOString();
  runSql(
    `UPDATE bookings
     SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?
     WHERE id = ?`,
    [cancelledBy, nowIso, bookingId]
  );

  saveDb();
  return getBookingById(bookingId);
}

function getBookings({ date = '', barberId = '', status = '' } = {}) {
  const conditions = [];
  const params = [];

  if (date) {
    conditions.push('date = ?');
    params.push(date);
  }
  if (barberId) {
    conditions.push('barber_id = ?');
    params.push(barberId);
  }
  if (status) {
    conditions.push('status = ?');
    params.push(status);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return queryAll(
    `SELECT * FROM bookings ${whereClause} ORDER BY date DESC, time ASC, id DESC`,
    params
  );
}

function getSlotGrid(date, barberFilter = '') {
  const activeBookings = queryAll(
    `SELECT * FROM bookings WHERE date = ? AND status = 'active'`,
    [date]
  );
  const blocked = queryAll(
    `SELECT * FROM blocked_slots WHERE date = ?`,
    [date]
  );

  const bookingMap = new Map();
  for (const b of activeBookings) {
    bookingMap.set(`${b.barber_id}__${b.time}`, b);
  }

  const blockedSet = new Set();
  for (const bl of blocked) {
    blockedSet.add(`${bl.barber_id}__${bl.time}`);
  }

  const barbers = barberFilter
    ? BARBERS.filter((b) => b.id === barberFilter)
    : BARBERS;

  return barbers.map((barber) => ({
    barber,
    slots: TIME_SLOTS.map((time) => {
      const key = `${barber.id}__${time}`;
      const booking = bookingMap.get(key) || null;
      const isBlocked = blockedSet.has(key);
      let state = 'free';
      if (booking) state = 'booked';
      else if (isBlocked) state = 'blocked';

      return {
        time,
        state,
        booking,
      };
    }),
  }));
}

function blockSlot(barberId, date, time) {
  if (!BARBERS.some((b) => b.id === barberId) || !TIME_SLOTS.includes(time)) {
    return { ok: false, reason: 'INVALID_SLOT' };
  }

  const existingBooking = queryOne(
    `SELECT id FROM bookings WHERE barber_id = ? AND date = ? AND time = ? AND status = 'active'`,
    [barberId, date, time]
  );
  if (existingBooking) {
    return { ok: false, reason: 'BOOKED' };
  }

  runSql(
    `INSERT OR IGNORE INTO blocked_slots (barber_id, date, time, created_at)
     VALUES (?, ?, ?, ?)`,
    [barberId, date, time, new Date().toISOString()]
  );
  saveDb();
  return { ok: true };
}

function unblockSlot(barberId, date, time) {
  runSql(
    `DELETE FROM blocked_slots WHERE barber_id = ? AND date = ? AND time = ?`,
    [barberId, date, time]
  );
  saveDb();
  return { ok: true };
}

module.exports = {
  initDb,
  saveDb,
  getOccupiedTimes,
  getAvailableSlots,
  isSlotAvailable,
  createBooking,
  getBookingById,
  getActiveBookingsByTelegramId,
  cancelBooking,
  getBookings,
  getSlotGrid,
  blockSlot,
  unblockSlot,
};
