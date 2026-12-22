
import fs from "node:fs"
import path from "node:path"
import { InlineKeyboard } from "grammy"

const DATA_DIR = path.join(process.cwd(), "data")
const DATA_FILE = path.join(DATA_DIR, "dooma-store.json")

const ADMIN_ID = String(process.env.ADMIN_ID || "").trim()
const CARD_NUMBER = String(process.env.DОOMA_CARD_NUMBER || "").trim()
const CARD_HOLDER = String(process.env.DОOMA_CARD_HOLDER || "").trim()
const SUPPORT_USERNAME = String(process.env.DОOMA_SUPPORT_USERNAME || "").trim()

function loadStore() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })

    if (!fs.existsSync(DATA_FILE)) {
      const initial = {
        nextProductId: 1,
        nextOrderId: 1,
        products: [],
        orders: [],
      }
      fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2))
      return initial
    }

    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))

    return {
      nextProductId: Number(parsed.nextProductId) || 1,
      nextOrderId: Number(parsed.nextOrderId) || 1,
      products: Array.isArray(parsed.products) ? parsed.products : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
    }
  } catch (error) {
    console.error("[store] Could not read data file:", error)
    return {
      nextProductId: 1,
      nextOrderId: 1,
      products: [],
      orders: [],
    }
  }
}

let store = loadStore()

function saveStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const temp = `${DATA_FILE}.tmp`
  fs.writeFileSync(temp, JSON.stringify(store, null, 2), { mode: 0o600 })
  fs.renameSync(temp, DATA_FILE)
}

function isAdmin(ctx) {
  return Boolean(ADMIN_ID) && String(ctx.from?.id || "") === ADMIN_ID
}

function money(value) {
  return new Intl.NumberFormat("fa-IR").format(Number(value) || 0)
}

function mainKeyboard() {
  return new InlineKeyboard()
    .text("🛍 خرید اشتراک", "shop").row()
    .text("📦 سفارش‌های من", "myorders")
    .text("🆘 پشتیبانی", "support")
}

function productKeyboard() {
  const keyboard = new InlineKeyboard()

  for (const product of store.products.filter(p => p.active !== false)) {
    const stock = Array.isArray(product.configs) ? product.configs.length : 0

    if (stock > 0) {
      keyboard.text(
        `${product.name} | ${money(product.price)} تومان | موجودی ${stock}`,
        `buy:${product.id}`,
      ).row()
    }
  }

  keyboard.text("🔙 منوی اصلی", "home")
  return keyboard
}

function productSummary(product) {
  return [
    product.name,
    `حجم: ${product.volume || "-"}`,
    `اعتبار: ${product.days || "-"} روز`,
    `قیمت: ${money(product.price)} تومان`,
    `موجودی: ${(product.configs || []).length}`,
  ].join("\n")
}

function parseAdminInput(text, expectedParts) {
  const parts = String(text || "").split("|").map(part => part.trim())
  if (parts.length !== expectedParts || parts.some(part => !part)) return null
  return parts
}

export function registerCommands(bot) {

  bot.command("start", async ctx => {
    await ctx.reply(
      `سلام ${ctx.from?.first_name || "دوست عزیز"} 🌿

به فروشگاه DOOMA V2RAY خوش آمدی.

برای مشاهده سرویس‌ها از دکمه زیر استفاده کن.`,
      { reply_markup: mainKeyboard() },
    )
  })

  bot.command("help", ctx => {
    return ctx.reply(
      "راهنما:\n/start شروع\n/shop مشاهده محصولات\n/myorders سفارش‌های من\n/cancel لغو\n\nبرای خرید، محصول را انتخاب کن و رسید پرداخت را به‌صورت عکس ارسال کن.",
      { reply_markup: mainKeyboard() },
    )
  })

  bot.command("shop", ctx => {
    const products = store.products.filter(
      p => p.active !== false && (p.configs || []).length > 0
    )

    if (!products.length) {
      return ctx.reply("فعلاً محصولی موجود نیست.")
    }

    return ctx.reply(
      "محصول موردنظر را انتخاب کن:",
      { reply_markup: productKeyboard() },
    )
  })

  bot.command("myorders", async ctx => {
    const mine = store.orders
      .filter(o => String(o.userId) === String(ctx.from.id))
      .slice(-10)
      .reverse()

    if (!mine.length) {
      return ctx.reply("هنوز سفارشی ثبت نکرده‌ای.")
    }

    const lines = mine.map(o =>
      `#${o.id} | ${o.productName} | ${o.status}`
    )

    await ctx.reply(lines.join("\n"))
  })

  bot.command("cancel", ctx => {
    return ctx.reply(
      "فرایند فعلی لغو شد.",
      { reply_markup: mainKeyboard() },
    )
  })

  bot.command("admin", ctx => {
    if (!isAdmin(ctx)) {
      return ctx.reply("این بخش فقط برای مدیر فروشگاه است.")
    }

    const pending = store.orders.filter(o => o.status === "review").length
    const inventory = store.products.reduce(
      (sum, p) => sum + (p.configs || []).length,
      0,
    )

    return ctx.reply(
      `پنل مدیریت DOOMA

تعداد محصولات: ${store.products.length}
موجودی کل: ${inventory}
رسیدهای در انتظار بررسی: ${pending}

دستورات:

/addproduct نام|حجم|روز اعتبار|قیمت تومان
/addconfig شناسه محصول|متن اشتراک
/products
/orders`,
    )
  })

  bot.command("addproduct", ctx => {
    if (!isAdmin(ctx)) return ctx.reply("دسترسی مدیر لازم است.")

    const parts = parseAdminInput(ctx.match, 4)

    if (!parts) {
      return ctx.reply(
        "فرمت:\n/addproduct نام|حجم|روز اعتبار|قیمت تومان\n\nمثال:\n/addproduct پلن یک|30GB|30|150000"
      )
    }

    const [name, volume, daysRaw, priceRaw] = parts
    const days = Number(daysRaw)
    const price = Number(priceRaw)

    if (
      !Number.isInteger(days) ||
      days < 1 ||
      !Number.isSafeInteger(price) ||
      price < 1
    ) {
      return ctx.reply("روز اعتبار و قیمت باید عدد معتبر باشند.")
    }

    const product = {
      id: store.nextProductId++,
      name,
      volume,
      days,
      price,
      configs: [],
      active: true,
    }

    store.products.push(product)
    saveStore()

    return ctx.reply(
      `محصول ثبت شد.\nشناسه: ${product.id}\n${productSummary(product)}`
    )
  })

  bot.command("addconfig", ctx => {
    if (!isAdmin(ctx)) return ctx.reply("دسترسی مدیر لازم است.")

    const raw = String(ctx.match || "")
    const separator = raw.indexOf("|")

    if (separator < 1) {
      return ctx.reply(
        "فرمت:\n/addconfig شناسه محصول|متن اشتراک"
      )
    }

    const productId = Number(raw.slice(0, separator).trim())
    const config = raw.slice(separator + 1).trim()

    const product = store.products.find(p => p.id === productId)

    if (!product || !config) {
      return ctx.reply("شناسه محصول یا متن اشتراک معتبر نیست.")
    }

    product.configs ||= []
    product.configs.push(config)
    saveStore()

    return ctx.reply(
      `موجودی محصول ${product.name} به‌روزرسانی شد.\nموجودی: ${product.configs.length}`
    )
  })

  bot.command("products", ctx => {
    if (!isAdmin(ctx)) return ctx.reply("دسترسی مدیر لازم است.")

    if (!store.products.length) {
      return ctx.reply("محصولی ثبت نشده است.")
    }

    return ctx.reply(store.products.map(productSummary).join("\n\n"))
  })

  bot.command("orders", ctx => {
    if (!isAdmin(ctx)) return ctx.reply("دسترسی مدیر لازم است.")

    const pending = store.orders.filter(o => o.status === "review")

    if (!pending.length) {
      return ctx.reply("سفارشی در انتظار بررسی نیست.")
    }

    return ctx.reply(
      pending.map(o =>
        `#${o.id} | ${o.productName} | ${money(o.price)} تومان | کاربر ${o.userId}`
      ).join("\n")
    )
  })

  bot.callbackQuery("home", async ctx => {
    await ctx.answerCallbackQuery()
    await ctx.reply("منوی اصلی DOOMA", {
      reply_markup: mainKeyboard(),
    })
  })

  bot.callbackQuery("shop", async ctx => {
    await ctx.answerCallbackQuery()

    const products = store.products.filter(
      p => p.active !== false && (p.configs || []).length > 0
    )

    if (!products.length) {
      return ctx.reply("فعلاً محصولی موجود نیست.")
    }

    await ctx.reply("محصول موردنظر را انتخاب کن:", {
      reply_markup: productKeyboard(),
    })
  })

  bot.callbackQuery(/^buy:(\d+)$/, async ctx => {
    await ctx.answerCallbackQuery()

    const productId = Number(ctx.match[1])
    const product = store.products.find(
      p => p.id === productId && p.active !== false
    )

    if (!product || !(product.configs || []).length) {
      return ctx.reply("این محصول موجود نیست.")
    }

    const order = {
      id: store.nextOrderId++,
      userId: ctx.from.id,
      username: ctx.from.username || "",
      productId: product.id,
      productName: product.name,
      price: product.price,
      status: "awaiting_receipt",
      createdAt: new Date().toISOString(),
    }

    store.orders.push(order)
    saveStore()

    const payment = CARD_NUMBER
      ? `شماره کارت: ${CARD_NUMBER}\nبه نام: ${CARD_HOLDER || "ثبت نشده"}`
      : "اطلاعات پرداخت هنوز تنظیم نشده است."

    await ctx.reply(
      `سفارش شماره #${order.id} ثبت شد.

${productSummary(product)}

${payment}

پس از پرداخت، تصویر رسید را ارسال کن. سفارش باید توسط مدیر بررسی شود.`
    )
  })

  bot.callbackQuery(/^approve:(\d+)$/, async ctx => {
    if (!isAdmin(ctx)) {
      return ctx.answerCallbackQuery({
        text: "دسترسی مدیر لازم است.",
        show_alert: true,
      })
    }

    const order = store.orders.find(
      o => o.id === Number(ctx.match[1])
    )

    if (!order || order.status !== "review") {
      return ctx.answerCallbackQuery({
        text: "سفارش در انتظار بررسی نیست.",
        show_alert: true,
      })
    }

    const product = store.products.find(p => p.id === order.productId)

    if (!product || !(product.configs || []).length) {
      return ctx.answerCallbackQuery({
        text: "موجودی تمام شده است.",
        show_alert: true,
      })
    }

    const config = product.configs.shift()

    order.status = "delivered"
    order.deliveredAt = new Date().toISOString()

    saveStore()

    await ctx.api.sendMessage(
      order.userId,
      `سفارش #${order.id} تأیید شد.\n\nاطلاعات تحویل:\n${config}`
    )

    await ctx.answerCallbackQuery({ text: "سفارش تأیید شد." })

    await ctx.editMessageReplyMarkup({
      reply_markup: { inline_keyboard: [] },
    }).catch(() => {})
  })

  bot.callbackQuery(/^reject:(\d+)$/, async ctx => {
    if (!isAdmin(ctx)) {
      return ctx.answerCallbackQuery({
        text: "دسترسی مدیر لازم است.",
        show_alert: true,
      })
    }

    const order = store.orders.find(
      o => o.id === Number(ctx.match[1])
    )

    if (!order || order.status !== "review") {
      return ctx.answerCallbackQuery({
        text: "سفارش در انتظار بررسی نیست.",
        show_alert: true,
      })
    }

    order.status = "rejected"
    saveStore()

    await ctx.api.sendMessage(
      order.userId,
      `رسید سفارش #${order.id} تأیید نشد. برای پیگیری با پشتیبانی تماس بگیر.`
    )

    await ctx.answerCallbackQuery({ text: "سفارش رد شد." })

    await ctx.editMessageReplyMarkup({
      reply_markup: { inline_keyboard: [] },
    }).catch(() => {})
  })

  bot.callbackQuery("myorders", async ctx => {
    await ctx.answerCallbackQuery()

    const mine = store.orders
      .filter(o => String(o.userId) === String(ctx.from.id))
      .slice(-10)
      .reverse()

    if (!mine.length) {
      return ctx.reply("هنوز سفارشی ثبت نکرده‌ای.")
    }

    await ctx.reply(
      mine.map(o =>
        `#${o.id} | ${o.productName} | ${o.status}`
      ).join("\n")
    )
  })

  bot.callbackQuery("support", async ctx => {
    await ctx.answerCallbackQuery()

    await ctx.reply(
      SUPPORT_USERNAME
        ? `پشتیبانی: ${SUPPORT_USERNAME}`
        : "برای پشتیبانی با مدیر فروشگاه تماس بگیر."
    )
  })

  bot.on("message:photo", async ctx => {
    const order = store.orders.find(
      o =>
        String(o.userId) === String(ctx.from.id) &&
        o.status === "awaiting_receipt"
    )

    if (!order) return

    order.status = "review"
    order.receiptFileId = ctx.message.photo.at(-1).file_id
    order.receiptAt = new Date().toISOString()

    saveStore()

    if (!ADMIN_ID) {
      return ctx.reply("شناسه مدیر در تنظیمات ثبت نشده است.")
    }

    const keyboard = new InlineKeyboard()
      .text("✅ تأیید", `approve:${order.id}`)
      .text("❌ رد", `reject:${order.id}`)

    await ctx.api.sendPhoto(
      Number(ADMIN_ID),
      order.receiptFileId,
      {
        caption:
          `رسید سفارش #${order.id}\n` +
          `محصول: ${order.productName}\n` +
          `مبلغ: ${money(order.price)} تومان\n` +
          `کاربر: ${ctx.from.id}`,
        reply_markup: keyboard,
      }
    )

    await ctx.reply(
      "رسید دریافت شد و برای بررسی مدیر ارسال شد."
    )
  })

  bot.on("message:text", async ctx => {
    if (ctx.message.text.startsWith("/")) return

    await ctx.reply(
      "برای شروع از منوی زیر استفاده کن.",
      { reply_markup: mainKeyboard() }
    )
  })
}
