self:
{ config, lib, pkgs, options, ... }:
let
  cfg = config.programs."prompt-library";
  runtimeBase = if cfg.userRuntimeDir == null then "/run/user/0" else cfg.userRuntimeDir;
  configFile = "${config.xdg.configHome}/prompt-library/config.json";
  # Matches an agenix secret named prompt-library.json under the default secrets dir.
  defaultDecrypted = "${runtimeBase}/agenix/prompt-library.json";
  decrypted = if cfg.storage.decryptedPath != null then cfg.storage.decryptedPath else defaultDecrypted;
  ageStorage = cfg.storage.type == "age";
  liveAge = ageStorage && cfg.storage.ageMode == "live";
  snapshotAge = ageStorage && !liveAge;
  ciphertext = "${if cfg.storage.directory == null then "" else cfg.storage.directory}/prompts.json.age";
  source = if liveAge then ciphertext else if ageStorage then decrypted else cfg.storage.path;
  cli =
    if cfg.storage.agenixPackage == null
    then cfg.package
    else pkgs.writeShellApplication {
      name = "prompt-library";
      meta.mainProgram = "prompt-library";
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
      if [[ ! -e ${lib.escapeShellArg source} ]]; then
        exit 0
      fi
      exec ${lib.escapeShellArg (lib.getExe cli)} render \
        --config ${lib.escapeShellArg configFile} \
        ${if liveAge then "--storage age --dir ${lib.escapeShellArg cfg.storage.directory} --identity ${lib.escapeShellArg cfg.storage.identity}" else "--from ${lib.escapeShellArg source}"} \
        --runtime "$RUNTIME_DIRECTORY" \
        --no-link
    '';
  });
  watch = lib.getExe (pkgs.writeShellApplication {
    name = "watch-prompt-library";
    meta.mainProgram = "watch-prompt-library";
    text = ''
      exec ${lib.getExe pkgs.nodejs} ${./watch-file.mjs} ${lib.escapeShellArg ciphertext} ${lib.escapeShellArg render}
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
      ageMode = lib.mkOption {
        type = lib.types.enum [ "snapshot" "live" ];
        default = "snapshot";
        description = ''
          In snapshot mode, render from the agenix Home Manager secret.
          In live mode, decrypt the working ciphertext with the configured identity
          and render at user service startup and after ciphertext changes.
        '';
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
        description = "agenix package used by the CLI and required for live rendering. Snapshot activation still uses the agenix module.";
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
          assertion = !snapshotAge || cfg.storage.file != null;
          message = "programs.prompt-library.storage.file is required in age snapshot mode.";
        }
        {
          assertion = !liveAge || cfg.storage.agenixPackage != null;
          message = "programs.prompt-library.storage.agenixPackage is required in age live mode.";
        }
        {
          assertion = !liveAge || (cfg.storage.file == null && cfg.storage.decryptedPath == null);
          message = "programs.prompt-library.storage.file and storage.decryptedPath are only for age snapshot mode.";
        }
        {
          assertion = !liveAge || (cfg.storage.directory != null && lib.hasPrefix "/" cfg.storage.directory);
          message = "programs.prompt-library.storage.directory must be absolute in age live mode.";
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
          assertion = !snapshotAge || options ? age.secrets;
          message = "Import the agenix home-manager module and set age.secrets.prompt-library for age snapshot mode.";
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
          After = lib.optionals snapshotAge [ "agenix.service" ];
          Requires = lib.optionals snapshotAge [ "agenix.service" ];
        };
        Service = {
          Type = if liveAge then "simple" else "oneshot";
          RemainAfterExit = !liveAge;
          ExecStart = if liveAge then watch else render;
          RuntimeDirectory = "prompt-library";
          RuntimeDirectoryMode = "0700";
          RuntimeDirectoryPreserve = "yes";
          UMask = "0077";
          # A changed snapshot store path makes Home Manager restart the unit.
          # Live mode watches the working ciphertext; plaintext needs a manual restart.
          Environment = lib.optionals (snapshotAge && cfg.storage.file != null) [
            "PROMPT_LIBRARY_SOURCE=${toString cfg.storage.file}"
          ];
        } // lib.optionalAttrs liveAge {
          Restart = "on-failure";
        };
        Install.WantedBy = [ "default.target" ];
      };
    }
  ]);
}
