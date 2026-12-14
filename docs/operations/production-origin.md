# Production origin lockdown

Cloudflare reaches production only through the `outlayr` Cloudflare Tunnel. Every public hostname (apex, `www`, `app`, `api`, `edge`, `atlas`) is a proxied CNAME to the tunnel, whose ingress sends it to `http://coolify-proxy:80` over the `coolify` Docker network. Nothing legitimate uses the box's public ports 80 and 443, so the box drops them. While they were open, anyone could call the origin directly with a forged `cf-connecting-ip` and get around the auth rate limiter (`packages/backend/confect/lib/callerAddress.ts`).

Keep Coolify FQDNs on `http://`. Cloudflare serves the edge certificate and Traefik issues none; with port 80 closed, a Let's Encrypt HTTP-01 challenge would fail.

## The firewall

`outlayr-edge-fw.service` runs `/usr/local/sbin/outlayr-edge-fw-on` after Docker starts. It fills the `OUTLAYR-EDGE` chain for IPv4 and IPv6 and jumps to it from `INPUT` (the host and `docker-proxy`) and from `DOCKER-USER` (traffic Docker forwards to containers). ufw is off; Docker-published ports would bypass it anyway.

`/usr/local/sbin/outlayr-edge-fw-on`:

```sh
#!/bin/sh
# Drop public 80/443/8080 (v4+v6): Cloudflare reaches Traefik through the tunnel container, never host ports.
set -eu
PUB=$(ip route show default | awk '{print $5; exit}')
[ -n "$PUB" ] || { echo "no default route interface" >&2; exit 1; }
for t in iptables ip6tables; do
  $t -N OUTLAYR-EDGE 2>/dev/null || $t -F OUTLAYR-EDGE
  $t -A OUTLAYR-EDGE -i "$PUB" -p tcp -m multiport --dports 80,443,8080 -m conntrack --ctstate NEW -j DROP
  $t -A OUTLAYR-EDGE -i "$PUB" -p udp --dport 443 -m conntrack --ctstate NEW -j DROP
  $t -C INPUT -j OUTLAYR-EDGE 2>/dev/null || $t -I INPUT 1 -j OUTLAYR-EDGE
  if $t -L DOCKER-USER -n >/dev/null 2>&1; then
    $t -C DOCKER-USER -j OUTLAYR-EDGE 2>/dev/null || $t -I DOCKER-USER 1 -j OUTLAYR-EDGE
  fi
done
```

`/usr/local/sbin/outlayr-edge-fw-off`:

```sh
#!/bin/sh
for t in iptables ip6tables; do
  while $t -D INPUT -j OUTLAYR-EDGE 2>/dev/null; do :; done
  while $t -D DOCKER-USER -j OUTLAYR-EDGE 2>/dev/null; do :; done
  $t -F OUTLAYR-EDGE 2>/dev/null; $t -X OUTLAYR-EDGE 2>/dev/null
done
true
```

`/etc/systemd/system/outlayr-edge-fw.service`:

```ini
[Unit]
Description=Drop public 80/443/8080; prod traffic arrives via the Cloudflare tunnel
After=docker.service network-online.target
Wants=network-online.target
PartOf=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/outlayr-edge-fw-on
ExecStop=/usr/local/sbin/outlayr-edge-fw-off

[Install]
WantedBy=multi-user.target docker.service
```

## Checking it

Run from a tailnet machine. `ORIGIN_V4` and `ORIGIN_V6` are the box's public addresses, kept in the production VPS item in 1Password. Every direct request must print `000`. Every hostname must answer as it normally does; `atlas` answers 302 to the Access login.

```sh
for ip in "$ORIGIN_V4" "[$ORIGIN_V6]"; do
  for url in "http://$ip/" "http://$ip:8080/" "https://$ip/"; do
    printf '%s ' "$url"; curl -sk -o /dev/null -m 6 -w '%{http_code}\n' -H 'Host: edge.tryoutlayr.com' "$url"
  done
done
for url in https://tryoutlayr.com/ https://app.tryoutlayr.com/login https://api.tryoutlayr.com/version \
  https://edge.tryoutlayr.com/api/auth/get-session https://atlas.tryoutlayr.com/; do
  printf '%s ' "$url"; curl -s -o /dev/null -m 12 -w '%{http_code}\n' "$url"
done
```

After a reboot, also confirm the rules and containers came back, then that Coolify's Validate on the server is green and the tunnel shows healthy in Cloudflare Zero Trust:

```sh
ssh root@outlayr 'systemctl is-active outlayr-edge-fw
for t in iptables ip6tables; do $t -S OUTLAYR-EDGE; $t -S INPUT | grep OUTLAYR; $t -S DOCKER-USER | grep OUTLAYR; done
docker ps --format "{{.Names}} {{.Status}}"'
```

## Changing it

To turn it off: `outlayr-edge-fw-off && systemctl disable --now outlayr-edge-fw`. To turn it back on: `systemctl enable --now outlayr-edge-fw`.

To close or open a port, edit `--dports` in `outlayr-edge-fw-on`. Arm a rollback before applying, so a mistake undoes itself in 15 minutes:

```sh
systemd-run --unit=outlayr-fw-rollback --on-active=15min /usr/local/sbin/outlayr-edge-fw-off
systemctl restart outlayr-edge-fw
# check from a new session, then keep the change:
systemctl stop outlayr-fw-rollback.timer
```

## SSH

Coolify reaches the box over Tailscale: the server's IP in Coolify is the box's tailnet address. sshd takes keys only. `sshd_config.d/00-hardening.conf` is the only drop-in, and `/etc/cloud/cloud.cfg.d/99-outlayr-ssh-pwauth.cfg` (`ssh_pwauth: false`) stops cloud-init from writing `PasswordAuthentication yes` back.

To make SSH Tailscale-only, first disable key expiry for the `outlayr` machine in the Tailscale admin: an expired node key with port 22 closed locks everyone out. Then add `22` to `--dports` as above. Before stopping the rollback timer, check from a new session that `ssh root@outlayr` works, that public port 22 times out, and that Coolify's Validate is green.

## Break-glass

If neither Tailscale nor SSH gets in, open the VPS's KVM console in the OVH US control panel. Log in as `ubuntu` with the password from the production VPS item in 1Password, then `sudo -i`; root has no password. OVH rescue mode works too: boot into it and mount the disk. Then run `outlayr-edge-fw-off`, or disable the unit and fix the script.

## Convex dashboard

A Cloudflare Access application covers `atlas`: a one-time PIN to the account owner's email, under the same policy as Coolify. The Convex CLI and the dashboard's data calls go to `api`, which Access does not cover.
