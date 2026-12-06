#!/usr/bin/env python3
"""Install launch agents using an existing local runtime and model. Does not modify the vault."""
import argparse
import os
from pathlib import Path
import plistlib
import secrets
import shutil
import sys


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--python", required=True, help="Absolute Python executable with mlx-lm installed")
    p.add_argument("--model", required=True, help="Absolute path to the downloaded MLX model")
    p.add_argument("--url", required=True)
    args = p.parse_args()
    python, model = Path(args.python), Path(args.model)
    if not python.is_file() or not model.is_dir():
        p.error("runtime and model must already exist")
    os.umask(0o077)
    home = Path.home()
    state = home / ".local/state/talisman-manager"
    state.mkdir(parents=True, exist_ok=True, mode=0o700)
    # MLX's /models readiness endpoint scans this directory even for local model paths.
    (home / ".local/share/talisman/hf-cache/hub").mkdir(parents=True, exist_ok=True, mode=0o700)
    tokens = home / ".config/talisman"
    tokens.mkdir(parents=True, exist_ok=True, mode=0o700)
    token = tokens / "manager-token"
    if not token.exists():
        token.write_text(secrets.token_hex(32) + "\n")
    token.chmod(0o600)
    agents = home / "Library/LaunchAgents"
    agents.mkdir(parents=True, exist_ok=True)
    code = home / ".local/share/talisman/manager"
    code.mkdir(parents=True, exist_ok=True, mode=0o700)
    for name in ("talisman-manager.py", "context.py"):
        shutil.copy2(Path(__file__).resolve().parent / name, code / name)
    worker = code / "talisman-manager.py"
    commands = {
        "dev.talisman.model": [str(python), "-m", "mlx_lm.server", "--model", str(model), "--host", "127.0.0.1", "--port", "8766", "--max-tokens", "2200", "--prompt-cache-size", "2", "--prompt-cache-bytes", "512MB", "--log-level", "WARNING"],
        "dev.talisman.manager": [str(python), "-u", str(worker), "--url", args.url, "--token-file", str(token), "--model", str(model), "--state-dir", str(state)],
    }
    for label, command in commands.items():
        path = agents / (label + ".plist")
        config = {"Label": label, "ProgramArguments": command, "RunAtLoad": True, "KeepAlive": True,
                  "ThrottleInterval": 15, "ProcessType": "Background", "WorkingDirectory": str(worker.parent),
                  "EnvironmentVariables": {"PYTHONUNBUFFERED": "1", "HF_HUB_OFFLINE": "1", "HF_HOME": str(home / ".local/share/talisman/hf-cache")},
                  "StandardOutPath": str(state / (label + ".log")), "StandardErrorPath": str(state / (label + ".error.log"))}
        if path.exists() and plistlib.loads(path.read_bytes()).get("Label") != label:
            p.error("refusing to overwrite an unrelated launch agent")
        path.write_bytes(plistlib.dumps(config))
        print(path)
    print("Manager token is stored privately at", token)
    print("Upload it with wrangler secret put MANAGER_TOKEN, then bootstrap the two launch agents. No vault files were changed.")


if __name__ == "__main__":
    if sys.platform != "darwin":
        raise SystemExit("This installer is for macOS; run talisman-manager.py directly on Linux.")
    main()
