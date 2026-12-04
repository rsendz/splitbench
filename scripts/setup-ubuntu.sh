#!/bin/sh
# Installs what the sandbox needs on Ubuntu and Debian. Run it with sudo.
set -eu

apt-get update
apt-get install -y bubblewrap socat ripgrep

# Ubuntu only lets programs with an AppArmor profile set up a sandbox. Newer
# releases have a profile for bubblewrap, but it blocks the second layer that
# splitbench's sandbox puts inside the first. This replaces it with one that
# does not, for every program that uses bubblewrap.
if [ -e /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]; then
  stock=/etc/apparmor.d/bwrap-userns-restrict
  if [ -e "$stock" ]; then
    mkdir -p /etc/apparmor.d/disable
    ln -sf "$stock" /etc/apparmor.d/disable/
    # Fails when it was not loaded, which is fine.
    apparmor_parser -R "$stock" || true
  fi
  cat > /etc/apparmor.d/splitbench-bwrap <<'PROFILE'
abi <abi/4.0>,

profile splitbench-bwrap /usr/bin/bwrap flags=(unconfined) {
  userns,
}
PROFILE
  apparmor_parser -r /etc/apparmor.d/splitbench-bwrap
fi

echo "Done. The sandbox is ready."
