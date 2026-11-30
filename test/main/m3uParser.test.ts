import { describe, expect, it } from 'vitest'
import { parseM3u } from '../../src/main/m3u/parser'
import { maskUrlForDisplay } from '../../src/main/m3u/maskUrl'
import { scrubSecrets } from '../../src/main/log/scrub'

const SAMPLE_M3U = `\uFEFF#EXTM3U url-tvg="https://epg.example.com/guide.xml.gz,https://backup.example.com/epg.xml"
#EXTINF:-1 tvg-id="tf1.fr" tvg-name="TF1 HD" tvg-logo="https://img.example.com/tf1.png" tvg-chno="1" group-title="France, Généraliste",TF1 HD
#EXTVLCOPT:http-user-agent=VLC
http://stream.example.com/live/tf1/index.m3u8

#EXTINF:-1 tvg-id="france2.fr" group-title="France",France 2
https://stream.example.com/live/f2.ts

#EXTINF:-1,Arte
#EXTGRP:Culture
http://stream.example.com/arte

#EXTINF:-1 tvg-logo="https://img.example.com/dune.jpg" group-title="Films SF",Dune (2021)
http://vod.example.com/movie/dune-2021.mkv?token=secret123

#EXTINF:-1 group-title="Films",Inception [2010]
http://vod.example.com/files/inception.mp4

#EXTINF:-1 tvg-logo="https://img.example.com/bb.jpg" group-title="Séries US",Breaking Bad S01E02 - Cat's in the Bag
http://vod.example.com/series/bb-s01e02.mkv

#EXTINF:-1 tvg-logo="https://img.example.com/bb.jpg" group-title="Séries US",Breaking Bad S01E01 - Pilot
http://vod.example.com/series/bb-s01e01.mkv

#EXTINF:-1 group-title="Séries US",Breaking Bad 2x01
http://vod.example.com/series/bb-s02e01.mp4

#EXTINF:-1 group-title="Unsafe",Local File Attack
file:///etc/passwd

#EXTINF:-1 group-title="Unsafe",Flag Injection
--script=/tmp/evil.lua
`

describe('parseM3u', () => {
  it('extracts EPG URL and classifies live, movies and grouped series cleanly', () => {
    const parsed = parseM3u(SAMPLE_M3U)

    expect(parsed.epgUrl).toBe('https://epg.example.com/guide.xml.gz')

    // Live channels (3 valid, 2 unsafe rejected)
    expect(parsed.liveChannels).toHaveLength(3)
    const tf1 = parsed.liveChannels.find((c) => c.name === 'TF1 HD')
    expect(tf1).toBeDefined()
    expect(tf1?.epgChannelId).toBe('tf1.fr')
    expect(tf1?.number).toBe(1)
    expect(tf1?.icon).toBe('https://img.example.com/tf1.png')
    // Comma inside quoted group-title must stay intact
    expect(parsed.liveCategories.map((c) => c.categoryName)).toContain('France, Généraliste')
    // #EXTGRP fallback works
    expect(parsed.liveCategories.map((c) => c.categoryName)).toContain('Culture')

    // Movies (2)
    expect(parsed.movies).toHaveLength(2)
    const dune = parsed.movies.find((m) => m.name === 'Dune (2021)')
    expect(dune?.year).toBe(2021)
    expect(dune?.containerExtension).toBe('mkv')
    const inception = parsed.movies.find((m) => m.name === 'Inception [2010]')
    expect(inception?.year).toBe(2010)
    expect(inception?.containerExtension).toBe('mp4')

    // Series: 3 episodes grouped into 1 series with 2 sorted seasons & sorted episodes
    expect(parsed.series).toHaveLength(1)
    expect(parsed.series[0]?.name).toBe('Breaking Bad')
    expect(parsed.seriesInfos).toHaveLength(1)
    const info = parsed.seriesInfos[0]!
    expect(info.seasons).toHaveLength(2)
    expect(info.seasons[0]?.seasonNumber).toBe(1)
    expect(info.seasons[0]?.episodes.map((e) => e.episodeNum)).toEqual([1, 2])
    expect(info.seasons[0]?.episodes[0]?.title).toContain('Pilot')
    expect(info.seasons[1]?.seasonNumber).toBe(2)
    expect(info.seasons[1]?.episodes.map((e) => e.episodeNum)).toEqual([1])

    // Stream URLs stored for all 8 valid streams (3 live + 2 movies + 3 episodes)
    expect(parsed.streamUrls).toHaveLength(8)
    expect(parsed.streamUrls.every((u) => /^https?:\/\//.test(u.url))).toBe(true)
  })

  it('produces deterministic positive integer IDs across re-parses', () => {
    const a = parseM3u(SAMPLE_M3U)
    const b = parseM3u(SAMPLE_M3U)
    expect(a.liveChannels.map((c) => c.streamId)).toEqual(b.liveChannels.map((c) => c.streamId))
    expect(a.movies.map((m) => m.streamId)).toEqual(b.movies.map((m) => m.streamId))
    expect(a.series.map((s) => s.seriesId)).toEqual(b.series.map((s) => s.seriesId))
    for (const row of a.streamUrls) {
      expect(row.itemId).toBeGreaterThan(0)
      expect(Number.isInteger(row.itemId)).toBe(true)
    }
  })

  it('does not misclassify a live channel with tvg-id and movie-like group as VOD', () => {
    const m3u = `#EXTM3U
#EXTINF:-1 tvg-id="canalpluscinema.fr" group-title="Cinéma",Canal+ Cinéma
http://stream.example.com/live/canalcinema.m3u8
`
    const parsed = parseM3u(m3u)
    expect(parsed.liveChannels).toHaveLength(1)
    expect(parsed.movies).toHaveLength(0)
  })

  it('never leaks raw credentials/tokens into title when an entry has no display title', () => {
    const m3u = `#EXTM3U
#EXTINF:-1,
https://alice:supersecret@panel.example/?token=tok_12345
`
    const parsed = parseM3u(m3u)
    expect(parsed.liveChannels).toHaveLength(1)
    const name = parsed.liveChannels[0]!.name
    expect(name).not.toContain('alice')
    expect(name).not.toContain('supersecret')
    expect(name).not.toContain('tok_12345')
  })

  it('extracts #EXTVLCOPT http-user-agent and http-referrer and rejects unsafe values', () => {
    const m3u = `#EXTM3U
#EXTINF:-1 tvg-id="c1",Channel 1
#EXTVLCOPT:http-user-agent=Mozilla/5.0 TV
#EXTVLCOPT:http-referrer=https://site.example/player
https://stream.example.com/c1.m3u8

#EXTINF:-1 tvg-id="c2",Channel 2
#EXTVLCOPT:http-referrer=javascript:alert(1)
https://stream.example.com/c2.m3u8
`
    const parsed = parseM3u(m3u)
    expect(parsed.streamUrls).toHaveLength(2)
    expect(parsed.streamUrls[0]).toMatchObject({
      userAgent: 'Mozilla/5.0 TV',
      referrer: 'https://site.example/player'
    })
    expect(parsed.streamUrls[1]?.userAgent).toBeUndefined()
    expect(parsed.streamUrls[1]?.referrer).toBeUndefined()
  })
})

describe('maskUrlForDisplay & scrubSecrets', () => {
  it('masks userinfo, query params and long tokens in URLs', () => {
    expect(
      maskUrlForDisplay('http://user:pass@panel.example:8080/get.php?username=u&password=p')
    ).toBe('http://panel.example:8080/get.php?…')
    expect(
      maskUrlForDisplay('https://cdn.example.com/secret/very-long-private-token-1234567890abcdef.m3u8')
    ).toBe('https://cdn.example.com/…')
    expect(maskUrlForDisplay('https://iptv.example.com/list/channels.m3u')).toBe(
      'https://iptv.example.com/…/channels.m3u'
    )
  })

  it('scrubs common M3U credential query params from log lines', () => {
    const scrubbed = scrubSecrets(
      'GET https://host.example/get.php?user=alice&pass=s3cr3t&key=abc&auth=xyz'
    )
    expect(scrubbed).not.toContain('alice')
    expect(scrubbed).not.toContain('s3cr3t')
    expect(scrubbed).not.toContain('abc')
    expect(scrubbed).not.toContain('xyz')
  })
})
