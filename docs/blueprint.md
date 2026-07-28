# GroupGuard — Bot specification

**Archetype:** custom

**Voice:** professional and warm — write every user-facing message, button label, error, and empty state in this voice.

Automated Telegram group moderation bot with customizable onboarding, anti-spam enforcement, and admin controls. New members receive a welcome message with rules and must click a verification button to post. Spam triggers (link posting, message flooding) generate warnings and configurable escalations. Admins can manage users, configure rules, and view logs/stats.

> This is the complete contract for the bot. Implement EVERY entry point, flow, feature, integration, and edge case below. The completeness review checks the bot against this document after each build pass.

## Primary audience

- Telegram group owners
- Community moderators

## Success criteria

- Reduces spam messages by 70% within first week
- Achieves 90% verification rate for new members
- Maintains action log with 100% audit trail accuracy

## Entry points

Every feature must be reachable from the bot's command/button surface (button-first; only /start and /help are slash commands).

- **/start** (command, actor: user, command: /start) — Open main admin menu for group moderators
- **I’m human** (button, actor: user, callback: verify:confirm) — Verify new member identity to lift posting restrictions
  - inputs: user_id, join_time
  - outputs: unrestricted permissions, verification log entry
- **/warn** (command, actor: admin, command: /warn) — Issue warning to user with optional reason

## Flows

### new_member_onboarding
_Trigger:_ new_member_joined

1. Send welcome message with rules and verification button
2. Wait for verification click
3. Update member permissions to trusted
4. Log verification event

_Data touched:_ Member, Verification challenge

### anti_spam_monitoring
_Trigger:_ message_posted

1. Check message against active triggers
2. If trigger matched: send warning message
3. Update action log
4. Apply escalation if threshold exceeded

_Data touched:_ Moderation rule, Action log entry, Member

### admin_controls
_Trigger:_ /command

1. Verify admin privileges
2. Execute requested action (warn/mute/kick/ban)
3. Generate confirmation message
4. Update action log

_Data touched:_ Member, Action log entry, Bot settings

## Data entities

Durable data (must survive a restart) uses the toolkit's persistent store, never in-memory maps.

- **Member** _(retention: persistent)_ — Group participant with moderation status
  - fields: id, username, join_time, trusted_flag
- **Verification challenge** _(retention: session)_ — Pending verification state for new members
  - fields: message_id, expiry, verified_flag
- **Moderation rule** _(retention: persistent)_ — Configured spam detection pattern
  - fields: trigger_type, threshold, action
- **Action log entry** _(retention: persistent)_ — Record of moderation actions
  - fields: who, target, action, reason, timestamp
- **Bot settings** _(retention: persistent)_ — Group-specific configuration
  - fields: welcome_text, rules_text, auto_actions, trusted_list

## Integrations

- **Telegram Bot API** (required) — Message moderation and user interaction
Call external APIs against their real contract (correct endpoints, ids, params); credentials from env. Do not fake responses.

## Owner controls

- /warn [user]
- /mute [user] [duration]
- /kick [user]
- /ban [user]
- /trust [user]
- /untrust [user]
- /setwelcome [text]
- /setrules [text]
- /settrigger [type] [threshold] [action]
- /log
- /stats

## Notifications

- Admin summary reports of moderation activity
- Action log updates with timestamps and reasons

## Permissions & privacy

- Only reads public messages and metadata
- Cannot access private 1:1 chats
- Trusted user list is private to admins
- Action logs are visible to all group members by default

## Edge cases

- User leaves before verification
- Multiple spam triggers firing simultaneously
- Admin command used without proper permissions
- Verification button clicked after expiry

## Required tests

- Verify new member can't post until button clicked
- Test all spam triggers with threshold escalation
- Validate admin command access restrictions
- Confirm action log pagination works for 500 entries

## Assumptions

- Default spam triggers cover 80% of common spam patterns
- Verification button is sufficient for basic spam prevention
- Admins will manually handle complex moderation cases not covered by automation
