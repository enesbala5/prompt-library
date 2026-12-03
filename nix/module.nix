self:
{ config, lib, pkgs, options, ... }:
let
  cfg = config.programs."prompt-library";
  runtimeBase = if cfg.userRuntimeDir == null then "/run/user/0" else cfg.userRuntimeDir;
  configFile = "${config.xdg.configHome}/prompt-library/config.json";
  # Matches an agenix secret named prompt-library.json under the default secrets dir.
  defaultDecrypted = "${runtimeBase}/agenix/prompt-library.json";
  decrypted = if cfg.storage.decryptedPath != null then cfg.storage.decryptedPath else defaultDecrypted;
  source = if cfg.storage.type == "age" then decrypted else cfg.storage.path;
  trigger =
    if cfg.storage.type == "age" && cfg.storage.file != null
    then toString cfg.storage.file
    else cfg.storage.path;
  ageStorage = cfg.storage.type == "age";
  cli =
    if cfg.storage.agenixPackage == null
    then cfg.package
    else pkgs.writeShellApplication {
      name = "prompt-library";
      text = ''
        export PROMPT_LIBRARY_AGENIX=${lib.escapeShellArg (lib.getExe cfg.storage.agenixPackage)}
        exec ${lib.escapeShellArg (lib.getExe cfg.package)} "$@"
      '';
    };
  render = lib.getExe (pkgs.writeShellApplication {
    name = "render-prompt-library";
    text = ''
      umask 077
      : "''${RUNTIME_DIRECTORY:?RUNTIME_DIRECTORY is required}"
      if [[ ! -f ${lib.escapeShellArg source} ]]; then
        exit 0
      fi
      exec ${lib.escapeShellArg (lib.getExe cfg.package)} render \
        --config ${lib.escapeShellArg configFile} \
        --from ${lib.escapeShellArg source} \
        --runtime "$RUNTIME_DIRECTORY" \
        --no-link
    '';
  });
  configJson =
    {
      storage =
        if ageStorage then
          {
            type = "age";
            dir = cfg.storage.directory;
            identity = cfg.storage.identity;
            filename = "prompts.json.age";
          } // lib.optionalAttrs (cfg.storage.agenixPackage != null) {
            agenix = lib.getExe cfg.storage.agenixPackage;
          }
        else {
          type = "file";
          path = cfg.storage.path;
        };
      publicNames = cfg.publicNames;
    } // lib.optionalAttrs (cfg.userRuntimeDir != null) {
      runtime = "${runtimeBase}/prompt-library";
    } // lib.optionalAttrs (cfg.publicDir != null) {
      publicDir = cfg.publicDir;
    };
in
{
  options.programs."prompt-library" = {
    enable = lib.mkEnableOption "prompt-library";
    package = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
      defaultText = "prompt-library.packages.\${system}.default";
      description = "CLI package.";
    };
    userRuntimeDir = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      example = "/run/user/1000";
      description = "Private runtime directory, usually /run/user/<uid>. Required for adapter symlinks and age activation.";
    };
    publicNames = lib.mkOption {
      type = lib.types.listOf lib.types.str;
      default = [ ];
      description = "Names already used by public templates. Library entries cannot reuse them.";
    };
    publicDir = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      description = "Directory of public Markdown templates. Basenames are reserved.";
    };
    storage = {
      type = lib.mkOption {
        type = lib.types.enum [ "file" "age" ];
        default = "file";
        description = "file reads a plaintext JSON library. age decrypts during activation and re-encrypts through the CLI.";
      };
      path = lib.mkOption {
        type = lib.types.str;
        default = "${config.xdg.dataHome}/prompt-library/prompts.json";
        description = "Plaintext library used when type is file.";
      };
      file = lib.mkOption {
        type = lib.types.nullOr lib.types.path;
        default = null;
        description = "Ciphertext copied into the Nix store when type is age. Content changes restart rendering.";
      };
      directory = lib.mkOption {
        type = lib.types.nullOr lib.types.str;
        default = null;
        example = "/home/user/.local/share/prompt-library";
        description = "Writable directory containing prompts.json.age and agenix-rules.nix. The CLI edits this path, not the store copy.";
      };
      decryptedPath = lib.mkOption {
        type = lib.types.nullOr lib.types.str;
        default = null;
        description = "Decrypted library JSON. Null uses <userRuntimeDir>/agenix/prompt-library.json.";
      };
      identity = lib.mkOption {
        type = lib.types.str;
        default = "${config.home.homeDirectory}/.ssh/id_ed25519";
        description = "SSH private key the CLI uses to decrypt and re-encrypt.";
      };
      agenixPackage = lib.mkOption {
        type = lib.types.nullOr lib.types.package;
        default = null;
        description = "agenix package used by CLI writes. Activation decrypt still uses the agenix module.";
      };
    };
    adapters.pi.enable = lib.mkEnableOption "the Pi adapter symlink";
    adapters.pi.target = lib.mkOption {
      type = lib.types.str;
      default = ".pi/agent/private-prompts";
      description = "Symlink path relative to the home directory.";
    };
    adapters.opencode.enable = lib.mkEnableOption "the OpenCode adapter symlink";
    adapters.opencode.target = lib.mkOption {
      type = lib.types.str;
      default = "opencode/commands";
      description = "Symlink path relative to the XDG config directory.";
    };
  };

  config = lib.mkIf cfg.enable (lib.mkMerge [
    {
      assertions = [
        {
          assertion = !ageStorage || cfg.storage.file != null;
          message = "programs.prompt-library.storage.file is required when storage.type is age.";
        }
        {
          assertion = !ageStorage || cfg.storage.directory != null;
          message = "programs.prompt-library.storage.directory is required when storage.type is age.";
        }
        {
          assertion = !ageStorage || cfg.userRuntimeDir != null;
          message = "programs.prompt-library.userRuntimeDir is required when storage.type is age.";
        }
        {
          assertion = !(cfg.adapters.pi.enable || cfg.adapters.opencode.enable) || cfg.userRuntimeDir != null;
          message = "programs.prompt-library.userRuntimeDir is required when an adapter symlink is enabled.";
        }
        {
          assertion = !ageStorage || options ? age.secrets;
          message = "Import the agenix home-manager module and set age.secrets.prompt-library before using age storage.";
        }
      ];

      home.packages = [ cli ];
      xdg.configFile."prompt-library/config.json".text = builtins.toJSON configJson;

      home.file.${cfg.adapters.pi.target} = lib.mkIf cfg.adapters.pi.enable {
        source = config.lib.file.mkOutOfStoreSymlink "${runtimeBase}/prompt-library/current/pi";
      };
      xdg.configFile.${cfg.adapters.opencode.target} = lib.mkIf cfg.adapters.opencode.enable {
        source = config.lib.file.mkOutOfStoreSymlink "${runtimeBase}/prompt-library/current/opencode";
      };

      systemd.user.services.prompt-library = {
        Unit = {
          Description = "Render prompt library for coding harnesses";
          After = lib.optionals ageStorage [ "agenix.service" ];
          Requires = lib.optionals ageStorage [ "agenix.service" ];
        };
        Service = {
          Type = "oneshot";
          RemainAfterExit = true;
          ExecStart = render;
          RuntimeDirectory = "prompt-library";
          RuntimeDirectoryMode = "0700";
          RuntimeDirectoryPreserve = "yes";
          UMask = "0077";
          # Age ciphertext store paths change when the file changes, so Home
          # Manager restarts this unit. Plaintext libraries need a manual restart.
          Environment = [ "PROMPT_LIBRARY_SOURCE=${trigger}" ];
        };
        Install.WantedBy = [ "default.target" ];
      };
    }
  ]);
}
