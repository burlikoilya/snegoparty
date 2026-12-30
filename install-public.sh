#!/bin/bash
# Public IPv4 installation on Debian 13. No user IP or codes are stored in Git.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 022
cd -- "$(dirname -- "$0")"
die() { printf '%s\n' "$*" >&2; exit 1; }

(( EUID == 0 )) || die 'Выполните от root или через sudo.'
[[ -d /run/systemd/system ]] || die 'Для установки требуется systemd.'
if (( $# < 1 || $# > 2 )) || [[ -n ${2:-} && $2 != --rotate ]]; then
  die 'Использование: bash install-public.sh ПУБЛИЧНЫЙ_IP [--rotate]'
fi
ip=$1
rotate=()
if [[ ${2:-} == --rotate ]]; then rotate=(--rotate); fi
if [[ ! -x /usr/bin/python3 ]]; then
  apt-get update
  apt-get install -y --no-install-recommends python3
fi
port=$(/usr/bin/python3 -I deploy/public_config.py "$ip" "${rotate[@]}")
http=/etc/nginx/conf.d/snegoparty-http.conf
https=/etc/nginx/conf.d/snegoparty-https.conf
webroot=/var/www/snegoparty-acme
acme=/etc/snegoparty-tls
venv=/opt/snegoparty-certbot
config=/etc/snegoparty.conf
for file in "$http" "$https"; do
  if [[ -L $file ]] || { [[ -e $file ]] && ! grep -Fxq '# Managed by Snegoparty' "$file"; }; then
    die "Файл $file уже используется. Установка остановлена."
  fi
done

# An IP certificate must be usable without SNI. Do not take over another TLS service.
check_port() {
  /usr/bin/python3 -I - "$1" <<'PY'
import socket, sys
with socket.socket() as sock:
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(("0.0.0.0", int(sys.argv[1])))
    except OSError as err:
        sys.exit(f"Порт {sys.argv[1]} занят или недоступен. Проверьте ss -ltnp. Другие службы не остановлены. {err}")
PY
}
if [[ ! -f $https ]]; then check_port 443; fi
if ! systemctl is-active --quiet nginx; then check_port 80; fi
echo 'Нужны входящие TCP 80 и 443. Скрипт не меняет правила файрвола.'
apt-get update
apt-get install -y --no-install-recommends nginx python3 python3-venv ca-certificates curl
if [[ ! -x $venv/bin/python ]]; then /usr/bin/python3 -I -m venv "$venv"; fi
"$venv/bin/python" -I -m pip --disable-pip-version-check install --upgrade 'certbot>=5.4,<6'
install -d -m 755 "$webroot" "$webroot/.well-known" "$webroot/.well-known/acme-challenge"
install -d -m 700 "$acme"
systemctl enable --now nginx
tmp=$(mktemp -d)
probe="$webroot/.well-known/acme-challenge/snegoparty-$$"
trap 'rm -f -- "$probe"; rm -rf -- "$tmp"' EXIT

activate_nginx() {
  local source=$1 target=$2
  sed -e "s/@IP@/$ip/g" -e "s/@PORT@/$port/g" "$source" > "$tmp/new"
  if [[ -f $target ]]; then cp "$target" "$tmp/old"; else rm -f "$tmp/old"; fi
  install -m 644 "$tmp/new" "$target"
  if ! nginx -t || ! systemctl reload nginx; then
    if [[ -f $tmp/old ]]; then install -m 644 "$tmp/old" "$target"; else rm -f "$target"; fi
    die 'Не удалось применить настройки nginx. Предыдущий файл конфигурации восстановлен.'
  fi
}
activate_nginx deploy/http.conf.in "$http"
printf 'snegoparty-check' > "$probe"
# Check nginx locally before asking the CA to validate this address from the Internet.
verified=0
for _ in {1..10}; do
  if [[ $(curl -fsS --noproxy '*' --max-time 3 -H "Host: $ip" \
    "http://127.0.0.1/.well-known/acme-challenge/${probe##*/}" 2>/dev/null || true) == snegoparty-check ]]; then
    verified=1
    break
  fi
  sleep 1
done
(( verified )) || die 'nginx не отдаёт проверочный файл. Проверьте серверы на порту 80.'
rm -f -- "$probe"

echo "Выпуск сертификата на IP. Certbot может запросить почту и согласие с условиями Let’s Encrypt."
"$venv/bin/certbot" certonly --config-dir "$acme" --work-dir /var/lib/snegoparty-certbot \
  --logs-dir /var/log/snegoparty-certbot --cert-name snegoparty \
  --preferred-profile shortlived --webroot --webroot-path "$webroot" \
  --ip-address "$ip" --keep-until-expiring ||
  die 'Сертификат не выпущен. Проверьте IP и доступ к TCP 80 извне, затем повторите команду.'
[[ -s $acme/live/snegoparty/fullchain.pem && -s $acme/live/snegoparty/privkey.pem ]] ||
  die 'Не найдены файлы сертификата. Проверьте вывод Certbot.'

# Migrate only after issuance. Never expose the previous LAN-only application.
port=$(/usr/bin/python3 -I deploy/public_config.py "$ip" --write "${rotate[@]}")
bash install.sh
activate_nginx deploy/https.conf.in "$https"
install -m 644 deploy/snegoparty-renew.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now snegoparty-renew.timer
systemctl is-active --quiet snegoparty-renew.timer
# Validate the actual certificate, login screen and blocked anonymous API via nginx.
verify_https() {
  curl --noproxy '*' -sS --max-time 5 --connect-to "$ip:443:127.0.0.1:443" "$@"
}
for _ in {1..8}; do
  if verify_https -f "https://$ip/" -o "$tmp/gate" && grep -q 'id="enter"' "$tmp/gate" &&
      [[ $(verify_https -o /dev/null -w '%{http_code}' "https://$ip/api/state") == 401 ]]; then
    printf '\nСнегопати готово. Локальная проверка HTTPS и защиты данных пройдена.\n'
    printf 'Сайт:  https://%s/\nТабло: https://%s/#screen\n' "$ip" "$ip"
    sed -n 's/^SNEG_CODE=/Код ведущего: /p;s/^SNEG_GUEST_CODE=/Код гостя и табло: /p' "$config"
    printf 'Сохраните коды. Передавайте гостям только гостевой код.\n'
    exit 0
  fi
  sleep 1
done
die 'Не удалось проверить HTTPS. Проверьте nginx -t и journalctl -u snegoparty -n 30.'
