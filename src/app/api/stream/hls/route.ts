import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import posixPath from 'path/posix';
import { getBunnyServerConfig } from '@/lib/server-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_MEDIA_PATH_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,180}\.(m3u8|ts|m4s|mp4|m4a|aac|key|vtt|webp|jpg)$/i;
const SAFE_LIBRARY_ID_REGEX = /^\d{1,12}$/;

interface CachedBunnyStreamAuth {
  cdnHost: string;
  tokenPrefix?: string;
  queryString?: string;
  unproxyable: boolean;
  expiresAt: number;
}

const resolvedStreamCache = new Map<string, CachedBunnyStreamAuth>();

function sanitizeRelativePath(rawPath: string): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const cleaned = rawPath.split('?')[0].split('#')[0].replace(/^\/+/, '').trim();
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\\') || cleaned.includes(':')) {
    return null;
  }
  const normalized = posixPath.normalize(cleaned).replace(/^\/+/, '');
  if (!normalized || normalized.startsWith('..') || !SAFE_MEDIA_PATH_REGEX.test(normalized)) {
    return null;
  }
  return normalized;
}

const SAFE_CDN_HOST_REGEX = /^[a-z0-9][a-z0-9-]*\.b-cdn\.net$/i;

function buildProxyUrl(videoId: string, resolvedPath: string, cdnHost?: string, libraryId?: string): string {
  const cdnParam = cdnHost && SAFE_CDN_HOST_REGEX.test(cdnHost)
    ? `&cdn=${encodeURIComponent(cdnHost)}`
    : '';
  const libParam = libraryId && SAFE_LIBRARY_ID_REGEX.test(libraryId)
    ? `&lib=${encodeURIComponent(libraryId)}`
    : '';
  return `/api/stream/hls?videoId=${encodeURIComponent(videoId)}&path=${encodeURIComponent(resolvedPath)}${cdnParam}${libParam}`;
}

function resolvePlaylistUri(
  rawUri: string,
  currentDir: string,
  videoId: string,
  cdnHostname: string,
  libraryId?: string
): string {
  const trimmed = rawUri.trim();
  if (!trimmed) return rawUri;

  let candidate = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const parsedHost = parsed.hostname.toLowerCase();
      if (parsedHost !== cdnHostname.toLowerCase() && !SAFE_CDN_HOST_REGEX.test(parsedHost)) {
        return rawUri;
      }
      const lowerPath = parsed.pathname.toLowerCase();
      const needle = `/${videoId.toLowerCase()}/`;
      const idx = lowerPath.indexOf(needle);
      if (idx === -1) {
        return rawUri;
      }
      candidate = parsed.pathname.slice(idx + needle.length);
    } catch {
      return rawUri;
    }
  } else if (trimmed.startsWith('/')) {
    const lowerPath = trimmed.toLowerCase();
    const needle = `/${videoId.toLowerCase()}/`;
    const idx = lowerPath.indexOf(needle);
    if (idx !== -1) {
      candidate = trimmed.slice(idx + needle.length);
    } else {
      candidate = trimmed.replace(/^\/+/, '');
    }
  } else {
    candidate = currentDir ? posixPath.join(currentDir, trimmed) : trimmed;
  }

  const safePath = sanitizeRelativePath(candidate);
  if (!safePath) return rawUri;
  return buildProxyUrl(videoId, safePath, cdnHostname, libraryId);
}

function extractResolutionHeight(streamInfLine: string): number {
  const resMatch = streamInfLine.match(/RESOLUTION=\s*\d+\s*[xX]\s*(\d+)/i);
  if (resMatch) {
    const h = parseInt(resMatch[1], 10);
    if (Number.isFinite(h) && h > 0) return h;
  }
  return 0;
}

function filterMasterManifestByQuality(manifest: string, requestedQuality: number): string {
  const lines = manifest.split(/\r?\n/);
  if (!manifest.includes('#EXT-X-STREAM-INF')) return manifest;

  const headerLines: string[] = [];
  const variants: Array<{ infLine: string; uriLine: string; height: number }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('#EXT-X-STREAM-INF')) {
      let j = i + 1;
      while (j < lines.length && (!lines[j].trim() || lines[j].trim().startsWith('#'))) {
        j++;
      }
      if (j < lines.length) {
        variants.push({
          infLine: line,
          uriLine: lines[j],
          height: extractResolutionHeight(trimmed),
        });
        i = j;
      }
    } else if (!trimmed.startsWith('#EXT-X-I-FRAME-STREAM-INF')) {
      headerLines.push(line);
    }
  }

  if (variants.length === 0) return manifest;

  let chosen = variants.find((v) => v.height === requestedQuality);
  if (!chosen) {
    const withHeight = variants.filter((v) => v.height > 0);
    if (withHeight.length > 0) {
      chosen = withHeight.reduce((best, curr) => {
        const bestDiff = Math.abs(best.height - requestedQuality);
        const currDiff = Math.abs(curr.height - requestedQuality);
        return currDiff < bestDiff ? curr : best;
      });
    } else {
      chosen = requestedQuality <= 480 ? variants[variants.length - 1] : variants[0];
    }
  }

  return [...headerLines, chosen.infLine, chosen.uriLine].join('\n');
}

function rewriteHlsManifest(
  manifest: string,
  currentPath: string,
  videoId: string,
  cdnHostname: string,
  libraryId?: string,
  targetQuality?: number | null
): string {
  const sourceManifest =
    currentPath.toLowerCase() === 'playlist.m3u8' && targetQuality && (targetQuality === 480 || targetQuality === 720)
      ? filterMasterManifestByQuality(manifest, targetQuality)
      : manifest;

  const currentDir = currentPath.includes('/') ? posixPath.dirname(currentPath) : '';

  return sourceManifest
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (trimmed.startsWith('#')) {
        if (!trimmed.includes('URI="')) return line;
        return line.replace(/URI="([^"]+)"/g, (_match, uriVal: string) => {
          const rewritten = resolvePlaylistUri(uriVal, currentDir, videoId, cdnHostname, libraryId);
          return `URI="${rewritten}"`;
        });
      }

      return resolvePlaylistUri(trimmed, currentDir, videoId, cdnHostname, libraryId);
    })
    .join('\n');
}

function isAllowedStreamOrigin(req: NextRequest): boolean {
  const origin = (req.headers.get('origin') || '').trim();
  const fetchSite = (req.headers.get('sec-fetch-site') || '').trim().toLowerCase();

  if (!fetchSite || fetchSite === 'same-origin' || fetchSite === 'same-site' || fetchSite === 'none') {
    return true;
  }

  if (!origin) return true;

  const lower = origin.toLowerCase();
  if (
    lower.startsWith('capacitor://') ||
    lower.startsWith('ionic://') ||
    lower.startsWith('http://localhost') ||
    lower.startsWith('https://localhost') ||
    lower.startsWith('http://127.0.0.1') ||
    lower === req.nextUrl.origin.toLowerCase()
  ) {
    return true;
  }

  try {
    const host = new URL(lower).hostname;
    if (
      host.endsWith('.run.app') ||
      host.endsWith('.web.app') ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.vercel.app') ||
      host.endsWith('.googleusercontent.com')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

function buildBunnyUpstreamUrl(
  cdnHost: string,
  videoId: string,
  safePath: string,
  tokenPrefix?: string,
  queryString?: string
): string {
  const cleanPrefix = tokenPrefix ? tokenPrefix.replace(/^\/+|\/+$/g, '') : '';
  const pathPart = cleanPrefix ? `${cleanPrefix}/${videoId}/${safePath}` : `${videoId}/${safePath}`;
  const queryPart = queryString ? `?${queryString.replace(/^\?/, '')}` : '';
  return `https://${cdnHost}/${pathPart}${queryPart}`;
}

async function resolveBunnySignedStream(
  libraryId: string,
  videoId: string,
  fallbackCdn: string,
  tokenKey: string,
  userAgent: string,
  forceRefresh = false
): Promise<CachedBunnyStreamAuth> {
  const cacheKey = `${libraryId}:${videoId}`;
  const now = Date.now();
  const existing = resolvedStreamCache.get(cacheKey);
  if (!forceRefresh && existing && existing.expiresAt > now) {
    return existing;
  }

  try {
    let embedUrl = `https://iframe.mediadelivery.net/embed/${encodeURIComponent(libraryId)}/${encodeURIComponent(videoId)}`;
    if (tokenKey) {
      const exp = Math.floor(now / 1000) + 3600;
      const tok = crypto.createHash('sha256').update(`${tokenKey}${videoId}${exp}`).digest('hex');
      embedUrl += `?token=${tok}&expires=${exp}`;
    }

    const embedRes = await fetch(embedUrl, {
      method: 'GET',
      headers: {
        Referer: 'https://iframe.mediadelivery.net/',
        'User-Agent': userAgent,
        Accept: 'text/html,application/xhtml+xml',
      },
      cache: 'no-store',
    });

    if (!embedRes.ok) {
      const failEntry: CachedBunnyStreamAuth = {
        cdnHost: fallbackCdn,
        unproxyable: true,
        expiresAt: now + 60_000,
      };
      resolvedStreamCache.set(cacheKey, failEntry);
      return failEntry;
    }

    const html = await embedRes.text();

    // If video is missing, still encoding, or uses Bunny MediaCage /.drm/ session ping+keys,
    // signal the client immediately to render Bunny's official embed player instead of stalling.
    if (
      /<title>\s*404/i.test(html) ||
      html.includes('mediadelivery.net/.drm/') ||
      html.includes('/.drm/')
    ) {
      const drmEntry: CachedBunnyStreamAuth = {
        cdnHost: fallbackCdn,
        unproxyable: true,
        expiresAt: now + 120_000,
      };
      resolvedStreamCache.set(cacheKey, drmEntry);
      return drmEntry;
    }

    const normalizedHtml = html.replace(/\\\//g, '/').replace(/&amp;/g, '&');
    const playlistMatch = normalizedHtml.match(
      /https:\/\/([a-z0-9][a-z0-9-]*\.b-cdn\.net)(\/[^"'\s<>]*?playlist\.m3u8[^"'\s<>]*)/i
    );

    if (playlistMatch) {
      const parsed = new URL(playlistMatch[0]);
      const matchedCdn = SAFE_CDN_HOST_REGEX.test(parsed.hostname) ? parsed.hostname : fallbackCdn;
      const lowerPath = parsed.pathname.toLowerCase();
      const vidNeedle = `/${videoId.toLowerCase()}/`;
      const vidIdx = lowerPath.indexOf(vidNeedle);
      const tokenPrefix = vidIdx > 0 ? parsed.pathname.slice(1, vidIdx) : undefined;
      const queryString = parsed.search ? parsed.search.slice(1) : undefined;

      // Only accept if the embed page actually provided a token or a different CDN hostname
      if (tokenPrefix || queryString || matchedCdn.toLowerCase() !== fallbackCdn.toLowerCase()) {
        let ttlMs = 10 * 60_000;
        const expMatch = `${tokenPrefix || ''}&${queryString || ''}`.match(/expires=(\d{9,12})/i);
        if (expMatch) {
          const expMs = parseInt(expMatch[1], 10) * 1000;
          if (Number.isFinite(expMs) && expMs > now + 30_000) {
            ttlMs = Math.min(20 * 60_000, expMs - now - 30_000);
          }
        }
        const okEntry: CachedBunnyStreamAuth = {
          cdnHost: matchedCdn,
          tokenPrefix,
          queryString,
          unproxyable: false,
          expiresAt: now + ttlMs,
        };
        resolvedStreamCache.set(cacheKey, okEntry);
        return okEntry;
      }
    }
  } catch (err) {
    console.warn('Bunny embed token resolution skipped:', err);
  }

  const unproxyableEntry: CachedBunnyStreamAuth = {
    cdnHost: fallbackCdn,
    unproxyable: true,
    expiresAt: now + 90_000,
  };
  resolvedStreamCache.set(cacheKey, unproxyableEntry);
  return unproxyableEntry;
}

function iframeFallbackResponse(status = 403) {
  return NextResponse.json(
    { error: 'Direct HLS unavailable; use embed player.', fallbackIframe: true },
    {
      status,
      headers: {
        'X-Bunny-Fallback': 'iframe',
        'Cache-Control': 'no-store',
      },
    }
  );
}

export async function GET(req: NextRequest) {
  try {
    if (!isAllowedStreamOrigin(req)) {
      return NextResponse.json({ error: 'Cross-site access denied.' }, { status: 403 });
    }

    const videoId = (req.nextUrl.searchParams.get('videoId') || '').trim();
    const rawPath = (req.nextUrl.searchParams.get('path') || 'playlist.m3u8').trim();
    const qParam = parseInt(req.nextUrl.searchParams.get('q') || '', 10);
    const targetQuality = qParam === 480 || qParam === 720 ? qParam : null;

    if (!UUID_REGEX.test(videoId)) {
      return NextResponse.json({ error: 'Invalid videoId.' }, { status: 400 });
    }

    const safePath = sanitizeRelativePath(rawPath);
    if (!safePath) {
      return NextResponse.json({ error: 'Invalid media path.' }, { status: 400 });
    }

    const requestedCdn = (req.nextUrl.searchParams.get('cdn') || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
    const requestedLib = (req.nextUrl.searchParams.get('lib') || req.nextUrl.searchParams.get('libraryId') || '').trim();
    const { libraryId: defaultLibraryId, tokenKey, cdnHostname } = getBunnyServerConfig();
    const safeLibraryId = SAFE_LIBRARY_ID_REGEX.test(requestedLib) ? requestedLib : (defaultLibraryId || '804078');
    const defaultCdn = (cdnHostname || 'vz-7dc30faa-b42.b-cdn.net').replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
    let safeCdn = SAFE_CDN_HOST_REGEX.test(requestedCdn) ? requestedCdn : defaultCdn;
    const userAgent = req.headers.get('user-agent') || 'Mozilla/5.0';

    const upstreamHeaders: Record<string, string> = {
      Referer: 'https://iframe.mediadelivery.net/',
      Origin: 'https://iframe.mediadelivery.net',
      'User-Agent': userAgent,
    };

    const rangeHeader = req.headers.get('range');
    if (rangeHeader) {
      upstreamHeaders['Range'] = rangeHeader;
    }

    const cacheKey = `${safeLibraryId}:${videoId}`;
    const cachedAuth = resolvedStreamCache.get(cacheKey);
    const hasFreshCache = Boolean(cachedAuth && cachedAuth.expiresAt > Date.now());

    if (hasFreshCache && cachedAuth?.unproxyable) {
      return iframeFallbackResponse(403);
    }

    let activeTokenPrefix = hasFreshCache ? cachedAuth?.tokenPrefix : undefined;
    let activeQueryString = hasFreshCache ? cachedAuth?.queryString : undefined;
    if (hasFreshCache && cachedAuth?.cdnHost) {
      safeCdn = cachedAuth.cdnHost;
    }

    let upstreamUrl = buildBunnyUpstreamUrl(safeCdn, videoId, safePath, activeTokenPrefix, activeQueryString);
    let upstreamRes = await fetch(upstreamUrl, {
      method: 'GET',
      headers: upstreamHeaders,
      cache: 'no-store',
    });

    // If BunnyCDN blocks direct URL access (403), automatically resolve a signed stream token from the embed page
    if (upstreamRes.status === 403 || upstreamRes.status === 401) {
      const resolved = await resolveBunnySignedStream(
        safeLibraryId,
        videoId,
        safeCdn,
        tokenKey,
        userAgent,
        hasFreshCache
      );
      if (resolved.unproxyable) {
        return iframeFallbackResponse(403);
      }
      safeCdn = resolved.cdnHost;
      activeTokenPrefix = resolved.tokenPrefix;
      activeQueryString = resolved.queryString;
      upstreamUrl = buildBunnyUpstreamUrl(safeCdn, videoId, safePath, activeTokenPrefix, activeQueryString);
      upstreamRes = await fetch(upstreamUrl, {
        method: 'GET',
        headers: upstreamHeaders,
        cache: 'no-store',
      });
      if (upstreamRes.status === 403 || upstreamRes.status === 401) {
        resolvedStreamCache.set(cacheKey, {
          cdnHost: safeCdn,
          unproxyable: true,
          expiresAt: Date.now() + 120_000,
        });
        return iframeFallbackResponse(403);
      }
    }

    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      if (upstreamRes.status === 404) {
        return iframeFallbackResponse(404);
      }
      return new NextResponse(null, { status: upstreamRes.status });
    }

    const isManifest = safePath.toLowerCase().endsWith('.m3u8');
    if (isManifest) {
      const text = await upstreamRes.text();
      if (!text.trimStart().startsWith('#EXTM3U')) {
        resolvedStreamCache.set(cacheKey, {
          cdnHost: safeCdn,
          unproxyable: true,
          expiresAt: Date.now() + 120_000,
        });
        return iframeFallbackResponse(403);
      }
      const rewritten = rewriteHlsManifest(text, safePath, videoId, safeCdn, safeLibraryId, targetQuality);
      return new NextResponse(rewritten, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Cache-Control': 'private, max-age=30',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    const resHeaders = new Headers();
    const contentType = upstreamRes.headers.get('content-type') || 'application/octet-stream';
    resHeaders.set('Content-Type', contentType);
    resHeaders.set('Cache-Control', 'private, max-age=300');
    resHeaders.set('X-Content-Type-Options', 'nosniff');

    const contentLength = upstreamRes.headers.get('content-length');
    if (contentLength) resHeaders.set('Content-Length', contentLength);
    const contentRange = upstreamRes.headers.get('content-range');
    if (contentRange) resHeaders.set('Content-Range', contentRange);
    const acceptRanges = upstreamRes.headers.get('accept-ranges');
    if (acceptRanges) resHeaders.set('Accept-Ranges', acceptRanges);

    return new NextResponse(upstreamRes.body, {
      status: upstreamRes.status,
      headers: resHeaders,
    });
  } catch (error) {
    console.error('HLS stream proxy error:', error);
    return NextResponse.json({ error: 'Stream unavailable.' }, { status: 502 });
  }
}
