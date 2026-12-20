# Phone access on the same Wi-Fi

Open Wallet on your phone while it runs on your Mac. The database, uploaded statements and
all calculations stay on the Mac; the phone only holds its login cookie. Nothing needs to be
installed on the phone. The phone and the Mac must be on the same Wi-Fi, and the Mac must be
awake with Wallet running.

Phone access is **off by default**: Wallet only listens on `127.0.0.1`, so nothing else on
the network can reach it.

In the desktop app, phone access is also **hidden behind a feature flag**. Over plain HTTP the
phone can't autofill your password and the connection isn't encrypted, so it isn't worth it for
most people. Without the flag, the File menu has no phone items and a phone access setting saved
by an earlier version is ignored (but kept). To show it, start Wallet with
`WALLET_PHONE_ACCESS_FEATURE=on`:

```bash
open --env WALLET_PHONE_ACCESS_FEATURE=on -a Wallet                # macOS (quit Wallet first)
WALLET_PHONE_ACCESS_FEATURE=on pnpm desktop                        # from the repo
```

On Windows, set it as a user environment variable, then start Wallet.

## What to know first

- **Home network only.** When you turn phone access on, Wallet remembers that network's router
  (by its hardware address) and accepts connections from the network only while your Mac is on
  it. On any other network, such as a café, office or hotel, it pauses by itself and starts again
  when you're back home. This guards against forgetting to turn it off; it isn't a lock, since
  someone who sets out to could fake a router's address.
- **Plain HTTP.** The connection between the phone and the Mac is not encrypted. Anyone who can
  see traffic on your network could capture your Wallet password. Your Wi-Fi password keeps
  outsiders off it, but only use this on a network you trust.
- **Wallet must be running.** The phone reaches the server on your Mac, so the Mac must be awake
  with Wallet running. With phone access on, closing Wallet's window leaves it running in the menu
  bar; quit from the menu bar icon.

## Turning it on

### Desktop app

While on your home Wi-Fi, choose **File > Allow Access from Phone (Home Wi-Fi)**. Wallet warns
you first (Cancel is the default), then shows the address to open on your phone, such as
`http://your-mac.local:47321`. Find it again any time under **File > Phone Address…** or from the
menu bar icon.

The first time, macOS asks whether Wallet may accept incoming network connections: choose
**Allow**.

While it's on, a wallet icon in the menu bar shows its state: **On (Home Network)** or **Paused
(Not on Home Network)**. The setting and the remembered network are kept across launches. If you
replace your router, turn phone access off and on again at home so Wallet learns the new one.

Behind the scenes, Wallet's server still listens only on `127.0.0.1`; the app relays connections
from your Mac's address on the home network to it (`desktop/network.cjs`), and checks which
network it's on every 30 seconds and after waking from sleep.

### Docker setup

Add these lines to `.env`, using your Mac's Local hostname (System Settings > General >
Sharing, at the bottom) and Wallet's port, then run `./start.sh` again:

```bash
WALLET_BIND=0.0.0.0
WALLET_TRUSTED_ORIGINS=http://Your-Mac.local
```

Leave out the port if Wallet uses port 80. Otherwise add it, such as `http://Your-Mac.local:3000`.

## On the phone

1. Open the address, for example `http://Your-Mac.local:47321`, in Safari and log in.
2. Tap Share, then **Add to Home Screen**. Wallet gets its own icon and opens full screen
   like an app. On Android, use Chrome's menu, then *Add to Home screen*.

If the `.local` name doesn't load, use the Mac's IP address instead. You can find it in System
Settings > Wi-Fi > Details. The IP can change when the router
restarts, so the `.local` name is the better one to save.

## Turning it off

Uncheck **File > Allow Access from Phone (Home Wi-Fi)** or choose **Turn Off Phone Access** from
the menu bar icon (desktop app). Wallet forgets the network and closes the relay. Or remove the two lines from `.env`
and run `./start.sh` again (Docker). For Docker, Wallet then goes back to listening on `127.0.0.1` only.
