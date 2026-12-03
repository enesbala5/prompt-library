# prompt-library

Encrypted, pluggable prompt store with a CLI and thin adapters for coding agents.

People (and agents) keep reusable `/name` prompts in one library. Storage is a module — ship an **age/agenix** backend as the recommended encrypted path, not the only one. A plain private file or “bring your own decrypted JSON” stays valid. Optional Nix/Home Manager wiring decrypts and renders; it does not own the product.

## Goals

- **Own your prompts** — fill the library with your templates; nothing proprietary ships in the box.
- **Agentic CLI** — non-interactive verbs so agents can `set` / `get` / `list` / `search` / `remove` prompts they (or you) want to keep.
- **Modular** — storage backends and harness adapters are separate extension points; adding Cursor, Zed, or another store should not rewrite the core.
- **Secrets policy is yours** — no hard-imposed vault. Encrypt with agenix if you want; point the renderer at a decrypted path if you do not.

## Shape (v1 direction)

| Layer | Responsibility |
| --- | --- |
| Core | Name validation, library schema (`description` + `body`), publish generations |
| Storage | Pluggable: age/agenix ciphertext, or plaintext / pre-decrypted path |
| CLI | `set`, `get`, `list`, `search`, `remove` (agent-friendly); interactive `edit` optional |
| Adapters | Render Markdown (or harness-native) into destinations (Pi, OpenCode, …) |
| Nix (optional) | Package CLI, decrypt secret, oneshot render, symlink into harness config |

## Non-goals (for now)

- Hosting or syncing other people’s prompt packs
- Replacing each harness’s native prompt UX
- Mandating Nix or agenix for every user

## Reference implementation

An in-tree prototype lives in [`enesbala5/config`](https://github.com/enesbala5/config) under `tools/prompts/` plus `nix/nixos/modules/home/programs/prompt-library.nix`. That checkout is a **reference only** — personal ciphertext, host-specific rebuild steps, and hardcoded paths stay there. This repo is the extract + redesign.

## Status

Scaffolding. Tracking work: see GitHub issues.
