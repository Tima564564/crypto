# Crypto Price Alert Telegram Bot

Обычный Telegram-бот без Mini App. Отслеживает цену криптовалют и отправляет уведомление, когда цена вырастет или упадет на заданное значение.

## Монеты

- BTC
- TON
- PEPE
- ETH
- SOL
- Своя монета через CoinGecko ID

## Команды пользователя

1. `/start`
2. Выбрать монету кнопкой снизу
3. Ввести цель:
   - `3` = рост на $3
   - `-3` = падение на $3
   - `5%` = рост на 5%
   - `-5%` = падение на 5%

## Render

Build Command:

```bash
npm install
```

Start Command:

```bash
npm start
```

Environment:

```env
BOT_TOKEN=NEW_BOT_TOKEN_FROM_BOTFATHER
CHECK_INTERVAL_SECONDS=60
```

## Важно

Не вставляй токен в код. Храни его только в Render Environment.
Если токен был отправлен в чат, перевыпусти его через BotFather.
