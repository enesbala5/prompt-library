{ lib, writeShellApplication, nodejs }:
let
  src = lib.cleanSource ../.;
in
writeShellApplication {
  name = "prompt-library";
  runtimeInputs = [ nodejs ];
  meta = {
    description = "Pluggable prompt library for coding agents";
    license = lib.licenses.mit;
    mainProgram = "prompt-library";
    platforms = lib.platforms.unix;
  };
  text = ''
    umask 077
    exec ${lib.escapeShellArg (lib.getExe nodejs)} ${lib.escapeShellArg "${src}/bin/prompt-library.mjs"} "$@"
  '';
}
