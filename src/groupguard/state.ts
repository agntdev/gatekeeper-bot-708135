import type { Ctx, Session } from "../bot.js";

export type ModerationAction = "warn" | "mute" | "kick" | "ban";
export type TriggerType = "links" | "flood";

export interface Member {
  id: number;
  username: string;
  joinTime: number;
  trustedFlag: boolean;
  warnings: number;
  triggerCounts: Partial<Record<TriggerType, number>>;
  recentMessages: number[];
}
export interface Challenge { userId: number; messageId?: number; expiry: number; verifiedFlag: boolean }
export interface Rule { triggerType: TriggerType; threshold: number; action: ModerationAction }
export interface ActionLog { who: string; target: string; action: string; reason: string; timestamp: number }
export interface Settings { welcomeText: string; rulesText: string; autoActions: boolean; trustedList: number[] }
export interface GroupState {
  members: Record<string, Member>;
  memberIds: number[];
  challenges: Record<string, Challenge>;
  rules: Record<TriggerType, Rule>;
  logs: ActionLog[];
  settings: Settings;
}

declare module "../bot.js" {
  interface Session {
    /** Persistent group data, stored by the toolkit's Redis/DO adapter in production. */
    groupGuard?: GroupState;
    /** Short-lived administrator text-entry flow. */
    groupGuardDraft?: { kind: "welcome" | "rules" | "trigger"; expiry: number };
  }
}

let clock: () => number = () => new Date().getTime();
/** Test seam for every expiry and moderation time decision. */
export function now(): number { return clock(); }
export function setClockForTests(next?: () => number): void { clock = next ?? (() => new Date().getTime()); }

const defaults = (): GroupState => ({
  members: {}, memberIds: [], challenges: {},
  rules: {
    links: { triggerType: "links", threshold: 1, action: "warn" },
    flood: { triggerType: "flood", threshold: 5, action: "mute" },
  },
  logs: [],
  settings: {
    welcomeText: "Welcome to the group. Read the rules, then confirm you’re human to join the conversation.",
    rulesText: "Be respectful. Don’t post spam or unsolicited links.",
    autoActions: true,
    trustedList: [],
  },
});

export function group(ctx: Ctx): GroupState { return (ctx.session.groupGuard ??= defaults()); }

export function displayName(user: { id: number; username?: string; first_name?: string }): string {
  return user.username ? `@${user.username}` : user.first_name || `member ${user.id}`;
}

export function ensureMember(state: GroupState, user: { id: number; username?: string; first_name?: string }, joined = now()): Member {
  const key = String(user.id);
  let member = state.members[key];
  if (!member) {
    member = { id: user.id, username: user.username ?? user.first_name ?? "member", joinTime: joined, trustedFlag: false, warnings: 0, triggerCounts: {}, recentMessages: [] };
    state.members[key] = member;
    state.memberIds.push(user.id);
  }
  member.triggerCounts ??= {};
  return member;
}

export function log(state: GroupState, entry: Omit<ActionLog, "timestamp">): void {
  state.logs.push({ ...entry, timestamp: now() });
}

export function parseTarget(ctx: Ctx): number | undefined {
  const reply = ctx.message?.reply_to_message?.from;
  if (reply && !reply.is_bot) return reply.id;
  const arg = ctx.message?.text?.trim().split(/\s+/)[1];
  if (arg && /^\d+$/.test(arg)) return Number(arg);
  return undefined;
}

export function backKeyboard() {
  return { inline_keyboard: [[{ text: "Back to menu", callback_data: "menu:main" }]] };
}
