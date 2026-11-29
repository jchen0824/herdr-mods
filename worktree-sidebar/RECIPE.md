# Worktree Sidebar

Keep Spaces compact by showing tab lists only when you expand a linked Git worktree space. Fold each space's group independently in Agents.

![Worktree Sidebar preview with sample data](preview.png)

## What you see

- Spaces keeps its machine groups, colored space avatars and branch information. A linked worktree has a 22px chevron control.
- Expanded worktree tabs appear as indented 25px rows. The active tab is highlighted. Prefer an agent pane in a split tab and show its live title and program icon. Fall back to the agent name. Preserve custom tab names and label unnamed shells by tab position. Hover to read a truncated name.
- In Agents' **Grouped by space** view, a chevron appears on each header. A folded group shows its session count and the most urgent active status among its agents and sub-agents.
- Hovering an agent row shows a **Rename** button beside Pin. Custom pane names (`pane_name`) take precedence over automatic titles.

## How it behaves

Click a space row to switch spaces. Right-click the row and choose New terminal to start a shell in that space, including when another space is active. Click a worktree's chevron to show or hide its tabs. Click a tab row to select it even if its space is currently inactive. Click an Agents group header to fold or unfold it. Click the hover **Rename** button or double-click an agent row to open Herdr's rename prompt (`tab.rename` for single-agent tabs, `pane.rename` when multiple agents share a tab). Spaces starts with worktree tab lists closed and Agents starts with groups open. Both panels save their choices independently.

## Built from

The companion `worktree-space-menu` adapts the shipped menu and calls `tab.new` with the clicked space ID. The `worktree-spaces` and `worktree-agents` mods adapt Herdr's shipped panels. Spaces uses its existing Git metadata to recognize a linked worktree, reads tabs from `spaces()`, and selects by ID with `tab.select`. Agents uses the grouped view's existing space IDs and keeps the fold state in local storage.

For Antigravity (`agy`) auto-titles, `scripts/herdr-agy-auto-title.sh` queries `ConversationService/GetConversation` over localhost and syncs the conversation title into its Herdr tab via `herdr-app do tab.rename` (without overwriting manual renames). Install it on machines that use `agy` by running:

```sh
sh worktree-sidebar/scripts/install-agy-hook.sh
```

This copies the hook script into `~/.gemini/config/scripts/herdr-auto-title.sh` and merges the `herdr-auto-title` entry into `~/.gemini/config/hooks.json` without disturbing existing hooks.

## Watch out

Use the full machine-qualified IDs from the app for remote spaces and tabs. The compact sidebar rail shows its existing icons. Worktree recognition depends on Git metadata being readable on the space's machine.

## Done when

- All three mods pass `herdr-app check`.
- Ordinary spaces remain single rows. A linked worktree expands independently and a tab row opens its tab.
- A grouped Agents header folds independently and its saved state survives a reload.
- Clicking the hover Rename button or double-clicking an agent row opens Herdr's rename prompt (`tab.rename` for single-agent tabs, `pane.rename` for split panes).
- On machines with `agy` installed, `sh worktree-sidebar/scripts/install-agy-hook.sh` has been run so `agy` sessions automatically populate their Herdr tab title.
