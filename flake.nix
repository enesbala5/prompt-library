{
  description = "Pluggable prompt library for coding agents";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    home-manager.url = "github:nix-community/home-manager";
    home-manager.inputs.nixpkgs.follows = "nixpkgs";
  };

  outputs = { self, nixpkgs, home-manager }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" ];
      each = fn: nixpkgs.lib.genAttrs systems (system: fn system nixpkgs.legacyPackages.${system});
    in
    {
      packages = each (_system: pkgs: {
        default = pkgs.callPackage ./nix/package.nix { };
      });

      homeManagerModules.default = import ./nix/module.nix self;

      checks = each (system: pkgs:
        let
          homeConfig = storage: (home-manager.lib.homeManagerConfiguration {
            inherit pkgs;
            modules = [
              self.homeManagerModules.default
              {
                home.username = "tester";
                home.homeDirectory = "/home/tester";
                home.stateVersion = "25.11";
                programs."prompt-library" = {
                  enable = true;
                  userRuntimeDir = "/run/user/1000";
                  inherit storage;
                  adapters.pi.enable = true;
                  adapters.opencode.enable = true;
                };
              }
            ];
          }).activationPackage;
        in
        {
          package = self.packages.${system}.default;
          home-config = homeConfig { };
          home-config-live-age = homeConfig {
            type = "age";
            ageMode = "live";
            directory = "/home/tester/prompt-library";
            agenixPackage = pkgs.ragenix;
          };
        });
    };
}
