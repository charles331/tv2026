/**
 * Pure LAN IPv4 address selection for the phone remote server.
 * Ranks real home-network interfaces ahead of virtual adapters (WSL, Docker,
 * Hyper-V, VPNs) and always provides localhost as an alternative URL for local
 * testing (e.g. WSL2 + Windows browser).
 */
import { networkInterfaces, type NetworkInterfaceInfo } from 'os'

const VIRTUAL_NAME_RE =
  /(docker|br-|veth|virbr|vbox|vmnet|tailscale|wireguard|^wg\d|^tun|^tap|vethernet|hyper-v|wsl|loopback|utun)/i

export interface NetworkUrls {
  primaryUrl: string
  altUrls: string[]
}

function isPrivateLanIpv4(ip: string): boolean {
  if (ip.startsWith('192.168.')) return true
  if (ip.startsWith('10.')) return true
  if (ip.startsWith('172.')) {
    const second = Number(ip.split('.')[1])
    return second >= 16 && second <= 31
  }
  return false
}

function isLinkLocalIpv4(ip: string): boolean {
  return ip.startsWith('169.254.')
}

function interfaceRank(name: string, ip: string): number {
  let score = 0
  if (isPrivateLanIpv4(ip)) score += 100
  if (ip.startsWith('192.168.')) score += 20 // most common home Wi-Fi subnet
  if (isLinkLocalIpv4(ip)) score -= 200
  if (VIRTUAL_NAME_RE.test(name)) score -= 60
  if (/^(wi-?fi|wlan|wlp|en\d|eth|enp|ethernet)/i.test(name)) score += 15
  return score
}

/** Pick primary LAN URL + sorted alternatives for the given port. */
export function pickLanUrls(
  port: number,
  ifaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces()
): NetworkUrls {
  const candidates: { ip: string; rank: number }[] = []
  const seen = new Set<string>()

  for (const [name, list] of Object.entries(ifaces)) {
    if (!list) continue
    for (const info of list) {
      if (info.family !== 'IPv4' || info.internal) continue
      if (seen.has(info.address)) continue
      seen.add(info.address)
      candidates.push({ ip: info.address, rank: interfaceRank(name, info.address) })
    }
  }

  candidates.sort((a, b) => b.rank - a.rank || a.ip.localeCompare(b.ip))
  const localhostUrl = `http://localhost:${port}`

  if (candidates.length === 0) {
    return { primaryUrl: `http://127.0.0.1:${port}`, altUrls: [localhostUrl] }
  }

  const primaryUrl = `http://${candidates[0]!.ip}:${port}`
  const altUrls = [...candidates.slice(1).map((c) => `http://${c.ip}:${port}`), localhostUrl]
  return { primaryUrl, altUrls }
}
