import { Composer } from "grammy";
import type { Ctx } from "../bot.js";
import { inlineButton, inlineKeyboard } from "../toolkit/index.js";
import { displayName, ensureMember, group, log, now } from "../groupguard/state.js";

const composer = new Composer<Ctx>();

composer.on("message:new_chat_members", async (ctx) => {
  const state = group(ctx);
  for (const user of ctx.message.new_chat_members) {
    if (user.is_bot) continue;
    const member = ensureMember(state, user);
    member.trustedFlag = false;
    state.challenges[String(user.id)] = { userId: user.id, expiry: now() + 15 * 60_000, verifiedFlag: false };
    try {
      await ctx.api.restrictChatMember(ctx.chat!.id, user.id, { can_send_messages: false });
    } catch {
      // The welcome still helps when the bot has not been granted restriction rights.
    }
    const welcome = `${state.settings.welcomeText}\n\nRules: ${state.settings.rulesText}`;
    const sent = await ctx.reply(welcome, { reply_markup: inlineKeyboard([[inlineButton("I’m human", "verify:confirm")]]) });
    state.challenges[String(user.id)].messageId = sent.message_id;
    log(state, { who: "GroupGuard", target: displayName(user), action: "verification requested", reason: "new member" });
  }
});

composer.on("message:left_chat_member", async (ctx) => {
  const state = group(ctx);
  const user = ctx.message.left_chat_member;
  const challenge = state.challenges[String(user.id)];
  if (!challenge || challenge.verifiedFlag) return;
  delete state.challenges[String(user.id)];
  log(state, { who: "GroupGuard", target: displayName(user), action: "verification cancelled", reason: "member left" });
});

composer.callbackQuery("verify:confirm", async (ctx) => {
  await ctx.answerCallbackQuery();
  const state = group(ctx);
  const user = ctx.from;
  const challenge = state.challenges[String(user.id)];
  if (!challenge || challenge.verifiedFlag) {
    await ctx.reply("You don’t have a pending verification. Ask an admin to welcome you again.");
    return;
  }
  if (now() > challenge.expiry) {
    delete state.challenges[String(user.id)];
    await ctx.reply("That verification link has expired. Ask an admin to send a fresh welcome.");
    return;
  }
  const member = ensureMember(state, user);
  try {
    await ctx.api.restrictChatMember(ctx.chat!.id, user.id, { can_send_messages: true, can_send_audios: true, can_send_documents: true, can_send_photos: true, can_send_videos: true, can_send_video_notes: true, can_send_voice_notes: true, can_send_polls: true, can_send_other_messages: true, can_add_web_page_previews: true, can_change_info: false, can_invite_users: true, can_pin_messages: false });
  } catch {
    await ctx.reply("You’re verified, but I couldn’t update posting permissions. Please ask an admin to check my group permissions.");
    return;
  }
  member.trustedFlag = true;
  if (!state.settings.trustedList.includes(user.id)) state.settings.trustedList.push(user.id);
  challenge.verifiedFlag = true;
  log(state, { who: displayName(user), target: displayName(user), action: "verified", reason: "verification button" });
  await ctx.editMessageText("You’re verified and can post in the group now.");
});

export default composer;
