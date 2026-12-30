"""Validate the public address and switch the existing installation to loopback."""
import ipaddress
import os
from pathlib import Path
import re
import secrets
import sys
import tempfile


def configure(path, address, *, write=False, rotate=False):
    try:
        ip = ipaddress.IPv4Address(address)
        if not ip.is_global or ip.is_multicast or ip.is_reserved:
            raise ValueError
    except ValueError:
        raise ValueError("Укажите публичный IPv4 без https:// и без номера порта.") from None
    if path.is_symlink():
        raise ValueError("Файл настроек не должен быть символической ссылкой.")
    old = {}
    keep = []
    fields = {"PORT", "SNEG_BIND", "SNEG_PUBLIC_IP", "SNEG_CODE", "SNEG_GUEST_CODE"}
    if path.exists():
        for line in path.read_text().splitlines():
            key, _, value = line.partition("=")
            if key.strip() in fields:
                old[key.strip()] = value.strip()
            else:
                keep.append(line)
    port = old.get("PORT", "8080")
    if not re.fullmatch(r"[1-9][0-9]{3,4}", port) or not 1024 <= int(port) <= 65535:
        raise ValueError("Проверьте PORT в /etc/snegoparty.conf.")
    if old.get("SNEG_PUBLIC_IP") not in (None, "", address):
        raise ValueError("В настройках уже задан другой публичный IP. Проверьте /etc/snegoparty.conf.")
    if not old.get("SNEG_PUBLIC_IP") or rotate:
        alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        host = "".join(secrets.choice(alphabet) for _ in range(18))
        guest = str(secrets.randbelow(9000000000) + 1000000000)
    else:
        host = old.get("SNEG_CODE", "")
        guest = old.get("SNEG_GUEST_CODE", "")
    if (not re.fullmatch(r"[a-zA-Z0-9_-]{16,128}", host)
            or not re.fullmatch(r"[0-9]{10,32}", guest) or host == guest):
        raise ValueError("Проверьте коды или повторите установку с флагом --rotate.")
    if write:
        keep.extend([f"PORT={port}", "SNEG_BIND=127.0.0.1", f"SNEG_PUBLIC_IP={ip}",
                     f"SNEG_CODE={host}", f"SNEG_GUEST_CODE={guest}"])
        with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False) as out:
            out.write("\n".join(keep) + "\n")
        os.replace(out.name, path)
    return port


if __name__ == "__main__":
    try:
        print(configure(Path("/etc/snegoparty.conf"), sys.argv[1],
                        write="--write" in sys.argv, rotate="--rotate" in sys.argv))
    except ValueError as err:
        sys.exit(str(err))
