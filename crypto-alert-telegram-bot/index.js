require('dotenv').config();
const axios = require('axios');
const { Telegraf, Markup } = require('telegraf');

const BOT_TOKEN = process.env.BOT_TOKEN;
const CHECK_INTERVAL_SECONDS = Number(process.env.CHECK_INTERVAL_SECONDS || 60);

if (!BOT_TOKEN || BOT_TOKEN.includes('PASTE')) {
  console.error('BOT_TOKEN is missing. Add it in Render Environment.');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);

const COINS = {
  BTC: { id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC' },
  TON: { id: 'the-open-network', name: 'Toncoin', symbol: 'TON' },
  PEPE: { id: 'pepe', name: 'Pepe', symbol: 'PEPE' },
  ETH: { id: 'ethereum', name: 'Ethereum', symbol: 'ETH' },
  SOL: { id: 'solana', name: 'Solana', symbol: 'SOL' }
};

// In-memory storage. For production, replace with Redis/PostgreSQL.
const userState = new Map();
const alerts = [];

function mainKeyboard() {
  return Markup.keyboard([
    ['BTC', 'TON'],
    ['PEPE', 'ETH'],
    ['SOL', 'Своя монета'],
    ['Мои алерты', 'Удалить алерты'],
    ['Цены сейчас']
  ]).resize();
}

async function getPrices(ids) {
  const uniq = [...new Set(ids)].filter(Boolean);
  if (!uniq.length) return {};
  const url = 'https://api.coingecko.com/api/v3/simple/price';
  const { data } = await axios.get(url, {
    params: { ids: uniq.join(','), vs_currencies: 'usd' },
    timeout: 15000,
    headers: { accept: 'application/json' }
  });
  return data;
}

async function getPrice(coinId) {
  const prices = await getPrices([coinId]);
  const price = prices?.[coinId]?.usd;
  if (typeof price !== 'number') throw new Error('Price not found');
  return price;
}

function fmtPrice(price) {
  if (price >= 1000) return '$' + price.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (price >= 1) return '$' + price.toFixed(4);
  return '$' + price.toPrecision(6);
}

function fmtAlert(a) {
  const dir = a.direction === 'down' ? 'упадет' : 'вырастет';
  const target = a.type === 'percent' ? `${a.value}%` : `$${a.value}`;
  return `${a.symbol}: ждём когда ${dir} на ${target}\nСтарт: ${fmtPrice(a.startPrice)}\nЦель: ${fmtPrice(a.targetPrice)}`;
}

bot.start((ctx) => {
  ctx.reply(
    'Привет! Я бот для отслеживания крипты.\n\nВыбери монету снизу: BTC, TON, PEPE, ETH, SOL или "Своя монета". Потом укажи, на сколько цена должна вырасти или упасть.\n\nПримеры:\n3 — рост на $3\n-3 — падение на $3\n5% — рост на 5%\n-5% — падение на 5%',
    mainKeyboard()
  );
});

bot.hears(['BTC', 'TON', 'PEPE', 'ETH', 'SOL'], async (ctx) => {
  const key = ctx.message.text;
  const coin = COINS[key];
  try {
    const price = await getPrice(coin.id);
    userState.set(ctx.chat.id, { step: 'amount', coin });
    ctx.reply(
      `${coin.name} сейчас: ${fmtPrice(price)}\n\nНапиши цель:\n3 = уведомить при росте на $3\n-3 = при падении на $3\n5% = при росте на 5%\n-5% = при падении на 5%`,
      mainKeyboard()
    );
  } catch (e) {
    ctx.reply('Не смог получить цену. Попробуй ещё раз через минуту.', mainKeyboard());
  }
});

bot.hears('Своя монета', (ctx) => {
  userState.set(ctx.chat.id, { step: 'custom_coin' });
  ctx.reply(
    'Введи CoinGecko ID монеты.\n\nПримеры:\ndogecoin\nshiba-inu\nnotcoin\ntron\n\nПотом я попрошу цель роста/падения.',
    mainKeyboard()
  );
});

bot.hears('Цены сейчас', async (ctx) => {
  try {
    const ids = Object.values(COINS).map(c => c.id);
    const prices = await getPrices(ids);
    const text = Object.values(COINS).map(c => `${c.symbol}: ${fmtPrice(prices[c.id]?.usd || 0)}`).join('\n');
    ctx.reply(text, mainKeyboard());
  } catch (e) {
    ctx.reply('Не смог получить цены сейчас.', mainKeyboard());
  }
});

bot.hears('Мои алерты', (ctx) => {
  const mine = alerts.filter(a => a.chatId === ctx.chat.id);
  if (!mine.length) return ctx.reply('У тебя пока нет активных алертов.', mainKeyboard());
  ctx.reply(mine.map((a, i) => `${i + 1}. ${fmtAlert(a)}`).join('\n\n'), mainKeyboard());
});

bot.hears('Удалить алерты', (ctx) => {
  for (let i = alerts.length - 1; i >= 0; i--) {
    if (alerts[i].chatId === ctx.chat.id) alerts.splice(i, 1);
  }
  ctx.reply('Все твои алерты удалены.', mainKeyboard());
});

bot.on('text', async (ctx) => {
  const chatId = ctx.chat.id;
  const state = userState.get(chatId);
  const text = ctx.message.text.trim();

  if (!state) {
    return ctx.reply('Выбери монету кнопкой снизу.', mainKeyboard());
  }

  if (state.step === 'custom_coin') {
    const id = text.toLowerCase().replace(/\s+/g, '-');
    try {
      const price = await getPrice(id);
      const coin = { id, name: id, symbol: id.toUpperCase() };
      userState.set(chatId, { step: 'amount', coin });
      return ctx.reply(`${coin.symbol} сейчас: ${fmtPrice(price)}\nТеперь напиши цель: 3, -3, 5% или -5%`, mainKeyboard());
    } catch (e) {
      return ctx.reply('Не нашёл такую монету в CoinGecko. Попробуй ID, например dogecoin или notcoin.', mainKeyboard());
    }
  }

  if (state.step === 'amount') {
    const isPercent = text.endsWith('%');
    const raw = Number(text.replace('%', '').replace(',', '.'));
    if (!Number.isFinite(raw) || raw === 0) {
      return ctx.reply('Напиши число: например 3, -3, 5% или -5%.', mainKeyboard());
    }

    try {
      const startPrice = await getPrice(state.coin.id);
      const direction = raw < 0 ? 'down' : 'up';
      const value = Math.abs(raw);
      const targetPrice = isPercent
        ? direction === 'up' ? startPrice * (1 + value / 100) : startPrice * (1 - value / 100)
        : direction === 'up' ? startPrice + value : startPrice - value;

      if (targetPrice <= 0) return ctx.reply('Цель получилась меньше нуля. Укажи другое значение.', mainKeyboard());

      const alert = {
        chatId,
        coinId: state.coin.id,
        symbol: state.coin.symbol,
        startPrice,
        targetPrice,
        direction,
        type: isPercent ? 'percent' : 'usd',
        value,
        createdAt: new Date().toISOString()
      };
      alerts.push(alert);
      userState.delete(chatId);
      return ctx.reply('Алерт создан ✅\n\n' + fmtAlert(alert), mainKeyboard());
    } catch (e) {
      return ctx.reply('Не смог получить текущую цену. Попробуй ещё раз.', mainKeyboard());
    }
  }
});

async function checkAlerts() {
  if (!alerts.length) return;
  try {
    const ids = alerts.map(a => a.coinId);
    const prices = await getPrices(ids);
    for (let i = alerts.length - 1; i >= 0; i--) {
      const a = alerts[i];
      const current = prices?.[a.coinId]?.usd;
      if (typeof current !== 'number') continue;
      const triggered = a.direction === 'up' ? current >= a.targetPrice : current <= a.targetPrice;
      if (triggered) {
        await bot.telegram.sendMessage(
          a.chatId,
          `🚨 Алерт сработал!\n\n${a.symbol}: ${fmtPrice(current)}\nСтарт был: ${fmtPrice(a.startPrice)}\nЦель была: ${fmtPrice(a.targetPrice)}\n\nГрафик: https://www.coingecko.com/en/coins/${a.coinId}`
        ).catch(() => {});
        alerts.splice(i, 1);
      }
    }
  } catch (e) {
    console.error('checkAlerts error:', e.message);
  }
}

bot.launch().then(() => console.log('Crypto alert bot started'));
setInterval(checkAlerts, CHECK_INTERVAL_SECONDS * 1000);

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
