# Plan: Prompts now without rebuilding.

- Status: draft
- Created: 2026-12-03T22:36:11.883Z
- Project: `/home/e/dev/prompt-library`

## Steps

- [ ] 1. Prompts now without rebuilding.
- [ ] 2. Make future edits rebuild-free.
- [ ] 3. With one final rebuild.

## Plan

The CLI is working. Pi is missing the prompts because `prompts.json.age` was created after the rebuild and is still untracked. The active generation has the CLI but no render service or Pi adapter link. `/reload` alone won’t fix that yet.

Plan:
1. **Use the prompts now without rebuilding.** Run `prompt-library render --no-link`, then launch `pi --prompt-template "$XDG_RUNTIME_DIR/prompt-library/current/pi"`. This renders private runtime files without touching Home Manager’s links. It applies to that Pi launch only.
2. **Make future edits rebuild-free.** In `~/config/nix/nixos/modules/home/programs/prompt-library.nix`, install the adapter links even when the library doesn’t exist yet. Replace the store-snapshot renderer with a user service that reads the working ciphertext at login and when it changes. Keep the existing atomic publish step so a decryption or render failure leaves the last good generation in place.
3. **Verify with one final rebuild.** Test first save, edit, removal, and login, including that the watcher catches repeated saves (the CLI replaces the ciphertext atomically). After that, the workflow is **save → `/reload` in Pi**. Update `~/config/tools/prompts/README.md` to separate Git backup from local publishing.

No files changed.
