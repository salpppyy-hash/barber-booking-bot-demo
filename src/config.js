const path = require('path');
require('dotenv').config();

const PORT = Number(process.env.PORT) || 3000;
const BOT_TOKEN = (process.env.BOT_TOKEN || '').trim();
const ADMIN_CHAT_ID = (process.env.ADMIN_CHAT_ID || '').trim();
const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim();

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'barbershop.db');

const SERVICES = [
  { id: 'haircut', name: 'Мужская стрижка', price: 1500, priceLabel: '1 500 ₽' },
  { id: 'combo', name: 'Стрижка + борода', price: 2200, priceLabel: '2 200 ₽' },
  { id: 'beard', name: 'Моделирование бороды', price: 1000, priceLabel: '1 000 ₽' },
];

const BARBERS = [
  { id: 'alexey', name: 'Алексей' },
  { id: 'dmitry', name: 'Дмитрий' },
  { id: 'artem', name: 'Артем' },
];

const TIME_SLOTS = [
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
  '18:00',
  '19:00',
  '20:00',
];

const WEEKDAYS_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toLocalDateStr(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function getTodayDateStr() {
  return toLocalDateStr(new Date());
}

function getNextDays(count = 5) {
  const days = [];
  const base = new Date();
  base.setHours(0, 0, 0, 0);

  for (let i = 0; i < count; i += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const dateStr = toLocalDateStr(d);
    const ddmm = `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}`;
    const weekday = WEEKDAYS_RU[d.getDay()];

    let label = `${ddmm} (${weekday})`;
    if (i === 0) label = `Сегодня, ${ddmm} (${weekday})`;
    else if (i === 1) label = `Завтра, ${ddmm} (${weekday})`;

    days.push({
      dateStr,
      label,
      shortLabel: `${ddmm} (${weekday})`,
    });
  }
  return days;
}

function formatDateRu(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) {
    return String(dateStr || '');
  }
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(year, month - 1, day);
  const weekday = WEEKDAYS_RU[d.getDay()];
  return `${pad2(day)}.${pad2(month)}.${year} (${weekday})`;
}

function isSlotInPast(dateStr, timeStr) {
  const now = new Date();
  const todayStr = toLocalDateStr(now);
  if (dateStr < todayStr) return true;
  if (dateStr > todayStr) return false;

  const slotHour = parseInt(String(timeStr).split(':')[0], 10);
  return slotHour <= now.getHours();
}

function getServiceById(id) {
  return SERVICES.find((s) => s.id === id) || null;
}

function getBarberById(id) {
  return BARBERS.find((b) => b.id === id) || null;
}

module.exports = {
  PORT,
  BOT_TOKEN,
  ADMIN_CHAT_ID,
  ADMIN_PASSWORD,
  DATA_DIR,
  DB_PATH,
  SERVICES,
  BARBERS,
  TIME_SLOTS,
  toLocalDateStr,
  getTodayDateStr,
  getNextDays,
  formatDateRu,
  isSlotInPast,
  getServiceById,
  getBarberById,
};
