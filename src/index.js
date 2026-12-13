const { PORT, BOT_TOKEN, ADMIN_PASSWORD } = require('./config');
const { initDb, saveDb } = require('./db');
const { createBot } = require('./bot');
const { createAdminApp } = require('./admin');

async function main() {
  await initDb();
  console.log('[DB] SQLite database initialized and ready.');

  if (!ADMIN_PASSWORD) {
    console.warn('[Admin] WARNING: ADMIN_PASSWORD is not set in .env — login to admin panel will be disabled.');
  }

  const app = createAdminApp();
  const server = app.listen(PORT, () => {
    console.log(`[Admin] Web admin panel listening on http://localhost:${PORT}`);
  });

  let bot = null;
  if (!BOT_TOKEN || BOT_TOKEN === 'your_telegram_bot_token_here') {
    console.warn('[Bot] WARNING: BOT_TOKEN is not configured in .env. Telegram bot will not start.');
  } else {
    bot = createBot();
    bot.start({
      onStart: (botInfo) => {
        console.log(`[Bot] Telegram bot @${botInfo.username} started.`);
      },
    }).catch((err) => {
      console.error('[Bot] Failed to run bot polling:', err);
    });
  }

  const shutdown = async (signal) => {
    console.log(`\n[App] Received ${signal}, shutting down...`);
    try {
      saveDb();
    } catch (err) {
      console.error('[DB] Error saving database on shutdown:', err);
    }

    if (bot) {
      try {
        await bot.stop();
      } catch (err) {
        console.error('[Bot] Error stopping bot:', err);
      }
    }

    server.close(() => {
      console.log('[App] Shutdown complete.');
      process.exit(0);
    });

    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[App] Fatal error during startup:', err);
  process.exit(1);
});
