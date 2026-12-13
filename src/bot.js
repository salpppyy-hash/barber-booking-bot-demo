const { Bot, InlineKeyboard } = require('grammy');
const {
  BOT_TOKEN,
  SERVICES,
  BARBERS,
  getNextDays,
  formatDateRu,
  getServiceById,
  getBarberById,
} = require('./config');
const db = require('./db');
const {
  setBotApi,
  escapeHtml,
  formatPrice,
  notifyAdminNewBooking,
  notifyAdminCancelledBooking,
} = require('./notifications');

function buildMainMenuKeyboard() {
  return new InlineKeyboard()
    .text('✂️ Записаться', 'menu:book')
    .row()
    .text('📋 Моя запись', 'menu:my');
}

function buildServicesKeyboard() {
  const kb = new InlineKeyboard();
  for (const service of SERVICES) {
    kb.text(`${service.name} — ${service.priceLabel}`, `book:service:${service.id}`).row();
  }
  kb.text('◀️ В главное меню', 'menu:home');
  return kb;
}

function buildBarbersKeyboard() {
  const kb = new InlineKeyboard();
  for (const barber of BARBERS) {
    kb.text(`💈 ${barber.name}`, `book:barber:${barber.id}`).row();
  }
  kb.text('◀️ Назад к услугам', 'book:back:service');
  return kb;
}

function buildDatesKeyboard() {
  const kb = new InlineKeyboard();
  const days = getNextDays(5);
  for (const day of days) {
    kb.text(`📅 ${day.label}`, `book:date:${day.dateStr}`).row();
  }
  kb.text('◀️ Назад к мастерам', 'book:back:barber');
  return kb;
}

function buildTimesKeyboard(slots) {
  const kb = new InlineKeyboard();
  slots.forEach((slot, idx) => {
    kb.text(`🕒 ${slot}`, `book:time:${slot}`);
    if ((idx + 1) % 3 === 0) {
      kb.row();
    }
  });
  if (slots.length % 3 !== 0) {
    kb.row();
  }
  kb.text('◀️ Назад к датам', 'book:back:date');
  return kb;
}

function buildConfirmKeyboard() {
  return new InlineKeyboard()
    .text('✅ Подтвердить запись', 'book:confirm')
    .row()
    .text('🕒 Изменить время', 'book:back:time')
    .row()
    .text('❌ Отменить', 'menu:home');
}

function buildCancelWizardKeyboard() {
  return new InlineKeyboard().text('❌ Отменить запись', 'menu:home');
}

function buildWelcomeText() {
  return [
    '💈 <b>Добро пожаловать в барбершоп!</b>',
    '',
    'Здесь вы можете быстро записаться на стрижку или моделирование бороды онлайн, а также посмотреть или отменить свою активную запись.',
    '',
    'Выберите действие:',
  ].join('\n');
}

function formatBookingDetails(state) {
  return [
    `✂️ <b>Услуга:</b> ${escapeHtml(state.serviceName)} — ${formatPrice(state.servicePrice)}`,
    `💈 <b>Мастер:</b> ${escapeHtml(state.barberName)}`,
    `📅 <b>Дата:</b> ${escapeHtml(formatDateRu(state.date))}`,
    `🕒 <b>Время:</b> ${escapeHtml(state.time)}`,
    `👤 <b>Имя:</b> ${escapeHtml(state.clientName)}`,
    `📞 <b>Телефон:</b> ${escapeHtml(state.clientPhone)}`,
  ].join('\n');
}

async function editOrReply(ctx, text, replyMarkup) {
  const opts = {
    parse_mode: 'HTML',
    reply_markup: replyMarkup,
  };
  if (ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, opts);
      return;
    } catch (err) {
      if (String(err.description || err.message || '').includes('message is not modified')) {
        return;
      }
    }
  }
  await ctx.reply(text, opts);
}

async function renderTimeStep(ctx, state) {
  const slots = db.getAvailableSlots(state.barberId, state.date);
  if (slots.length === 0) {
    await editOrReply(
      ctx,
      [
        `💈 Мастер: <b>${escapeHtml(state.barberName)}</b>`,
        `📅 Дата: <b>${escapeHtml(formatDateRu(state.date))}</b>`,
        '',
        '😔 К сожалению, на эту дату нет свободных слотов. Выберите другую дату:',
      ].join('\n'),
      buildDatesKeyboard()
    );
    return;
  }

  state.step = 'time';
  await editOrReply(
    ctx,
    [
      `✂️ Услуга: <b>${escapeHtml(state.serviceName)}</b> (${formatPrice(state.servicePrice)})`,
      `💈 Мастер: <b>${escapeHtml(state.barberName)}</b>`,
      `📅 Дата: <b>${escapeHtml(formatDateRu(state.date))}</b>`,
      '',
      '<b>Шаг 4 из 5.</b> Выберите свободное время:',
    ].join('\n'),
    buildTimesKeyboard(slots)
  );
}

async function showMyBookings(ctx, sessions) {
  const userId = String(ctx.from.id);
  sessions.delete(userId);

  const activeBookings = db.getActiveBookingsByTelegramId(userId);
  if (activeBookings.length === 0) {
    const kb = new InlineKeyboard()
      .text('✂️ Записаться', 'menu:book')
      .row()
      .text('🏠 Главное меню', 'menu:home');
    await editOrReply(ctx, '📋 У вас пока нет активных записей.', kb);
    return;
  }

  const lines = ['📋 <b>Ваши активные записи:</b>', ''];
  const kb = new InlineKeyboard();

  activeBookings.forEach((b, index) => {
    if (index > 0) lines.push('──────────────');
    lines.push(
      `🆔 <b>Запись #${b.id}</b>`,
      `✂️ <b>Услуга:</b> ${escapeHtml(b.service_name)} (${formatPrice(b.service_price)})`,
      `💈 <b>Мастер:</b> ${escapeHtml(b.barber_name)}`,
      `📅 <b>Дата:</b> ${escapeHtml(formatDateRu(b.date))}`,
      `🕒 <b>Время:</b> ${escapeHtml(b.time)}`,
      `👤 <b>Имя:</b> ${escapeHtml(b.client_name)}`,
      `📞 <b>Телефон:</b> ${escapeHtml(b.client_phone)}`
    );
    const btnLabel = activeBookings.length > 1
      ? `❌ Отменить запись #${b.id} (${b.time})`
      : '❌ Отменить запись';
    kb.text(btnLabel, `my:cancel:${b.id}`).row();
  });

  kb.text('✂️ Новая запись', 'menu:book').row();
  kb.text('🏠 Главное меню', 'menu:home');

  await editOrReply(ctx, lines.join('\n'), kb);
}

function createBot() {
  if (!BOT_TOKEN) {
    throw new Error('BOT_TOKEN is not set in .env');
  }

  const bot = new Bot(BOT_TOKEN);
  setBotApi(bot.api);

  // Per-user booking wizard state
  const sessions = new Map();

  bot.catch((err) => {
    console.error('[Bot Error]', err.error || err);
  });

  bot.command('start', async (ctx) => {
    if (!ctx.from) return;
    sessions.delete(String(ctx.from.id));
    await ctx.reply(buildWelcomeText(), {
      parse_mode: 'HTML',
      reply_markup: buildMainMenuKeyboard(),
    });
  });

  bot.command('my', async (ctx) => {
    if (!ctx.from) return;
    await showMyBookings(ctx, sessions);
  });

  bot.callbackQuery('menu:home', async (ctx) => {
    await ctx.answerCallbackQuery();
    sessions.delete(String(ctx.from.id));
    await editOrReply(ctx, buildWelcomeText(), buildMainMenuKeyboard());
  });

  bot.callbackQuery('menu:my', async (ctx) => {
    await ctx.answerCallbackQuery();
    await showMyBookings(ctx, sessions);
  });

  bot.callbackQuery('menu:book', async (ctx) => {
    await ctx.answerCallbackQuery();
    const userId = String(ctx.from.id);
    sessions.set(userId, { step: 'service' });
    await editOrReply(
      ctx,
      '<b>Шаг 1 из 5.</b> Выберите услугу:',
      buildServicesKeyboard()
    );
  });

  bot.callbackQuery(/^book:service:([a-z0-9_-]+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const service = getServiceById(ctx.match[1]);
    if (!service) return;

    const userId = String(ctx.from.id);
    const state = sessions.get(userId) || {};
    state.step = 'barber';
    state.serviceId = service.id;
    state.serviceName = service.name;
    state.servicePrice = service.price;
    sessions.set(userId, state);

    await editOrReply(
      ctx,
      [
        `✂️ Услуга: <b>${escapeHtml(service.name)}</b> (${service.priceLabel})`,
        '',
        '<b>Шаг 2 из 5.</b> Выберите мастера:',
      ].join('\n'),
      buildBarbersKeyboard()
    );
  });

  bot.callbackQuery(/^book:barber:([a-z0-9_-]+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const barber = getBarberById(ctx.match[1]);
    if (!barber) return;

    const userId = String(ctx.from.id);
    const state = sessions.get(userId);
    if (!state || !state.serviceId) {
      await editOrReply(ctx, 'Сессия записи устарела. Начните заново:', buildServicesKeyboard());
      return;
    }

    state.step = 'date';
    state.barberId = barber.id;
    state.barberName = barber.name;

    await editOrReply(
      ctx,
      [
        `✂️ Услуга: <b>${escapeHtml(state.serviceName)}</b> (${formatPrice(state.servicePrice)})`,
        `💈 Мастер: <b>${escapeHtml(barber.name)}</b>`,
        '',
        '<b>Шаг 3 из 5.</b> Выберите дату (ближайшие 5 дней):',
      ].join('\n'),
      buildDatesKeyboard()
    );
  });

  bot.callbackQuery(/^book:date:(\d{4}-\d{2}-\d{2})$/, async (ctx) => {
    const dateStr = ctx.match[1];
    const allowedDates = getNextDays(5).map((d) => d.dateStr);
    if (!allowedDates.includes(dateStr)) {
      await ctx.answerCallbackQuery({ text: 'Эта дата больше недоступна', show_alert: true });
      return;
    }

    await ctx.answerCallbackQuery();
    const userId = String(ctx.from.id);
    const state = sessions.get(userId);
    if (!state || !state.serviceId || !state.barberId) {
      await editOrReply(ctx, 'Сессия записи устарела. Начните заново:', buildServicesKeyboard());
      return;
    }

    state.date = dateStr;
    await renderTimeStep(ctx, state);
  });

  bot.callbackQuery(/^book:time:(\d{2}:\d{2})$/, async (ctx) => {
    const timeStr = ctx.match[1];
    const userId = String(ctx.from.id);
    const state = sessions.get(userId);

    if (!state || !state.serviceId || !state.barberId || !state.date) {
      await ctx.answerCallbackQuery();
      await editOrReply(ctx, 'Сессия записи устарела. Начните заново:', buildServicesKeyboard());
      return;
    }

    if (!db.isSlotAvailable(state.barberId, state.date, timeStr)) {
      await ctx.answerCallbackQuery({
        text: 'Этот слот уже занят или заблокирован. Выберите другой.',
        show_alert: true,
      });
      await renderTimeStep(ctx, state);
      return;
    }

    await ctx.answerCallbackQuery();
    state.time = timeStr;
    state.step = 'name';

    await editOrReply(
      ctx,
      [
        `✂️ Услуга: <b>${escapeHtml(state.serviceName)}</b> (${formatPrice(state.servicePrice)})`,
        `💈 Мастер: <b>${escapeHtml(state.barberName)}</b>`,
        `📅 Дата: <b>${escapeHtml(formatDateRu(state.date))}</b>`,
        `🕒 Время: <b>${escapeHtml(state.time)}</b>`,
        '',
        '<b>Шаг 5 из 5.</b> Введите ваше <b>имя</b> сообщением в чат:',
      ].join('\n'),
      buildCancelWizardKeyboard()
    );
  });

  bot.callbackQuery(/^book:back:(service|barber|date|time)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const target = ctx.match[1];
    const userId = String(ctx.from.id);
    const state = sessions.get(userId);

    if (target === 'service' || !state || !state.serviceId) {
      sessions.set(userId, { step: 'service' });
      await editOrReply(ctx, '<b>Шаг 1 из 5.</b> Выберите услугу:', buildServicesKeyboard());
      return;
    }

    if (target === 'barber' || !state.barberId) {
      state.step = 'barber';
      await editOrReply(
        ctx,
        [
          `✂️ Услуга: <b>${escapeHtml(state.serviceName)}</b> (${formatPrice(state.servicePrice)})`,
          '',
          '<b>Шаг 2 из 5.</b> Выберите мастера:',
        ].join('\n'),
        buildBarbersKeyboard()
      );
      return;
    }

    if (target === 'date' || !state.date) {
      state.step = 'date';
      await editOrReply(
        ctx,
        [
          `✂️ Услуга: <b>${escapeHtml(state.serviceName)}</b> (${formatPrice(state.servicePrice)})`,
          `💈 Мастер: <b>${escapeHtml(state.barberName)}</b>`,
          '',
          '<b>Шаг 3 из 5.</b> Выберите дату (ближайшие 5 дней):',
        ].join('\n'),
        buildDatesKeyboard()
      );
      return;
    }

    if (target === 'time') {
      await renderTimeStep(ctx, state);
    }
  });

  bot.callbackQuery('book:confirm', async (ctx) => {
    const userId = String(ctx.from.id);
    const state = sessions.get(userId);

    if (
      !state ||
      state.step !== 'confirm' ||
      !state.serviceId ||
      !state.barberId ||
      !state.date ||
      !state.time ||
      !state.clientName ||
      !state.clientPhone
    ) {
      await ctx.answerCallbackQuery();
      await editOrReply(ctx, 'Данные записи не найдены. Начните заново:', buildMainMenuKeyboard());
      return;
    }

    let booking;
    try {
      booking = db.createBooking({
        telegramId: userId,
        telegramUsername: ctx.from.username || '',
        clientName: state.clientName,
        clientPhone: state.clientPhone,
        serviceId: state.serviceId,
        serviceName: state.serviceName,
        servicePrice: state.servicePrice,
        barberId: state.barberId,
        barberName: state.barberName,
        date: state.date,
        time: state.time,
      });
    } catch (err) {
      if (err.code === 'SLOT_UNAVAILABLE') {
        await ctx.answerCallbackQuery({
          text: 'Выбранный слот уже заняли! Выберите другое время.',
          show_alert: true,
        });
        await renderTimeStep(ctx, state);
        return;
      }
      throw err;
    }

    await ctx.answerCallbackQuery({ text: 'Запись подтверждена!' });
    sessions.delete(userId);

    const kb = new InlineKeyboard()
      .text('📋 Моя запись', 'menu:my')
      .row()
      .text('🏠 Главное меню', 'menu:home');

    await editOrReply(
      ctx,
      [
        '✅ <b>Вы успешно записаны!</b>',
        '',
        `🆔 <b>Номер записи:</b> #${booking.id}`,
        formatBookingDetails(state),
        '',
        'Ждем вас в барбершопе!',
      ].join('\n'),
      kb
    );

    await notifyAdminNewBooking(booking);
  });

  bot.callbackQuery(/^my:cancel:(\d+)$/, async (ctx) => {
    const bookingId = Number(ctx.match[1]);
    const userId = String(ctx.from.id);
    const cancelled = db.cancelBooking(bookingId, {
      telegramId: userId,
      cancelledBy: 'client',
    });

    if (!cancelled) {
      await ctx.answerCallbackQuery({
        text: 'Запись уже отменена или не найдена.',
        show_alert: true,
      });
      await showMyBookings(ctx, sessions);
      return;
    }

    await ctx.answerCallbackQuery({ text: 'Запись отменена' });
    const kb = new InlineKeyboard()
      .text('✂️ Записаться снова', 'menu:book')
      .row()
      .text('🏠 Главное меню', 'menu:home');

    await editOrReply(
      ctx,
      [
        '❌ <b>Запись отменена.</b>',
        '',
        `Время <b>${escapeHtml(cancelled.time)}</b> (${escapeHtml(formatDateRu(cancelled.date))}, мастер ${escapeHtml(cancelled.barber_name)}) снова свободно.`,
      ].join('\n'),
      kb
    );

    await notifyAdminCancelledBooking(cancelled, 'клиентом');
  });

  // Handle text and contact input during name / phone steps
  bot.on('message', async (ctx) => {
    if (!ctx.from || !ctx.message) return;
    const userId = String(ctx.from.id);
    const state = sessions.get(userId);
    if (!state) return;

    if (state.step === 'name') {
      const text = (ctx.message.text || '').trim();
      if (!text || text.startsWith('/')) return;
      if (text.length < 2 || text.length > 60) {
        await ctx.reply('Пожалуйста, введите корректное имя (от 2 до 60 символов):', {
          reply_markup: buildCancelWizardKeyboard(),
        });
        return;
      }

      state.clientName = text;
      state.step = 'phone';
      await ctx.reply(
        'Введите ваш <b>номер телефона</b> (например, <code>+7 999 123-45-67</code>):',
        {
          parse_mode: 'HTML',
          reply_markup: buildCancelWizardKeyboard(),
        }
      );
      return;
    }

    if (state.step === 'phone') {
      const rawPhone =
        (ctx.message.contact && ctx.message.contact.phone_number) ||
        (ctx.message.text || '').trim();

      if (!rawPhone || rawPhone.startsWith('/')) return;

      const digits = rawPhone.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15) {
        await ctx.reply(
          'Пожалуйста, введите корректный номер телефона (от 7 до 15 цифр, например +7 999 123-45-67):',
          { reply_markup: buildCancelWizardKeyboard() }
        );
        return;
      }

      state.clientPhone = rawPhone;
      state.step = 'confirm';

      await ctx.reply(
        [
          '📝 <b>Проверьте данные вашей записи:</b>',
          '',
          formatBookingDetails(state),
          '',
          'Подтвердить запись?',
        ].join('\n'),
        {
          parse_mode: 'HTML',
          reply_markup: buildConfirmKeyboard(),
        }
      );
    }
  });

  return bot;
}

module.exports = {
  createBot,
};
