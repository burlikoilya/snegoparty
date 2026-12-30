#!/bin/bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
cd -- "$(dirname -- "$0")"
if (( EUID != 0 )); then
  echo 'Запустите от root или через sudo bash install.sh' >&2
  exit 1
fi
if [[ ! -d /run/systemd/system ]] || ! command -v systemctl >/dev/null; then
  echo 'Для установки службы нужен работающий systemd. Ручной запуск описан в README.md.' >&2
  exit 1
fi
if ! /usr/bin/python3 -I -c 'import sqlite3, http.server' 2>/dev/null; then
  apt-get update
  apt-get install -y --no-install-recommends python3
fi
app=/opt/snegoparty
unit=/etc/systemd/system/snegoparty.service
config=/etc/snegoparty.conf
if [[ -L $config || -L $app || -L $unit ]]; then
  echo 'Обнаружена символическая ссылка на месте конфигурации, программы или службы. Проверьте пути.' >&2
  exit 1
fi
if [[ -f /etc/nginx/conf.d/snegoparty-https.conf ]] && ! grep -qs '^SNEG_PUBLIC_IP=.' "$config"; then
  echo 'Уже настроен HTTPS. Запустите install-public.sh с IP сервера.' >&2
  exit 1
fi
if [[ ! -f $config ]]; then
  port=${1:-8080}
  if [[ ! $port =~ ^[1-9][0-9]{3,4}$ ]] || (( port < 1024 || port > 65535 )); then
    echo 'Укажите порт в диапазоне 1024–65535.' >&2
    exit 1
  fi
  /usr/bin/python3 -I - "$port" <<'PY'
import socket, sys
with socket.socket() as sock:
    sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
    try:
        sock.bind(("0.0.0.0",int(sys.argv[1])))
    except OSError as err:
        sys.exit(f"Порт {sys.argv[1]} недоступен. Выберите другой, например sudo bash install.sh 8090. {err}")
PY
  code=$(/usr/bin/python3 -I -c 'import secrets; print(secrets.randbelow(90000000)+10000000)')
  (umask 077; printf 'SNEG_CODE=%s\nPORT=%s\nSNEG_BIND=0.0.0.0\n' "$code" "$port" > "$config")
else
  echo 'Сохраняю текущий код, порт и настройки из /etc/snegoparty.conf.'
fi
chmod 600 "$config"
chown root:root "$config"
port=$(sed -n 's/^PORT=//p' "$config")
bind=$(sed -n 's/^SNEG_BIND=//p' "$config")
code=$(sed -n 's/^SNEG_CODE=//p' "$config")
public_ip=$(sed -n 's/^SNEG_PUBLIC_IP=//p' "$config")
if [[ -z "$port" || -z "$bind" || ${#code} -lt 8 ]]; then
  echo 'Проверьте PORT, SNEG_BIND и SNEG_CODE в /etc/snegoparty.conf.' >&2
  exit 1
fi
install -d -m 755 "$app" "$app/public"
install -m 644 server.py rounds.py decks.py "$app/"
install -m 644 public/* "$app/public/"
install -m 644 snegoparty.service "$unit"
systemctl daemon-reload
systemctl enable snegoparty.service
systemctl restart snegoparty.service
if ! /usr/bin/python3 -I - "$port" "$bind" "$public_ip" <<'PY'
from urllib.request import build_opener, ProxyHandler
import json, sys, time
server = "127.0.0.1" if sys.argv[2]=="0.0.0.0" else sys.argv[2]
public = bool(sys.argv[3])
url = f"http://{server}:{sys.argv[1]}/api/" + ("health" if public else "state")
opener = build_opener(ProxyHandler({}))
for _ in range(25):
    try:
        with opener.open(url,timeout=1) as response:
            data = json.load(response)
            if (data.get("protected") is True if public else "players" in data["state"]):
                sys.exit(0)
    except (OSError, KeyError, ValueError):
        pass
    time.sleep(.25)
sys.exit(1)
PY
then
  echo 'Сайт не ответил. Журнал службы можно открыть командой journalctl -u snegoparty -n 40 --no-pager' >&2
  exit 1
fi
systemctl is-active --quiet snegoparty
if [[ -n $public_ip ]]; then
  echo "Приложение запущено на 127.0.0.1:$port в режиме HTTPS за nginx."
  exit 0
fi
printf '\nСнегопати запущен. Код ведущего: %s\n' "$code"
ips=$(hostname -I 2>/dev/null || true)
if [[ "$bind" != '0.0.0.0' ]]; then ips="$bind"; else ips="127.0.0.1 $ips"; fi
for ip in $ips; do
  if [[ $ip =~ ^(10\.|127\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|169\.254\.) ]]; then
    printf '\nВедущий  http://%s:%s/\nТабло    http://%s:%s/#screen\n' "$ip" "$port" "$ip" "$port"
  fi
done
printf '\nДля телефона и ТВ используйте адрес сервера в вашей локальной сети.\n'
