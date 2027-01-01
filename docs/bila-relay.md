# The Bila payment relay

Bila only accepts API calls from addresses on the account's **IP allowlist**, and the list can't be switched off. Vercel has no fixed address, so SchoolDesk can't call Bila directly. Instead it calls a small relay, `scripts/bila-relay.mjs`, on a server that does have a fixed address, and that address goes on Bila's allowlist.

```
School's phone ← Bila ← relay (fixed IP, on Bila's allowlist) ← SchoolDesk on Vercel
Bila's payment notices → https://<site>/momo/bila (straight to Vercel, no relay needed)
```

The relay stores nothing. It passes on only Bila's own API paths, sends nothing but the API key, the school a payment is for and the body, and turns away every call that doesn't carry the relay key.

There are two versions that do the same job: `scripts/bila-relay.mjs` for a small Linux server (below), and `scripts/bila-relay.php` for shared hosting such as Hostinger, where it is the site's `index.php` and the relay key is in `schooldesk-relay/key.php` in the home folder. **The live site uses the PHP one.**

A payment for a school names it in the `Bila-Merchant` header. Both versions pass it on. A relay from before Bila Platforms leaves it out, and Bila would then put the school's fees in the platform's own wallet, so **update the relay before schools' fees are opened**.

## 1. Get a server with a fixed address

Any small Linux server works. It needs about 256 MB of memory.

- **Free:** Oracle Cloud's "Always Free" plan. Make an Ubuntu VM and give it a **reserved public IP**. Oracle asks for a card at sign-up but doesn't charge for Always Free.
- **About $4–6 a month:** Hetzner, DigitalOcean or Vultr. The smallest Ubuntu server, which comes with a fixed IPv4 address.

Open ports **80** and **443** in the server's firewall. On Oracle, that's the VM's security list as well as `ufw`.

## 2. Install the relay

On the server, logged in over SSH:

```sh
# Node 22
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
sudo mkdir -p /opt/bila-relay && sudo cp bila-relay.mjs /opt/bila-relay/   # copy the file up first, e.g. with scp
openssl rand -hex 32                                                       # the relay key: keep it for step 4
```

Run it as a service. Make `/etc/systemd/system/bila-relay.service`:

```ini
[Unit]
Description=Bila payment relay
After=network-online.target

[Service]
Environment=RELAY_KEY=<the key from openssl>
Environment=PORT=8787
ExecStart=/usr/bin/node /opt/bila-relay/bila-relay.mjs
Restart=always
DynamicUser=yes

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl enable --now bila-relay && curl http://127.0.0.1:8787/health   # answers: ok
```

## 3. Put HTTPS in front of it

The API key travels to the relay, so the relay must use HTTPS. [Caddy](https://caddyserver.com) gets a certificate by itself. If you don't have a domain, `<ip>.sslip.io` (for example `203.0.113.7.sslip.io`) already points to your server.

```sh
sudo apt-get install -y caddy
echo '203.0.113.7.sslip.io {
  reverse_proxy 127.0.0.1:8787
}' | sudo tee /etc/caddy/Caddyfile && sudo systemctl reload caddy
curl https://203.0.113.7.sslip.io/health   # answers: ok
```

## 4. Connect SchoolDesk and Bila

1. **Vercel → school-managent-system → Settings → Environment Variables**, for Production, as Secret:
   - `BILA_RELAY_URL` = `https://203.0.113.7.sslip.io`, with no slash at the end
   - `BILA_RELAY_KEY` = the key from step 2

   Then redeploy.
2. **Bila dashboard:**
   - Add the server's IP address (`203.0.113.7`) to the **IP allowlist**, for the test keys and for the live keys.
   - Add the webhook `https://school-managent-system-nine.vercel.app/momo/bila` and copy its **signing secret**.
3. **SchoolDesk → Platform → Settings → Mobile money → Bila → Automatic payments:**
   - Paste the secret API key, the wallet ID and the webhook signing secret.
   - Leave **Real payments** unticked while you use the `sk_test_` key.
   - Save. SchoolDesk tests the connection and tells you if anything is wrong.

To move to real payments, paste the `sk_live_` key and the live wallet ID, tick **Real payments** and save.

## When something goes wrong

| SchoolDesk says | Fix |
|---|---|
| "didn't come from an address on your IP allowlist" | Add the relay's IP to Bila's allowlist, for the same kind of key (test or live). |
| "The payment relay turned the call away" | `BILA_RELAY_KEY` on Vercel and `RELAY_KEY` on the server differ. |
| "Couldn't reach the mobile money service" | The relay or Caddy is down: `sudo systemctl status bila-relay caddy`. |
| "Bila did not accept this API key" | Copy the whole key again. A test key goes with Real payments unticked. |

The relay's log (`journalctl -u bila-relay`) shows one line per call, with the method, path, answer and time taken. It never logs keys or amounts.
