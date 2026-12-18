# Phone access on the same Wi-Fi

Open Wallet on your phone while it runs on your Mac. The database, uploaded statements and
all calculations stay on the Mac; the phone only holds its login cookie. Nothing needs to be
installed on the phone. The phone and the Mac must be on the same Wi-Fi, and the Mac must be
awake with Wallet running.

Phone access is **off by default**: Wallet only listens on `127.0.0.1`, so nothing else on
the network can reach it.

## What to know first

- **Home Wi-Fi only.** When phone access is on, any device on the same network can open
  Wallet's login page. That's fine at home. Turn it off before you take the Mac to a café,
  office or hotel network.
- **Plain HTTP.** The connection between the phone and the Mac is not encrypted by Wallet.
  Your Wi-Fi password protects it from outsiders, but other devices on your own network could
  in principle see your Wallet password and pages as they pass.

## Turning it on

### Desktop app

Choose **File > Allow Access from Phone (Same Wi-Fi)**. Wallet asks you to confirm, then
restarts listening on the network as well, and shows the address to open on your phone, such
as `http://Your-Mac.local:47321`. Find it again any time under **File > Phone Address…**.

The first time, macOS asks whether Wallet may accept incoming network connections: choose
**Allow**.

The setting is remembered across launches. Behind the scenes it starts the server with
`HOSTNAME=0.0.0.0` (listen on the network) and `WALLET_PHONE_ACCESS=on` (accept logins from
this computer's `.local` name and IP addresses on Wallet's port), so you can do the same when
running the server by hand.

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

Uncheck **File > Allow Access from Phone** (desktop app), or remove the two lines from `.env`
and run `./start.sh` again (Docker). Wallet goes back to listening on `127.0.0.1` only.
