import type { ToolContext, ToolResult } from './index.js';

const MAX_CHARS = 100_000;

/** Minimal HTML → text extractor. */
function stripHtml(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export async function toolWebFetch(
  input: Record<string, unknown>,
  _ctx: ToolContext,
): Promise<ToolResult> {
  const url = input.url as string;
  if (!url || typeof url !== 'string') {
    return { content: 'WebFetch: url is required.', is_error: true };
  }
  try {
    const res = await fetch(url, {
      headers: {
        'user-agent':
          'Mozilla/5.0 (cognitive-nodemap) AppleWebKit/537.36 (KHTML, like Gecko)',
        accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
    });
    if (!res.ok) {
      return { content: `WebFetch: HTTP ${res.status} for ${url}`, is_error: true };
    }
    const html = await res.text();
    const text = stripHtml(html);
    const truncated = text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + '\n[truncated]' : text;
    return { content: `URL: ${url}\n\n${truncated}` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { content: `WebFetch: ${msg}`, is_error: true };
  }
}
