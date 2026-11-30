import type { NetworkInterfaceInfo } from 'os'
import { describe, expect, it } from 'vitest'
import { pickLanUrls } from '@main/remoteServer/network'
import { cleanRating, sanitizeRemoteImage } from '@main/remoteServer/sanitize'

function ipv4(address: string, internal = false): NetworkInterfaceInfo {
  return {
    address,
    netmask: '255.255.255.0',
    family: 'IPv4',
    mac: '00:00:00:00:00:00',
    internal,
    cidr: `${address}/24`
  }
}

describe('remoteServer network & sanitize', () => {
  it('prefers physical 192.168.x.x Wi-Fi/Ethernet over Docker/WSL/VPN interfaces', () => {
    const res = pickLanUrls(8765, {
      lo: [ipv4('127.0.0.1', true)],
      docker0: [ipv4('172.17.0.1')],
      'vEthernet (WSL)': [ipv4('172.28.112.1')],
      tailscale0: [ipv4('100.90.10.2')],
      'Wi-Fi': [ipv4('192.168.1.42')]
    })
    expect(res.primaryUrl).toBe('http://192.168.1.42:8765')
    expect(res.altUrls).toContain('http://localhost:8765')
    expect(res.altUrls).not.toContain('http://127.0.0.1:8765')
  })

  it('falls back to 127.0.0.1 when no external IPv4 interface exists', () => {
    const res = pickLanUrls(9000, { lo: [ipv4('127.0.0.1', true)] })
    expect(res.primaryUrl).toBe('http://127.0.0.1:9000')
    expect(res.altUrls).toEqual(['http://localhost:9000'])
  })

  it('sanitizes remote image URLs and strips any credential-bearing URL', () => {
    expect(sanitizeRemoteImage('https://image.tmdb.org/t/p/w600/abc.jpg', ['myuser', 'secretpass'])).toBe(
      'https://image.tmdb.org/t/p/w600/abc.jpg'
    )
    expect(sanitizeRemoteImage('http://57.128.182.77:8080/FRANCE/TF1HD.png', ['myuser', 'secretpass'])).toBe(
      'http://57.128.182.77:8080/FRANCE/TF1HD.png'
    )
    expect(sanitizeRemoteImage('http://panel.test/myuser/secretpass/logo.png', ['myuser', 'secretpass'])).toBeNull()
    expect(sanitizeRemoteImage('http://u:p@panel.test/logo.png', [])).toBeNull()
    expect(sanitizeRemoteImage('javascript:alert(1)', [])).toBeNull()
    expect(sanitizeRemoteImage('file:///etc/passwd', [])).toBeNull()
    expect(sanitizeRemoteImage(null, [])).toBeNull()
  })

  it('hides zero and invalid ratings', () => {
    expect(cleanRating(0)).toBeNull()
    expect(cleanRating(-1)).toBeNull()
    expect(cleanRating(null)).toBeNull()
    expect(cleanRating(7.84)).toBe(7.8)
  })
})
