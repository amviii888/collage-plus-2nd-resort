import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_PDF_HOSTS = new Set([
  'res.cloudinary.com',
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
]);

function isAllowedPdfUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_PDF_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get('url');
  if (!rawUrl) {
    return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
  }

  const targetUrl = isAllowedPdfUrl(rawUrl);
  if (!targetUrl) {
    return NextResponse.json({ error: 'Unsupported or untrusted PDF source host' }, { status: 403 });
  }

  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/pdf,application/octet-stream,*/*',
      },
      cache: 'force-cache',
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { error: `Failed to fetch PDF (${upstream.status})` },
        { status: upstream.status === 404 ? 404 : 502 }
      );
    }

    const arrayBuffer = await upstream.arrayBuffer();

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="library-document.pdf"',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (err) {
    console.error('[pdf-proxy] Error proxying PDF:', err);
    return NextResponse.json({ error: 'Failed to load PDF document' }, { status: 502 });
  }
}
