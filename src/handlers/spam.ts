import { Composer } from "grammy";
import type { Ctx } from "../bot.js";
import { displayName, ensureMember, group, log, now, type ModerationAction } from "../groupguard/state.js";

const composer = new Composer<Ctx>();
const FLOOD_WINDOW_MS = 30_000;

async function apply(ctx: Ctx, target: number, action: ModerationAction, reason: string): Promise<boolean> {
  try {
    if (action === "mute") {
      await ctx.api.restrictChatMember(ctx.chat!.id, target, { can_send_messages: false }, { until_date: Math.floor((now() + 60 * 60_000) / 1000) });
    } else if (action === "kick") {
      await ctx.api.banChatMember(ctx.chat!.id, target);
      await ctx.api.unbanChatMember(ctx.chat!.id, target);
    } else if (action === "ban") {
      await ctx.api.banChatMember(ctx.chat!.id, target);
    }
    return true;
  } catch { return false; }
}

composer.on("message:text", async (ctx, next) => {
  if (!ctx.from || ctx.from.is_bot || ctx.message.text.startsWith("/")) return next();
  const state = group(ctx);
  const member = ensureMember(state, ctx.from);
  if (member.trustedFlag || !state.settings.autoActions) return next();
  const text = ctx.message.text;
  const matches = new Set<"links" | "flood">();
  if (/(https?:\/\/|www\.|t\.me\/)/i.test(text)) matches.add("links");
  member.recentMessages = member.recentMessages.filter((time) => now() - time <= FLOOD_WINDOW_MS);
  member.recentMessages.push(now());
  if (member.recentMessages.length >= state.rules.flood.threshold) matches.add("flood");
  if (!matches.size) return next();
  member.warnings += 1;
  const triggeredActions = [...matches].flatMap((kind) => {
    member.triggerCounts[kind] = (member.triggerCounts[kind] ?? 0) + 1;
    const rule = state.rules[kind];
    // Flood enters `matches` only once its message-count threshold is reached;
    // links enter on each occurrence, so link rules count repeated matches here.
    const reached = kind === "flood" || member.triggerCounts[kind]! >= rule.threshold;
    return reached && rule.action !== "warn" ? [rule.action] : [];
  });
  const reasons = [...matches].map((kind) => kind === "links" ? "link posting" : "message flooding").join(" and ");
  log(state, { who: "GroupGuard", target: displayName(ctx.from), action: "warning", reason: reasons });
  let result = "I’ve flagged that message as possible spam. Please slow down and follow the group rules.";
  const priority: Array<Exclude<ModerationAction, "warn">> = ["ban", "kick", "mute"];
  const escalation = priority.find((action) => triggeredActions.includes(action));
  if (escalation) {
    const done = await apply(ctx, member.id, escalation, reasons);
    log(state, { who: "GroupGuard", target: displayName(ctx.from), action: done ? escalation : `${escalation} failed`, reason: reasons });
    result = done ? `I’ve applied a ${escalation} after repeated spam signals.` : "I flagged the spam, but I need an admin with moderation permissions to apply the next step.";
  }
  await ctx.reply(result);
});

export default composer;
