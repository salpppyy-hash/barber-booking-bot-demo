const { ADMIN_CHAT_ID, formatDateRu } = require('./config');

let botApi = null;

function setBotApi(api) {
  botApi = api;
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatPrice(price) {
  return `${Number(price).toLocaleString('ru-RU')} ₽`;
}

async function safeSendMessage(chatId, text) {
  if (!botApi || !chatId) return;
  try {
    await botApi.sendMessage(chatId, text, { parse_mode: 'HTML' });
  } catch (err) {
    console.error(`[Telegram] Failed to send message to ${chatId}:`, err.message);
  }
}

async function notifyAdminNewBooking(booking) {
  if (!ADMIN_CHAT_ID) return;
  const usernamePart = booking.telegram_username
    ? ` (@${escapeHtml(booking.telegram_username)})`
    : '';

  const text = [
    '🆕 <b>Новая запись!</b>',
    '',
    `📋 <b>ID:</b> #${booking.id}`,
    `✂️ <b>Услуга:</b> ${escapeHtml(booking.service_name)} (${formatPrice(booking.service_price)})`,
    `💈 <b>Мастер:</b> ${escapeHtml(booking.barber_name)}`,
    `📅 <b>Дата:</b> ${escapeHtml(formatDateRu(booking.date))}`,
    `🕒 <b>Время:</b> ${escapeHtml(booking.time)}`,
    `👤 <b>Клиент:</b> ${escapeHtml(booking.client_name)}${usernamePart}`,
    `📞 <b>Телефон:</b> ${escapeHtml(booking.client_phone)}`,
  ].join('\n');

  await safeSendMessage(ADMIN_CHAT_ID, text);
}

async function notifyAdminCancelledBooking(booking, cancelledByLabel = 'клиентом') {
  if (!ADMIN_CHAT_ID) return;
  const text = [
    '❌ <b>Запись отменена</b>',
    '',
    `📋 <b>ID:</b> #${booking.id}`,
    `🔹 <b>Кем отменена:</b> ${escapeHtml(cancelledByLabel)}`,
    `✂️ <b>Услуга:</b> ${escapeHtml(booking.service_name)}`,
    `💈 <b>Мастер:</b> ${escapeHtml(booking.barber_name)}`,
    `📅 <b>Дата:</b> ${escapeHtml(formatDateRu(booking.date))}`,
    `🕒 <b>Время:</b> ${escapeHtml(booking.time)}`,
    `👤 <b>Клиент:</b> ${escapeHtml(booking.client_name)}`,
    `📞 <b>Телефон:</b> ${escapeHtml(booking.client_phone)}`,
  ].join('\n');

  await safeSendMessage(ADMIN_CHAT_ID, text);
}

async function notifyClientBookingCancelled(booking) {
  if (!booking || !booking.telegram_id) return;
  const text = [
    '⚠️ <b>Ваша запись была отменена администратором</b>',
    '',
    `✂️ <b>Услуга:</b> ${escapeHtml(booking.service_name)}`,
    `💈 <b>Мастер:</b> ${escapeHtml(booking.barber_name)}`,
    `📅 <b>Дата:</b> ${escapeHtml(formatDateRu(booking.date))}`,
    `🕒 <b>Время:</b> ${escapeHtml(booking.time)}`,
    '',
    'Вы можете выбрать другое удобное время через команду /start.',
  ].join('\n');

  await safeSendMessage(booking.telegram_id, text);
}

module.exports = {
  setBotApi,
  escapeHtml,
  formatPrice,
  notifyAdminNewBooking,
  notifyAdminCancelledBooking,
  notifyClientBookingCancelled,
};
