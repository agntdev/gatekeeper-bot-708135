import { Composer } from "grammy";
import type { Ctx } from "../bot.js";
import { inlineButton, inlineKeyboard, registerMainMenuItem } from "../toolkit/index.js";
import { backKeyboard, displayName, ensureMember, group, log, now, parseTarget, type ModerationAction, type TriggerType } from "../groupguard/state.js";

registerMainMenuItem({ label: "Admin controls", data: "admin:menu", order: 10 });
registerMainMenuItem({ label: "Activity log", data: "log:0", order: 20 });
registerMainMenuItem({ label: "Group stats", data: "stats:show", order: 30 });

const composer = new Composer<Ctx>();
const COMMANDS = ["warn", "mute", "kick", "ban", "trust", "untrust", "setwelcome", "setrules", "settrigger", "log", "stats"] as const;

async function admin(ctx: Ctx): Promise<boolean> {
  if (!ctx.from || !ctx.chat || ctx.chat.type === "private") return false;
  try {
    const member = await ctx.api.getChatMember(ctx.chat.id, ctx.from.id);
    return member.status === "administrator" || member.status === "creator";
  } catch { return false; }
}
async function requireAdmin(ctx: Ctx): Promise<boolean> {
  if (await admin(ctx)) return true;
  await ctx.reply("This control is for group admins. Ask an admin to run it in the group.");
  return false;
}
function commandTail(ctx: Ctx): string {
  return (ctx.message?.text ?? "").replace(/^\/\w+(?:@\w+)?\s*/, "").trim();
}
function targetLabel(state: ReturnType<typeof group>, id: number): string {
  const member = state.members[String(id)];
  return member ? `@${member.username}` : "that member";
}
function durationSeconds(value: string | undefined): number | undefined {
  const match = /^(\d+)(m|h|d)$/.exec(value ?? "");
  if (!match) return undefined;
  return Number(match[1]) * ({ m: 60, h: 3600, d: 86400 } as const)[match[2] as "m" | "h" | "d"];
}
async function perform(ctx: Ctx, action: ModerationAction, target: number, reason: string, duration?: number): Promise<boolean> {
  try {
    if (action === "mute") await ctx.api.restrictChatMember(ctx.chat!.id, target, { can_send_messages: false }, { until_date: Math.floor((now() + (duration ?? 3600) * 1000) / 1000) });
    if (action === "kick") { await ctx.api.banChatMember(ctx.chat!.id, target); await ctx.api.unbanChatMember(ctx.chat!.id, target); }
    if (action === "ban") await ctx.api.banChatMember(ctx.chat!.id, target);
    return true;
  } catch { return false; }
}
function logText(ctx: Ctx, page: number): { text: string; markup: ReturnType<typeof inlineKeyboard> } {
  const entries = group(ctx).logs;
  const pages = Math.max(1, Math.ceil(entries.length / 10));
  const current = Math.max(0, Math.min(page, pages - 1));
  const slice = entries.slice().reverse().slice(current * 10, current * 10 + 10);
  const text = slice.length === 0 ? "No moderation activity yet — actions will appear here." : `Recent moderation activity (${current + 1}/${pages})\n\n${slice.map((entry) => `${entry.action}: ${entry.target} — ${entry.reason}`).join("\n")}`;
  const row = [] as ReturnType<typeof inlineButton>[];
  if (current > 0) row.push(inlineButton("Previous", `log:${current - 1}`));
  if (current + 1 < pages) row.push(inlineButton("Next", `log:${current + 1}`));
  return { text, markup: inlineKeyboard([... (row.length ? [row] : []), [inlineButton("Back to menu", "menu:main")]]) };
}

composer.callbackQuery("admin:menu", async (ctx) => {
  await ctx.answerCallbackQuery();
  if (!(await admin(ctx))) { await ctx.editMessageText("Admin controls are available to group admins in the group chat.", { reply_markup: backKeyboard() }); return; }
  await ctx.editMessageText("Manage protection settings or reply to a member with a moderation command.", { reply_markup: inlineKeyboard([[inlineButton("Welcome message", "admin:welcome")], [inlineButton("Group rules", "admin:rules")], [inlineButton("Spam triggers", "admin:triggers")], [inlineButton("Back to menu", "menu:main")]]) });
});
composer.callbackQuery("admin:welcome", async (ctx) => { await ctx.answerCallbackQuery(); if (!(await admin(ctx))) return; ctx.session.groupGuardDraft = { kind: "welcome", expiry: now() + 5 * 60_000 }; await ctx.reply("Send the welcome message you want new members to receive.", { reply_markup: { force_reply: true, input_field_placeholder: "Type a welcome message" } }); });
composer.callbackQuery("admin:rules", async (ctx) => { await ctx.answerCallbackQuery(); if (!(await admin(ctx))) return; ctx.session.groupGuardDraft = { kind: "rules", expiry: now() + 5 * 60_000 }; await ctx.reply("Send the rules you want new members to see.", { reply_markup: { force_reply: true, input_field_placeholder: "Type the group rules" } }); });
composer.callbackQuery("admin:triggers", async (ctx) => { await ctx.answerCallbackQuery(); if (!(await admin(ctx))) return; await ctx.editMessageText("Use /settrigger links 1 warn or /settrigger flood 5 mute to set a spam rule.", { reply_markup: backKeyboard() }); });

composer.callbackQuery(/^log:(\d+)$/, async (ctx) => { await ctx.answerCallbackQuery(); const view = logText(ctx, Number(ctx.match[1])); await ctx.editMessageText(view.text, { reply_markup: view.markup }); });
composer.callbackQuery("stats:show", async (ctx) => { await ctx.answerCallbackQuery(); if (!(await admin(ctx))) { await ctx.editMessageText("Group stats are available to group admins in the group chat.", { reply_markup: backKeyboard() }); return; } const state = group(ctx); const trusted = state.memberIds.filter((id) => state.members[String(id)]?.trustedFlag).length; await ctx.editMessageText(`Your group has ${state.memberIds.length} tracked members, ${trusted} trusted members, and ${state.logs.length} logged actions.`, { reply_markup: backKeyboard() }); });

composer.command("warn", async (ctx) => {
  if (!(await requireAdmin(ctx))) return;
  const target = parseTarget(ctx); if (!target) { await ctx.reply("Reply to a member’s message or add their numeric user ID, then include an optional reason."); return; }
  const state = group(ctx); ensureMember(state, { id: target }); const reason = commandTail(ctx).replace(/^\d+\s*/, "") || "admin warning";
  const member = state.members[String(target)]; member.warnings += 1; log(state, { who: displayName(ctx.from!), target: targetLabel(state, target), action: "warning", reason });
  await ctx.reply(`I’ve warned ${targetLabel(state, target)}.`, { reply_markup: backKeyboard() });
});
for (const action of ["mute", "kick", "ban"] as ModerationAction[]) {
  composer.command(action, async (ctx) => {
    if (!(await requireAdmin(ctx))) return;
    const target = parseTarget(ctx); if (!target) { await ctx.reply("Reply to a member’s message or add their numeric user ID so I know who to moderate."); return; }
    const bits = commandTail(ctx).split(/\s+/); const seconds = action === "mute" ? durationSeconds(bits[1]) : undefined;
    if (action === "mute" && !seconds) { await ctx.reply("Add a duration such as 30m, 2h, or 1d after the member ID."); return; }
    const state = group(ctx); ensureMember(state, { id: target }); const ok = await perform(ctx, action, target, "admin action", seconds);
    log(state, { who: displayName(ctx.from!), target: targetLabel(state, target), action: ok ? action : `${action} failed`, reason: "admin action" });
    await ctx.reply(ok ? `I’ve ${action === "mute" ? "muted" : action === "kick" ? "removed" : "banned"} ${targetLabel(state, target)}.` : "I couldn’t apply that action. Check that I’m a group admin with the needed permission.");
  });
}
for (const kind of ["trust", "untrust"] as const) composer.command(kind, async (ctx) => { if (!(await requireAdmin(ctx))) return; const target = parseTarget(ctx); if (!target) { await ctx.reply("Reply to a member’s message or add their numeric user ID."); return; } const state = group(ctx); const member = ensureMember(state, { id: target }); member.trustedFlag = kind === "trust"; if (kind === "trust" && !state.settings.trustedList.includes(target)) state.settings.trustedList.push(target); if (kind === "untrust") state.settings.trustedList = state.settings.trustedList.filter((id) => id !== target); log(state, { who: displayName(ctx.from!), target: targetLabel(state, target), action: kind, reason: "admin setting" }); await ctx.reply(kind === "trust" ? `${targetLabel(state, target)} is now trusted.` : `${targetLabel(state, target)} is no longer trusted.`); });

for (const setting of ["welcome", "rules"] as const) composer.command(setting === "welcome" ? "setwelcome" : "setrules", async (ctx) => { if (!(await requireAdmin(ctx))) return; const value = commandTail(ctx); if (!value) { ctx.session.groupGuardDraft = { kind: setting, expiry: now() + 5 * 60_000 }; await ctx.reply(`Send the ${setting === "welcome" ? "welcome message" : "group rules"} you want to use.`, { reply_markup: { force_reply: true, input_field_placeholder: setting === "welcome" ? "Type a welcome message" : "Type the group rules" } }); return; } group(ctx).settings[setting === "welcome" ? "welcomeText" : "rulesText"] = value.slice(0, 3000); log(group(ctx), { who: displayName(ctx.from!), target: "group", action: `${setting} updated`, reason: "admin setting" }); await ctx.reply(`Your ${setting === "welcome" ? "welcome message" : "group rules"} are updated.`); });

composer.command("settrigger", async (ctx) => { if (!(await requireAdmin(ctx))) return; const [type, thresholdText, action] = commandTail(ctx).split(/\s+/); if (!((type === "links" || type === "flood") && /^\d+$/.test(thresholdText ?? "") && ["warn", "mute", "kick", "ban"].includes(action))) { await ctx.reply("Use /settrigger links 1 warn or /settrigger flood 5 mute."); return; } const state = group(ctx); state.rules[type as TriggerType] = { triggerType: type as TriggerType, threshold: Number(thresholdText), action: action as ModerationAction }; log(state, { who: displayName(ctx.from!), target: "group", action: "trigger updated", reason: type }); await ctx.reply(`The ${type} trigger is set to ${action} after ${thresholdText} signal${thresholdText === "1" ? "" : "s"}.`); });
composer.command("log", async (ctx) => { const view = logText(ctx, 0); await ctx.reply(view.text, { reply_markup: view.markup }); });
composer.command("stats", async (ctx) => { if (!(await requireAdmin(ctx))) return; const state = group(ctx); const trusted = state.memberIds.filter((id) => state.members[String(id)]?.trustedFlag).length; await ctx.reply(`Your group has ${state.memberIds.length} tracked members, ${trusted} trusted members, and ${state.logs.length} logged actions.`); });

composer.on("message:text", async (ctx, next) => { const draft = ctx.session.groupGuardDraft; if (!draft || ctx.message.text.startsWith("/")) return next(); if (now() > draft.expiry) { delete ctx.session.groupGuardDraft; await ctx.reply("That setup window expired. Open Admin controls and try again."); return; } if (!(await requireAdmin(ctx))) return; if (draft.kind === "welcome") group(ctx).settings.welcomeText = ctx.message.text.slice(0, 3000); else if (draft.kind === "rules") group(ctx).settings.rulesText = ctx.message.text.slice(0, 3000); else return next(); log(group(ctx), { who: displayName(ctx.from!), target: "group", action: `${draft.kind} updated`, reason: "admin setting" }); delete ctx.session.groupGuardDraft; await ctx.reply(`Your ${draft.kind === "welcome" ? "welcome message" : "group rules"} are updated.`); });

export default composer;
