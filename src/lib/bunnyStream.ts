/**
 * Bunny.net Stream & CDN Video Integration Helper
 * 
 * Supports Bunny Stream Video Libraries, Iframe Embeds, Direct HLS playlists (.m3u8),
 * Token Authentication security signatures, and YouTube / Direct MP4 fallbacks.
 */

export interface BunnyConfig {
  libraryId: string;
  cdnHostname: string;
}

// Public non-secret Bunny Stream identifiers only.
// API keys and signing tokens live strictly in server-side environment variables.
export const BUNNY_CONFIG: BunnyConfig = {
  libraryId: (process.env.NEXT_PUBLIC_BUNNY_STREAM_LIBRARY_ID || '').trim() || '804078',
  cdnHostname: (process.env.NEXT_PUBLIC_BUNNY_CDN_HOSTNAME || '').trim() || 'vz-7dc30faa-b42.b-cdn.net',
};

export type VideoProviderType = 'bunny' | 'youtube' | 'drive' | 'direct';

export interface ParsedVideoSource {
  provider: VideoProviderType;
  videoId?: string;
  libraryId?: string;
  embedUrl: string;
  hlsUrl?: string;
  rawUrl: string;
  isSecured: boolean;
}

/**
 * Checks if a string or URL is a Bunny Stream video ID or full Bunny URL
 */
export function isBunnyStreamUrl(url: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('mediadelivery.net') ||
    lower.includes('b-cdn.net') ||
    lower.includes('bunnycdn.com') ||
    lower.startsWith('bunny:') ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url.trim()) // UUID video id
  );
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractYouTubeVideoId(urlObj: URL): string | null {
  const host = urlObj.hostname.toLowerCase();
  if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
    const id = urlObj.pathname.split('/').filter(Boolean)[0];
    return id || null;
  }
  if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
    const vParam = urlObj.searchParams.get('v');
    if (vParam) return vParam;
    const parts = urlObj.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
      return parts[1];
    }
  }
  return null;
}

/**
 * Parses any video URL (Bunny, YouTube, Google Drive, direct MP4/HLS) and creates a hardened embed URL
 */
export function parseVideoSource(rawUrl: string, customLibraryId?: string): ParsedVideoSource | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  const defaultLibId = customLibraryId || BUNNY_CONFIG.libraryId || '804078';
  const defaultCdnHost = BUNNY_CONFIG.cdnHostname || 'vz-7dc30faa-b42.b-cdn.net';

  // 1. Check for Bunny Video UUID or "bunny:VIDEO_ID"
  const isBunnyUuid = UUID_REGEX.test(trimmed);
  const isBunnyPrefix = trimmed.startsWith('bunny:');

  if (isBunnyUuid || isBunnyPrefix) {
    const videoId = isBunnyPrefix ? trimmed.replace('bunny:', '').trim() : trimmed;
    const libId = defaultLibId;
    const embedUrl = `https://iframe.mediadelivery.net/embed/${libId}/${videoId}?autoplay=false&loop=false&muted=false&preload=true&responsive=true&showFullscreen=false&disablePictureInPicture=true&disablePip=true`;
    return {
      provider: 'bunny',
      videoId,
      libraryId: libId,
      embedUrl,
      hlsUrl: `https://${defaultCdnHost}/${videoId}/playlist.m3u8`,
      rawUrl: trimmed,
      isSecured: true,
    };
  }

  // 2. Check for full Bunny iframe or CDN play/embed URL
  if (isBunnyStreamUrl(trimmed)) {
    try {
      const urlObj = new URL(trimmed);
      const pathParts = urlObj.pathname.split('/').filter(Boolean);
      let libraryId = defaultLibId;
      let videoId = '';
      let cdnHost = defaultCdnHost;

      if (urlObj.hostname.includes('mediadelivery.net')) {
        // Format: https://iframe.mediadelivery.net/embed/{libraryId}/{videoId}
        // Format: https://iframe.mediadelivery.net/play/{libraryId}/{videoId}
        if (pathParts.length >= 3 && (pathParts[0] === 'embed' || pathParts[0] === 'play')) {
          libraryId = pathParts[1];
          videoId = pathParts[2];
        } else if (pathParts.length >= 2) {
          if (/^\d+$/.test(pathParts[0])) {
            libraryId = pathParts[0];
            videoId = pathParts[1];
          } else if (UUID_REGEX.test(pathParts[0])) {
            videoId = pathParts[0];
            libraryId = defaultLibId;
          } else {
            libraryId = pathParts[0];
            videoId = pathParts[1];
          }
        }
      } else if (urlObj.hostname.includes('b-cdn.net') || urlObj.hostname.includes('bunnycdn.com')) {
        cdnHost = urlObj.hostname;
        for (const part of pathParts) {
          const cleanPart = part.replace(/\.(m3u8|jpg|png|mp4)$/i, '');
          if (UUID_REGEX.test(cleanPart)) {
            videoId = cleanPart;
            break;
          }
        }
        libraryId = defaultLibId;
      }

      if (videoId) {
        videoId = videoId.replace(/\.(m3u8|jpg|png|mp4)$/i, '');
      }

      if (UUID_REGEX.test(libraryId)) {
        if (!videoId || videoId.includes('.')) {
          videoId = libraryId;
        }
        libraryId = defaultLibId;
      }

      let embedUrl = videoId
        ? `https://iframe.mediadelivery.net/embed/${libraryId}/${videoId}?autoplay=false&loop=false&muted=false&preload=true&responsive=true&disablePictureInPicture=true&disablePip=true`
        : trimmed;

      if (!embedUrl.includes('disablePictureInPicture=true')) {
        embedUrl += embedUrl.includes('?') ? '&disablePictureInPicture=true&disablePip=true' : '?disablePictureInPicture=true&disablePip=true';
      }

      const hlsUrl = videoId
        ? `https://${cdnHost}/${videoId}/playlist.m3u8`
        : (trimmed.includes('.m3u8') ? trimmed : undefined);

      return {
        provider: 'bunny',
        videoId: videoId || undefined,
        libraryId,
        embedUrl,
        hlsUrl,
        rawUrl: trimmed,
        isSecured: true,
      };
    } catch {
      return {
        provider: 'bunny',
        embedUrl: trimmed,
        rawUrl: trimmed,
        isSecured: true,
      };
    }
  }

  // 3. YouTube Embed (watch, youtu.be, embed, shorts, live, nocookie)
  try {
    const urlObj = new URL(trimmed);
    const ytId = extractYouTubeVideoId(urlObj);
    if (ytId) {
      return {
        provider: 'youtube',
        videoId: ytId,
        embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?rel=0&modestbranding=1&enablejsapi=1&playsinline=1`,
        rawUrl: trimmed,
        isSecured: false,
      };
    }

    // 4. Google Drive Embed
    if (urlObj.hostname.includes('drive.google.com')) {
      const match = trimmed.match(/file\/d\/([^/]+)/);
      if (match && match[1]) {
        return {
          provider: 'drive',
          videoId: match[1],
          embedUrl: `https://drive.google.com/file/d/${match[1]}/preview`,
          rawUrl: trimmed,
          isSecured: false,
        };
      }
    }

    // 5. Direct MP4 / WebM / HLS Link
    if (/\.(mp4|webm|ogg|m3u8)(\?|$)/i.test(trimmed) || trimmed.includes('.b-cdn.net/')) {
      return {
        provider: 'direct',
        embedUrl: trimmed,
        hlsUrl: trimmed.includes('.m3u8') ? trimmed : undefined,
        rawUrl: trimmed,
        isSecured: true,
      };
    }
  } catch (e) {
    console.warn('Could not parse video URL:', trimmed, e);
  }

  return null;
}
