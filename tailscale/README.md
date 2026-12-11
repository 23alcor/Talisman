# Tailscale viewer

The viewer is available at `https://skull-fort.tail77d7cd.ts.net:8443/viewer` to devices allowed to reach Skull-Fort on the tailnet. Tailscale Serve forwards this port to a Node proxy bound to `127.0.0.1:18780` on Skull-Fort. The proxy forwards only the viewer, sign-in, and project-review routes to the existing Cloudflare Worker. Talisman login is still required. The Cloudflare endpoint remains available separately; Tailscale does not make that endpoint private.

The deployed proxy is `~/.local/share/talisman/viewer-proxy/viewer-proxy.mjs` on Skull-Fort, managed by `systemctl --user status talisman-viewer-proxy.service`. Tailscale configuration can be inspected with `tailscale serve status`. To remove this endpoint only, run `sudo tailscale serve --https=8443 off` and `systemctl --user disable --now talisman-viewer-proxy.service` on Skull-Fort. Do not use `tailscale serve reset`: Skull-Fort has another service on port 443.

When modifying the proxy, test it with `node --test test/tailscale-proxy.test.mjs`, copy it to the deployed path, and restart the user service. The private front end depends on Skull-Fort, Tailscale, and the existing Cloudflare Worker being reachable. The viewer's graph also depends on Talisman's local context manager when `MANAGER_REQUIRED` is enabled.
