/**
 * Resolve `ffmpeg` and `ffprobe` executables for in-browser Safari HLS
 * remuxing/transcoding.
 *
 * Resolution order (first hit wins):
 *   1. Bundled binary under `<resources>/bin/` (packaged Windows app) or
 *      `<repo>/resources/bin/win/` (dev).
 *   2. System PATH (`ffmpeg` / `ffmpeg.exe`, `ffprobe` / `ffprobe.exe`).
 */
import { execFileSync } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'

function exeName(base: 'ffmpeg' | 'ffprobe'): string {
  return process.platform === 'win32' ? `${base}.exe` : base
}

function bundledCandidates(base: 'ffmpeg' | 'ffprobe'): string[] {
  const exe = exeName(base)
  const out: string[] = []
  if (process.resourcesPath) {
    out.push(join(process.resourcesPath, 'bin', exe))
  }
  try {
    const appPath = app.getAppPath()
    out.push(join(appPath, 'resources', 'bin', 'win', exe))
    out.push(join(appPath, '..', 'resources', 'bin', 'win', exe))
  } catch {
    // Non-Electron context (unit tests) — ignore.
  }
  return out
}

function probePath(base: 'ffmpeg' | 'ffprobe'): string | null {
  const exe = exeName(base)
  try {
    execFileSync(exe, ['-version'], { stdio: 'ignore', timeout: 4000, windowsHide: true })
    return exe
  } catch {
    return null
  }
}

const cache: Partial<Record<'ffmpeg' | 'ffprobe', string | null>> = {}

export function resolveFfmpegBinary(): string | null {
  if (cache.ffmpeg !== undefined) return cache.ffmpeg
  for (const candidate of bundledCandidates('ffmpeg')) {
    if (existsSync(candidate)) {
      cache.ffmpeg = candidate
      return cache.ffmpeg
    }
  }
  cache.ffmpeg = probePath('ffmpeg')
  return cache.ffmpeg
}

export function resolveFfprobeBinary(): string | null {
  if (cache.ffprobe !== undefined) return cache.ffprobe
  for (const candidate of bundledCandidates('ffprobe')) {
    if (existsSync(candidate)) {
      cache.ffprobe = candidate
      return cache.ffprobe
    }
  }
  cache.ffprobe = probePath('ffprobe')
  return cache.ffprobe
}

/** Reset cached binary paths (tests only). */
export function __resetFfmpegBinaryCache(): void {
  delete cache.ffmpeg
  delete cache.ffprobe
}
