import os from "node:os";

export interface LanCandidate {
  interfaceName: string;
  address: string;
  score: number;
}

const IGNORED_IFACE_PATTERNS = [
  /^lo/i,
  /^utun/i,
  /^tun/i,
  /^tap/i,
  /^wg/i,
  /^tailscale/i,
  /^docker/i,
  /^br-/i,
  /^veth/i,
  /^awdl/i,
  /^llw/i,
  /^bridge/i,
  /^vmnet/i,
  /^vboxnet/i,
  /^anpi/i,
  /^ap\d/i,
];

function isPrivateRfc1918(ip: string): boolean {
  if (ip.startsWith("192.168.")) return true;
  if (ip.startsWith("10.")) return true;
  if (ip.startsWith("172.")) {
    const second = Number.parseInt(ip.split(".")[1] ?? "", 10);
    return second >= 16 && second <= 31;
  }
  return false;
}

function isLinkLocalOrCgnat(ip: string): boolean {
  if (ip.startsWith("169.254.")) return true;
  if (ip.startsWith("100.")) {
    const second = Number.parseInt(ip.split(".")[1] ?? "", 10);
    return second >= 64 && second <= 127; // Tailscale / CGNAT
  }
  return false;
}

export function detectLanIps(overrideHost?: string): {
  primaryIp: string;
  candidates: LanCandidate[];
} {
  if (overrideHost && overrideHost.trim()) {
    return {
      primaryIp: overrideHost.trim(),
      candidates: [{ interfaceName: "override", address: overrideHost.trim(), score: 1000 }],
    };
  }

  const ifaces = os.networkInterfaces();
  const candidates: LanCandidate[] = [];

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    if (IGNORED_IFACE_PATTERNS.some((re) => re.test(name))) continue;

    for (const entry of entries) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      if (isLinkLocalOrCgnat(entry.address)) continue;

      let score = 10;
      if (isPrivateRfc1918(entry.address)) score += 50;
      if (entry.address.startsWith("192.168.")) score += 20;
      if (/^(en0|wlan0|wlp|wi-?fi)/i.test(name)) score += 30;
      else if (/^(en1|eth0|enp)/i.test(name)) score += 15;

      candidates.push({ interfaceName: name, address: entry.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const primaryIp = candidates[0]?.address ?? "127.0.0.1";
  return { primaryIp, candidates };
}

export function isLoopbackAddress(remoteAddress?: string | null): boolean {
  if (!remoteAddress) return false;
  return (
    remoteAddress === "127.0.0.1" ||
    remoteAddress === "::1" ||
    remoteAddress === "::ffff:127.0.0.1"
  );
}
