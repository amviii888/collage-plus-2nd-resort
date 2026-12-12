import { NextRequest, NextResponse } from 'next/server';
import posixPath from 'path/posix';
import { getBunnyServerConfig } from '@/lib/server-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_MEDIA_PATH_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,180}\.(m3u8|ts|m4s|mp4|m4a|aac|key|vtt|webp|jpg)$/i;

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

function buildProxyUrl(videoId: string, resolvedPath: string, cdnHost?: string): string {
  const cdnParam = cdnHost && SAFE_CDN_HOST_REGEX.test(cdnHost)
    ? `&cdn=${encodeURIComponent(cdnHost)}`
    : '';
  return `/api/stream/hls?videoId=${encodeURIComponent(videoId)}&path=${encodeURIComponent(resolvedPath)}${cdnParam}`;
}

function resolvePlaylistUri(rawUri: string, currentDir: string, videoId: string, cdnHostname: string): string {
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
      const prefix = `/${videoId}/`;
      if (!parsed.pathname.toLowerCase().startsWith(prefix.toLowerCase())) {
        return rawUri;
      }
      candidate = parsed.pathname.slice(prefix.length);
    } catch {
      return rawUri;
    }
  } else if (trimmed.startsWith('/')) {
    const prefix = `/${videoId}/`;
    if (trimmed.toLowerCase().startsWith(prefix.toLowerCase())) {
      candidate = trimmed.slice(prefix.length);
    } else {
      candidate = trimmed.replace(/^\/+/, '');
    }
  } else {
    candidate = currentDir ? posixPath.join(currentDir, trimmed) : trimmed;
  }

  const safePath = sanitizeRelativePath(candidate);
  if (!safePath) return rawUri;
  return buildProxyUrl(videoId, safePath, cdnHostname);
}

function rewriteHlsManifest(manifest: string, currentPath: string, videoId: string, cdnHostname: string): string {
  const currentDir = currentPath.includes('/') ? posixPath.dirname(currentPath) : '';

  return manifest
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      // Rewrite URI="..." inside HLS tags (#EXT-X-MEDIA, #EXT-X-MAP, #EXT-X-KEY, #EXT-X-I-FRAME-STREAM-INF)
      if (trimmed.startsWith('#')) {
        if (!trimmed.includes('URI="')) return line;
        return line.replace(/URI="([^"]+)"/g, (_match, uriVal: string) => {
          const rewritten = resolvePlaylistUri(uriVal, currentDir, videoId, cdnHostname);
          return `URI="${rewritten}"`;
        });
      }

      // Non-comment lines in HLS manifests are segment or variant playlist URIs
      return resolvePlaylistUri(trimmed, currentDir, videoId, cdnHostname);
    })
    .join('\n');
}

export async function GET(req: NextRequest) {
  try {
    // Block cross-site hotlinking while allowing same-origin player fetches and native Safari video requests
    const fetchSite = req.headers.get('sec-fetch-site');
    if (fetchSite && fetchSite === 'cross-site') {
      return NextResponse.json({ error: 'Cross-site access denied.' }, { status: 403 });
    }

    const videoId = (req.nextUrl.searchParams.get('videoId') || '').trim();
    const rawPath = (req.nextUrl.searchParams.get('path') || 'playlist.m3u8').trim();

    if (!UUID_REGEX.test(videoId)) {
      return NextResponse.json({ error: 'Invalid videoId.' }, { status: 400 });
    }

    const safePath = sanitizeRelativePath(rawPath);
    if (!safePath) {
      return NextResponse.json({ error: 'Invalid media path.' }, { status: 400 });
    }

    const requestedCdn = (req.nextUrl.searchParams.get('cdn') || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
    const { cdnHostname } = getBunnyServerConfig();
    const defaultCdn = (cdnHostname || 'vz-7dc30faa-b42.b-cdn.net').replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
    const safeCdn = SAFE_CDN_HOST_REGEX.test(requestedCdn) ? requestedCdn : defaultCdn;
    const upstreamUrl = `https://${safeCdn}/${videoId}/${safePath}`;

    const upstreamHeaders: Record<string, string> = {
      Referer: 'https://iframe.mediadelivery.net/',
      Origin: 'https://iframe.mediadelivery.net',
      'User-Agent': req.headers.get('user-agent') || 'Mozilla/5.0',
    };

    const rangeHeader = req.headers.get('range');
    if (rangeHeader) {
      upstreamHeaders['Range'] = rangeHeader;
    }

    const upstreamRes = await fetch(upstreamUrl, {
      method: 'GET',
      headers: upstreamHeaders,
      cache: 'no-store',
    });

    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      return new NextResponse(null, { status: upstreamRes.status });
    }

    const isManifest = safePath.toLowerCase().endsWith('.m3u8');
    if (isManifest) {
      const text = await upstreamRes.text();
      const rewritten = rewriteHlsManifest(text, safePath, videoId, safeCdn);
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
