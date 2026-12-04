# prompt-library

Encrypted, pluggable prompt store with a CLI and thin adapters for coding agents.

People (and agents) keep reusable `/name` prompts in one library. Storage is a module — ship an **age/agenix** backend as the recommended encrypted path, not the only one. A plain private file or “bring your own decrypted JSON” stays valid. Optional Nix/Home Manager wiring decrypts and renders; it does not own the product.

## Goals

- **Own your prompts** — fill the library with your templates; nothing proprietary ships in the box.
- **Agentic CLI** — non-interactive verbs so agents can `set` / `get` / `list` / `search` / `remove` prompts they (or you) want to keep.
- **Modular** — storage backends and harness adapters are separate extension points; adding Cursor, Zed, or another store should not rewrite the core.
- **Secrets policy is yours** — no hard-imposed vault. Encrypt with agenix if you want; point the renderer at a decrypted path if you do not.

## Shape

| Layer | Responsibility |
| --- | --- |
| Core | Name validation, library schema (`description` + `body`), publish generations |
| Storage | Pluggable: age/agenix ciphertext, or plaintext / pre-decrypted path |
| CLI | `set`, `get`, `list`, `search`, `remove` (agent-friendly); interactive `edit` optional |
| Adapters | Render Markdown into destinations (Pi, OpenCode) |
| Nix (optional) | Package CLI, decrypt secret, oneshot render, symlink into harness config |

Names are lowercase kebab-case, up to 64 characters. Pi's built-in commands are reserved. A record is `{ "description"?: string, "body": string }`. Descriptions are one line, at most 160 characters.

OpenCode runs shell interpolation inside installed prompts. Only render prompts you trust. Do not put credentials in prompt bodies.

## Quickstart (plaintext)

Requires Node 20+.

```bash
node bin/prompt-library.mjs set review-diff \
  --description "Review a diff" \
  --body "Look at the diff and list the risks."
node bin/prompt-library.mjs list
node bin/prompt-library.mjs render
```

With no config, the library is `$XDG_DATA_HOME/prompt-library/prompts.json` (mode `0600`) and render writes `$XDG_RUNTIME_DIR/prompt-library/current/{pi,opencode}/<name>.md`. A missing library file does not clear an existing render; save `{}` and render again to publish an empty set.

To symlink those trees into the harnesses, add `$XDG_CONFIG_HOME/prompt-library/config.json`:

```json
{
  "adapters": {
    "pi": { "destination": "/home/user/.pi/agent/private-prompts" },
    "opencode": { "destination": "/home/user/.config/opencode/commands" }
  }
}
```

`render` creates a destination only when it is missing or already points at this runtime. Move an existing directory out of the way first. `render --no-link` still generates the Markdown and switches `current`, but does not create or modify the configured adapter links. Existing links to `current` see the new generation.

Agents should pass `--json` to `get`, `list`, and `search`, and `--yes` to `remove`. `set` reads `--body`, `--file`, or stdin. A file or stdin stream may start with:

```markdown
---
description: "Short label"
---
Prompt body
```

`--body` is stored literally and is not parsed as a document. `search` is a case-insensitive substring match on the name, description, and body. It prints matching names, not bodies.

`edit <name>` is the human path. It uses `$PROMPT_LIBRARY_EDITOR`, then `$VISUAL`, then `$EDITOR`, then `vi`, and needs a private `$XDG_RUNTIME_DIR`.

## Quickstart (agenix)

Put `prompts.json.age` and `agenix-rules.nix` in a directory you choose. The rules file maps that filename to recipient SSH public keys:

```nix
{
  "prompts.json.age".publicKeys = [
    "ssh-ed25519 AAAA... you@host"
  ];
}
```

`agenix` must be on `PATH` (or set `PROMPT_LIBRARY_AGENIX`). The identity is the matching private key, by default `~/.ssh/id_ed25519`.

```bash
node bin/prompt-library.mjs --storage age \
  --dir ~/.local/share/prompt-library \
  --identity ~/.ssh/id_ed25519 \
  set review-diff --body "Look at the diff and list the risks."
```

The same `get` / `list` / `search` / `remove --yes` / `render` commands work. Plaintext is decrypted only long enough to edit or render, in a private temp directory, and errors do not print library contents.

`render --from decrypted.json` publishes an already-decrypted library. That is what the Nix module runs in snapshot mode, after agenix has decrypted the secret.

## Storage

`src/storage/` exposes `load`, `exists`, and `transaction`. A transaction holds an exclusive lock, then reads, mutates, and writes.

| Backend | Config | Notes |
| --- | --- | --- |
| `file` | `storage.path` | Plaintext JSON. Missing file reads as empty. Writes use rename. |
| `age` | `storage.dir`, `storage.identity` | `prompts.json.age` plus `agenix-rules.nix` in the directory. |

Add a backend by implementing that object and registering it in `src/storage/index.mjs`. Paths come from flags, environment, or the JSON config. Nothing is hardcoded to a home-directory layout.

Config resolution order is flags, then `PROMPT_LIBRARY_*` environment variables, then `$XDG_CONFIG_HOME/prompt-library/config.json`, then the XDG defaults. JSON is the config format so the CLI stays dependency-free.

## Adapters

`render` writes a private generation directory and atomically swaps `current` to it. A failed render leaves the previous generation in place. Pi and OpenCode both receive Markdown with a `description` frontmatter. They are separate adapters so later formats can diverge.

```text
$runtime/current/pi/<name>.md
$runtime/current/opencode/<name>.md
```

Register another adapter in `src/adapters/index.mjs` with an `id`, `filename(name)`, and `render(name, entry)`. Core publish does not know about Pi or OpenCode. Cursor and Zed are not implemented.

## Nix

```nix
{
  inputs.prompt-library.url = "github:enesbala5/prompt-library";

  outputs = { home-manager, prompt-library, ... }: {
    # home-manager.lib.homeManagerConfiguration { modules = [
    #   prompt-library.homeManagerModules.default
    #   { programs."prompt-library".enable = true; ... }
    # ]; }
  };
}
```

Plaintext:

```nix
programs."prompt-library" = {
  enable = true;
  userRuntimeDir = "/run/user/1000"; # /run/user/<uid>
  adapters.pi.enable = true;
  adapters.opencode.enable = true;
};
```

### Age snapshot (default)

Import the agenix Home Manager module in the same configuration. The secret name `prompt-library.json` matches the module's default decrypted path.

```nix
age.secrets.prompt-library = {
  name = "prompt-library.json";
  file = ./secrets/prompts.json.age;
  mode = "0400";
};
programs."prompt-library" = {
  enable = true;
  userRuntimeDir = "/run/user/1000";
  storage = {
    type = "age";
    file = ./secrets/prompts.json.age; # Nix path; content changes rerun render
    directory = "/home/user/.local/share/prompt-library"; # writable dir the CLI edits
    identity = "/home/user/.ssh/id_ed25519";
    # agenixPackage = pkgs.agenix;
    # decryptedPath = config.age.secrets.prompt-library.path; # if the secret path is custom
  };
  adapters.pi.enable = true;
  adapters.opencode.enable = true;
};
```

`storage.file` is the store copy agenix decrypts. `storage.directory` is the working copy that contains the ciphertext and `agenix-rules.nix`. After `set`, apply the Home Manager configuration again so the new ciphertext is decrypted and rendered. For a plaintext library, restart the user service after writes: `systemctl --user restart prompt-library`.

### Live age (no rebuild after edits)

Use this when the CLI edits a working ciphertext that the user service can decrypt directly. Point `agenixPackage` at the agenix executable package from your flake inputs. Do not configure `age.secrets.prompt-library`, `storage.file`, or `storage.decryptedPath` for this mode.

```nix
programs."prompt-library" = {
  enable = true;
  userRuntimeDir = "/run/user/1000"; # use the user's runtime directory
  storage = {
    type = "age";
    ageMode = "live";
    directory = "/home/user/.local/share/prompt-library";
    identity = "/home/user/.ssh/id_ed25519";
    agenixPackage = inputs.agenix.packages.${pkgs.stdenv.hostPlatform.system}.default;
  };
  adapters.pi.enable = true;
  adapters.opencode.enable = true;
};
```

Apply Home Manager once to install the links and user service. The service renders at startup and checks `prompts.json.age` once a second for creation and changes, including atomic replacements by `edit`, `set`, and `remove`. Changes that arrive during a render queue another render. The ciphertext need not exist at configuration time or be in Git or the Nix store. Keep `agenix-rules.nix` beside it. The configured identity must work unattended in the user service; keep snapshot mode if you rely on a separately provisioned decryption identity.

After a save, reload your harness (in Pi, `/reload`) once the render completes. Check failures with `journalctl --user -u prompt-library.service`. Missing or unreadable ciphertext leaves the last rendered generation in place for the session. To publish no prompts, remove all entries rather than deleting the file. Back up the ciphertext separately if you want to restore it on another machine.

The module does not depend on any personal configuration repository. Adapter targets and the runtime directory are options.

## Tests

```bash
node --test
```

The age test needs `agenix` and `ssh-keygen`. It generates a disposable key and does not read your real library.

## Decisions

- Node ESM, no runtime dependencies. Tests use `node:test`.
- Config is JSON under `$XDG_CONFIG_HOME/prompt-library/config.json`, not TOML.
- License is MIT.
- `search` is a case-insensitive substring match for v1.

## Non-goals

- Hosting or syncing other people’s prompt packs
- Replacing each harness’s native prompt UX
- Mandating Nix or agenix for every user

## Reference implementation

An in-tree prototype lives in [`enesbala5/config`](https://github.com/enesbala5/config) under `tools/prompts/` plus `nix/nixos/modules/home/programs/prompt-library.nix`. That checkout is a **reference only** — personal ciphertext, host-specific rebuild steps, and hardcoded paths stay there. This repo is the extract + redesign.
