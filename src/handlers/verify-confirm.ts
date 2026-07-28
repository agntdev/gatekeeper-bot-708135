import { Composer } from "grammy";
import type { Ctx } from "../bot.js";
import { inlineButton, inlineKeyboard } from "../toolkit/index.js";

// Verification is performed by onboarding.ts, where the member-specific
// challenge is available. This companion action explains the flow from menus.
const composer = new Composer<Ctx>();

composer.callbackQuery("verify:status", async (ctx) => {
  await ctx.answerCallbackQuery();
  await ctx.editMessageText("New members tap I’m human on their welcome message before they can post.", {
    reply_markup: inlineKeyboard([[inlineButton("Back to menu", "menu:main")]]),
  });
});

export default composer;
