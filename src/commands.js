import { InlineKeyboard } from "grammy";
import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "dooma-store.json");

const MENU = {
  services: "my_services",
  request: "buy_request",
  trial: "test_account",
  wallet: "wallet",
  referral: "referral",
  guide: "training",
  support: "support",
};

function emptyStore() {
  return { users: [], requests: [], nextRequestId: 1 };
}

function loadStore() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });

    if (!fs.existsSync(DATA_FILE)) {
      const initial = emptyStore();
      saveStore(initial);
      return initial;
    }

    const parsed = JSON.parse(
      fs.readFileSync(DATA_FILE, "utf8")
    );

    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      requests: Array.isArray(parsed.requests) ? parsed.requests : [],
      nextRequestId: Number(parsed.nextRequestId) || 1,
    };
  } catch (error) {
    console.error("Store read error:", error);
    return emptyStore();
  }
}

function saveStore(store) {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const tempFile = `${DATA_FILE}.tmp`;

  fs.writeFileSync(
    tempFile,
    JSON.stringify(store, null, 2),
    "utf8"
  );

  fs.renameSync(tempFile, DATA_FILE);
}

function mainKeyboard() {
  return new InlineKeyboard()
    .text("سرویس‌های من", MENU.services)
    .text("خرید اشتراک", MENU.request).row()
    .text("اکانت تست", MENU.trial)
    .text("کیف پول + شارژ", MENU.wallet).row()
    .text("زیرمجموعه‌گیری", MENU.referral)
    .text("آموزش", MENU.guide).row()
    .text("پشتیبانی", MENU.support);
}

function backKeyboard() {
  return new InlineKeyboard()
    .text("بازگشت به منوی اصلی", "home");
}

function adminKeyboard() {
  return new InlineKeyboard()
    .text("درخواست‌های جدید", "admin_pending").row()
    .text("همه درخواست‌ها", "admin_all").row()
    .text("آمار ربات", "admin_stats");
}

function isAdmin(ctx) {
  const adminId = String(process.env.ADMIN_ID || "").trim();

  return (
    adminId.length > 0 &&
    String(ctx.from?.id || "") === adminId
  );
}

function safeText(value, max = 700) {
  return String(value ?? "").trim().slice(0, max);
}

function findUserRequests(store, userId) {
  return store.requests.filter(
    item => item.userId === String(userId)
  );
}

function statusLabel(status) {
  const labels = {
    pending: "در انتظار بررسی",
    in_progress: "در حال پیگیری",
    completed: "پاسخ داده شد",
    rejected: "بسته شده",
  };

  return labels[status] || "در انتظار بررسی";
}

async function sendHome(ctx) {
  await ctx.reply(
    "به ربات DOOMA خوش آمدید.\n\nیکی از بخش‌های زیر را انتخاب کنید:",
    { reply_markup: mainKeyboard() }
  );
}
async function sendRequestList(ctx, requests) {
  if (!requests.length) {
    await ctx.reply(
      "هنوز درخواستی ثبت نکرده‌اید.",
      { reply_markup: backKeyboard() }
    );
    return;
  }

  const latest = requests.slice(-10).reverse();

  for (const request of latest) {
    await ctx.reply(
      `درخواست شماره ${request.id}\n` +
      `موضوع: ${request.subject}\n` +
      `توضیحات: ${request.details || "ثبت نشده"}\n` +
      `وضعیت: ${statusLabel(request.status)}\n` +
      `تاریخ: ${new Date(request.createdAt).toLocaleString("fa-IR")}`,
      { reply_markup: backKeyboard() }
    );
  }
}
async function notifyAdmins(ctx, request) {
  const adminId = String(process.env.ADMIN_ID || "").trim();

  if (!adminId) return;

  const user = request.username
    ? `@${request.username}`
    : request.firstName;

  try {
    await ctx.api.sendMessage(
      adminId,
      `درخواست جدید DOOMA\n` +
      `شماره: ${request.id}\n` +
      `کاربر: ${user || "بدون نام"}\n` +
      `شناسه کاربر: ${request.userId}\n` +
      `موضوع: ${request.subject}\n` +
      `توضیحات: ${request.details || "ندارد"}`
    );
  } catch (error) {
    console.error("Admin notification failed:", error);
  }
}

export function registerCommands(bot) {
  const userSteps = new Map();

  bot.command("start", async (ctx) => {
    const store = loadStore();
    const userId = String(ctx.from.id);

    if (!store.users.includes(userId)) {
      store.users.push(userId);
      saveStore(store);
    }

    await sendHome(ctx);
  });

  bot.command("menu", sendHome);

  bot.command("cancel", async (ctx) => {
    userSteps.delete(String(ctx.from.id));

    await ctx.reply(
      "عملیات لغو شد.",
      { reply_markup: mainKeyboard() }
    );
  });

  bot.command("admin", async (ctx) => {
    if (!isAdmin(ctx)) {
      return ctx.reply("شما به پنل مدیریت دسترسی ندارید.");
    }

    const store = loadStore();

    const pending = store.requests.filter(
      r => r.status === "pending"
    ).length;

    await ctx.reply(
      `پنل مدیریت DOOMA\n\n` +
      `کاربران: ${store.users.length}\n` +
      `کل درخواست‌ها: ${store.requests.length}\n` +
      `درخواست‌های جدید: ${pending}\n\n` +
      `دستور تغییر وضعیت:\n/status شناسه وضعیت\n\n` +
      `وضعیت‌ها:\npending\nin_progress\ncompleted\nrejected`,
      { reply_markup: adminKeyboard() }
    );
  });

  bot.command("status", async (ctx) => {
    if (!isAdmin(ctx)) {
      return ctx.reply("دسترسی مجاز نیست.");
    }

    const parts = String(ctx.match || "").trim().split(/\s+/);
    const id = Number(parts[0]);
    const status = parts[1];

    const allowed = [
      "pending",
      "in_progress",
      "completed",
      "rejected"
    ];

    if (!Number.isInteger(id) || !allowed.includes(status)) {
      return ctx.reply(
        "فرمت صحیح:\n/status شناسه وضعیت\nمثال:\n/status 12 in_progress"
      );
    }

    const store = loadStore();

    const request = store.requests.find(
      r => r.id === id
    );

    if (!request) {
      return ctx.reply("درخواستی با این شناسه پیدا نشد.");
    }

    request.status = status;
    request.updatedAt = new Date().toISOString();

    saveStore(store);

    await ctx.reply(
      `وضعیت درخواست ${id} تغییر کرد:\n${statusLabel(status)}`
    );

    try {
      await ctx.api.sendMessage(
        request.userId,
        `وضعیت درخواست شماره ${id} به‌روزرسانی شد:\n${statusLabel(status)}`
      );
    } catch (error) {
      console.error(error);
    }
  });

  bot.callbackQuery("home", async (ctx) => {
    await ctx.answerCallbackQuery();
    await sendHome(ctx);
  });

  bot.callbackQuery(MENU.services, async (ctx) => {
    await ctx.answerCallbackQuery();

    await sendRequestList(
      ctx,
      findUserRequests(loadStore(), ctx.from.id)
    );
  });

  bot.callbackQuery(MENU.request, async (ctx) => {
    await ctx.answerCallbackQuery();

    userSteps.set(String(ctx.from.id), {
      step: "subject"
    });

    await ctx.reply(
      "موضوع درخواست را بنویسید.\n\nبرای لغو /cancel را بفرستید."
    );
  });  bot.callbackQuery(MENU.trial, async (ctx) => {
    await ctx.answerCallbackQuery();

    await ctx.reply(
      "بخش حساب آزمایشی در حال حاضر فعال نیست.",
      { reply_markup: backKeyboard() }
    );
  });

  bot.callbackQuery(MENU.wallet, async (ctx) => {
    await ctx.answerCallbackQuery();

    await ctx.reply(
      "کیف پول و پرداخت در این نسخه فعال نیست.\nبرای راهنمایی با مدیر مجاز و سرپرست خود هماهنگ کنید.",
      { reply_markup: backKeyboard() }
    );
  });

  bot.callbackQuery(MENU.referral, async (ctx) => {
    await ctx.answerCallbackQuery();

    const me = await ctx.api.getMe();
    const link = `https://t.me/${me.username}?start=${ctx.from.id}`;

    await ctx.reply(
      `لینک معرفی ربات شما:\n${link}\n\nاین لینک فقط برای معرفی است.`,
      { reply_markup: backKeyboard() }
    );
  });

  bot.callbackQuery(MENU.guide, async (ctx) => {
    await ctx.answerCallbackQuery();

    await ctx.reply(
      "راهنمای ربات DOOMA:\n\n" +
      "۱. از منوی اصلی بخش موردنظر را انتخاب کنید.\n" +
      "۲. برای پیگیری، وارد سرویس‌های من شوید.\n" +
      "۳. برای پیام جدید، ثبت درخواست را انتخاب کنید.\n" +
      "۴. برای لغو عملیات /cancel را بفرستید.\n" +
      "۵. پس از بررسی مدیر، وضعیت درخواست اعلام می‌شود.",
      { reply_markup: backKeyboard() }
    );
  });

  bot.callbackQuery(MENU.support, async (ctx) => {
    await ctx.answerCallbackQuery();

    const username = safeText(
      process.env.DOOMA_SUPPORT_USERNAME || "",
      80
    ).replace(/^@/, "");

    await ctx.reply(
      username
        ? `پشتیبانی: @${username}`
        : "برای ارتباط با پشتیبانی، گزینه ثبت درخواست را انتخاب کنید.",
      { reply_markup: backKeyboard() }
    );
  });

  bot.callbackQuery("admin_pending", async (ctx) => {
    await ctx.answerCallbackQuery();

    if (!isAdmin(ctx)) {
      return ctx.reply("دسترسی مجاز نیست.");
    }

    const requests = loadStore().requests.filter(
      r => r.status === "pending"
    );

    if (!requests.length) {
      return ctx.reply("درخواست جدیدی وجود ندارد.");
    }

    for (const r of requests.slice(-20).reverse()) {
      await ctx.reply(
        `درخواست شماره ${r.id}\n` +
        `موضوع: ${r.subject}\n` +
        `کاربر: ${r.firstName || "-"}\n` +
        `شناسه: ${r.userId}\n` +
        `توضیحات: ${r.details || "-"}\n\n` +
        `تغییر وضعیت:\n/status ${r.id} in_progress`
      );
    }
  });

  bot.callbackQuery("admin_all", async (ctx) => {
    await ctx.answerCallbackQuery();

    if (!isAdmin(ctx)) {
      return ctx.reply("دسترسی مجاز نیست.");
    }

    const requests = loadStore().requests;

    if (!requests.length) {
      return ctx.reply("درخواستی ثبت نشده است.");
    }

    for (const r of requests.slice(-20).reverse()) {
      await ctx.reply(
        `#${r.id} | ${r.subject}\n` +
        `کاربر: ${r.firstName || "-"}\n` +
        `شناسه: ${r.userId}\n` +
        `وضعیت: ${statusLabel(r.status)}`
      );
    }
  });

  bot.callbackQuery("admin_stats", async (ctx) => {
    await ctx.answerCallbackQuery();

    if (!isAdmin(ctx)) {
      return ctx.reply("دسترسی مجاز نیست.");
    }

    const store = loadStore();

    const pending = store.requests.filter(
      r => r.status === "pending"
    ).length;

    const active = store.requests.filter(
      r => r.status === "in_progress"
    ).length;

    const completed = store.requests.filter(
      r => r.status === "completed"
    ).length;

    await ctx.reply(
      `آمار DOOMA\n\n` +
      `کاربران: ${store.users.length}\n` +
      `کل درخواست‌ها: ${store.requests.length}\n` +
      `در انتظار: ${pending}\n` +
      `در حال پیگیری: ${active}\n` +
      `پاسخ داده‌شده: ${completed}`
    );
  });

  bot.on("message:text", async (ctx, next) => {
    const userId = String(ctx.from.id);
    const state = userSteps.get(userId);

    if (!state) return next();

    const value = safeText(ctx.message.text);

    if (!value || value.startsWith("/")) {
      return ctx.reply(
        "لطفاً متن معتبر بفرستید یا /cancel را ارسال کنید."
      );
    }

    if (state.step === "subject") {
      state.subject = value;
      state.step = "details";

      userSteps.set(userId, state);

      return ctx.reply(
        "حالا توضیحات درخواست را بنویسید.\nاگر توضیحی ندارید، بنویسید: ندارم"
      );
    }

    if (state.step === "details") {
      const store = loadStore();

      const request = {
        id: store.nextRequestId++,
        userId,
        username: ctx.from.username || "",
        firstName: ctx.from.first_name || "",
        subject: state.subject,
        details: value === "ندارم" ? "" : value,
        status: "pending",
        createdAt: new Date().toISOString()
      };

      store.requests.push(request);
      saveStore(store);

      userSteps.delete(userId);

      await ctx.reply(
        `درخواست شما ثبت شد.\nشماره: ${request.id}\nوضعیت: در انتظار بررسی`,
        { reply_markup: mainKeyboard() }
      );

      await notifyAdmins(ctx, request);
    }
  });
}
