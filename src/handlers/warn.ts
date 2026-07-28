import { Composer } from "grammy";
import type { Ctx } from "../bot.js";
import { inlineButton, inlineKeyboard } from "../toolkit/index.js";

// /warn is implemented with the other permission-sensitive controls. Keep a
// discoverable button here without registering a second command route.
const composer = new Composer<Ctx>();

composer.callbackQuery("warn:guide", async (ctx) => {
  await ctx.answerCallbackQuery();
  await ctx.editMessageText("Reply to a member and use /warn with an optional reason to leave a clear moderation record.", {
    reply_markup: inlineKeyboard([[inlineButton("Back to menu", "menu:main")]]),
  });
});

export default composer;
