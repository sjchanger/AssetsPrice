import { api } from 'sdk';
import { CHANNEL_ID, BOT_USERNAME } from './config.js';
import { getPricedItems } from './sources.js';
import { formatChannelPost } from './pure.js';
import { getFresh, putWithTtl } from './kv.js';

// شروع ارسال خودکار: ۲۸ نوامبر ۲۰۲۶ ساعت ۰۰:۰۰ به وقت تهران
export const POST_START_MS = Date.parse('2026-11-28T00:00:00+03:30');

// پست خودکار فقط در ۱۰ دقیقه‌ی اول هر نیم‌ساعت (۰۰:۰۰، ۰۰:۳۰، ۰۱:۰۰ ...) و فقط یک‌بار برای هر نیم‌ساعت.
// اگر GitHub خیلی دیر اجرا کند، آن نوبت رد می‌شود؛ هیچ‌وقت پست در ساعت‌های عجیب (مثل ۲۲:۱۴) نمی‌رود.
const WINDOW_MIN = 10;
const SLOT_KEY = 'post:lastSlot';

const pad = (n) => String(n).padStart(2, '0');

// وقت تهران را به نیم‌ساعت گرد می‌کند. تهران UTC+3:30 است و DST ندارد.
export function tehranSlot(nowMs = Date.now()) {
  const t = new Date(nowMs + 3.5 * 3600 * 1000);
  const slotMin = t.getUTCMinutes() < 30 ? 0 : 30;
  const key = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(slotMin)}`;
  return { key, minutesIn: t.getUTCMinutes() - slotMin };
}

// scheduled = true فقط از cron می‌آید. اجرای دستی همیشه پست می‌گذارد.
export async function publishChannelPrices({ scheduled = false } = {}) {
  const slot = tehranSlot();

  if (scheduled) {
    if (Date.now() < POST_START_MS) {
      return { ok: true, skipped: true, reason: 'before start time' };
    }
    if (slot.minutesIn > WINDOW_MIN) {
      return { ok: true, skipped: true, reason: 'outside slot window', slot: slot.key };
    }
    if ((await getFresh(SLOT_KEY)) === slot.key) {
      return { ok: true, skipped: true, reason: 'already posted', slot: slot.key };
    }
  }

  if (CHANNEL_ID.startsWith('@PUT_') || BOT_USERNAME.startsWith('PUT_')) {
    throw new Error('CHANNEL_ID / BOT_USERNAME are not set in tgcloud/lib/config.js');
  }

  const priced = await getPricedItems();
  const text = formatChannelPost(priced.items);
  if (!text) throw new Error('no prices available from TGJU');

  const msg = await api.sendMessage({
    chat_id: CHANNEL_ID,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: {
      inline_keyboard: [[
        { text: '🔎 جستجوی دارایی', url: `https://t.me/${BOT_USERNAME}` },
      ]],
    },
  });

  if (scheduled) {
    await putWithTtl(SLOT_KEY, slot.key, 26 * 3600 * 1000);
  }

  return { ok: true, message_id: msg.message_id, slot: slot.key };
}
