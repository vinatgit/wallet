# Phone access over Tailscale

Open Wallet on your phone while it keeps running on your Mac. The database, uploaded
statements and all calculations stay on the Mac; the phone only holds its login cookie.
The Mac must be awake with Wallet running.

[Tailscale](https://tailscale.com) puts your Mac and phone on a private, encrypted network
(your "tailnet"). `tailscale serve` then gives Wallet an HTTPS address that only your own
devices can open, such as `https://my-mac.tail1234.ts.net`. Nothing is exposed to the
internet, no router or DNS changes are needed, and it works away from home too.

## One-time setup

1. **Install Tailscale on the Mac and the phone** from https://tailscale.com/download and sign
   in to the same account on both. The free Personal plan is enough.
2. **Turn on HTTPS for your tailnet.** In the Tailscale admin console, open
   [DNS](https://login.tailscale.com/admin/dns), check that MagicDNS is on, and click
   *Enable HTTPS* under HTTPS Certificates. (If you skip this, the next step tells you to.)
3. **Share Wallet with your tailnet.** With Wallet running, from this folder:

   ```bash
   ./scripts/phone-access.sh on
   ```

   This runs `tailscale serve --bg --https=443 http://127.0.0.1:47321` and prints the
   address. The setting survives restarts of the Mac and of Tailscale. Wallet itself still
   listens on `127.0.0.1` only; Tailscale receives the HTTPS connection and hands it to it.
   The desktop app uses port 47321. For the Docker setup, use the port from `.env`, for
   example `WALLET_LOCAL_PORT=80 ./scripts/phone-access.sh on`.

   The first HTTPS request can take a few seconds while Tailscale fetches the certificate.
4. **Restart Wallet once.** At startup Wallet asks Tailscale for this Mac's address and
   accepts logins from it. If the Tailscale CLI can't be reached, list the address yourself:
   set `WALLET_TRUSTED_ORIGINS=https://my-mac.tail1234.ts.net` in Wallet's environment
   (comma-separate several). Set `WALLET_TAILSCALE=off` to skip the automatic lookup.
5. **On the phone:** open the address in Safari and log in. Then tap Share, then
   **Add to Home Screen**. Wallet gets its own icon and opens full screen like an app.
   On Android, use Chrome's menu, then *Add to Home screen* / *Install app*.

## Everyday use

Open Wallet from the phone's home screen. If it doesn't load, check that the Mac is awake,
Wallet is running, and Tailscale is connected on both devices.

```bash
./scripts/phone-access.sh status   # what Tailscale is serving
./scripts/phone-access.sh off      # stop sharing Wallet with your tailnet
```

If you rename the Mac in Tailscale, its address changes: restart Wallet so it accepts the
new address, and add the new address to the phone's home screen.

## Who can reach it

Only devices signed in to your tailnet. If you share your tailnet with other people, they
could reach the address too and would still need your Wallet login. Use Tailscale
[access controls](https://tailscale.com/kb/1018/acls) to limit that if needed. Never use
`tailscale funnel` for Wallet: that would publish it on the public internet.
