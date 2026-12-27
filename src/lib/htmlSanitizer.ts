import DOMPurify from 'dompurify';

const ALLOWED_RICH_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'sub', 'sup', 'mark', 'small',
  'a', 'img', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'div', 'span',
];

const ALLOWED_RICH_TAG_SET = new Set(ALLOWED_RICH_TAGS);
const VOID_TAGS = new Set(['br', 'hr', 'img']);
const STRIP_CONTAINER_TAGS = [
  'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'noscript', 'template', 'form',
];

const ALLOWED_RICH_ATTRS = [
  'href', 'target', 'rel', 'title',
  'src', 'alt', 'width', 'height', 'loading', 'decoding',
  'class', 'id', 'colspan', 'rowspan', 'align',
];

let domPurifyHooksRegistered = false;

function ensureDomPurifyHooks() {
  if (domPurifyHooksRegistered || typeof window === 'undefined') return;
  domPurifyHooksRegistered = true;

  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if ('tagName' in node && node.tagName === 'A') {
      const href = node.getAttribute('href') || '';
      const safe = safeHrefUrl(href);
      if (!safe) {
        node.removeAttribute('href');
      } else {
        node.setAttribute('href', safe);
      }
      if (node.getAttribute('target') === '_blank') {
        node.setAttribute('rel', 'noopener noreferrer');
      }
    }
    if ('tagName' in node && node.tagName === 'IMG') {
      const src = node.getAttribute('src') || '';
      const safe = safeImageUrl(src);
      if (!safe) {
        node.removeAttribute('src');
      } else {
        node.setAttribute('src', safe);
      }
    }
  });
}

function stripContainerBlockLinear(source: string, tagName: string): string {
  const lower = source.toLowerCase();
  const openNeedle = `<${tagName}`;
  const closeNeedle = `</${tagName}`;
  let out = '';
  let cursor = 0;

  while (cursor < source.length) {
    const start = lower.indexOf(openNeedle, cursor);
    if (start === -1) {
      out += source.slice(cursor);
      break;
    }
    const nextCh = lower[start + openNeedle.length] || '';
    if (nextCh && /[a-z0-9_-]/.test(nextCh)) {
      out += source.slice(cursor, start + openNeedle.length);
      cursor = start + openNeedle.length;
      continue;
    }
    out += source.slice(cursor, start);
    const closeStart = lower.indexOf(closeNeedle, start + openNeedle.length);
    if (closeStart === -1) {
      const openEnd = lower.indexOf('>', start + openNeedle.length);
      cursor = openEnd === -1 ? source.length : openEnd + 1;
      continue;
    }
    const closeEnd = lower.indexOf('>', closeStart + closeNeedle.length);
    cursor = closeEnd === -1 ? source.length : closeEnd + 1;
  }

  return out;
}

function parseAttributesLinear(attrText: string): Array<{ name: string; value: string }> {
  const attrs: Array<{ name: string; value: string }> = [];
  let i = 0;
  const len = attrText.length;

  while (i < len) {
    while (i < len && /[\s/]/.test(attrText[i])) i += 1;
    if (i >= len) break;

    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(attrText[i])) i += 1;
    const name = attrText.slice(nameStart, i).toLowerCase();
    if (!name) {
      i += 1;
      continue;
    }

    while (i < len && /\s/.test(attrText[i])) i += 1;
    let value = '';
    if (i < len && attrText[i] === '=') {
      i += 1;
      while (i < len && /\s/.test(attrText[i])) i += 1;
      if (i < len && (attrText[i] === '"' || attrText[i] === "'")) {
        const quote = attrText[i];
        i += 1;
        const valStart = i;
        while (i < len && attrText[i] !== quote) i += 1;
        value = attrText.slice(valStart, i);
        if (i < len && attrText[i] === quote) i += 1;
      } else {
        const valStart = i;
        while (i < len && !/[\s>]/.test(attrText[i])) i += 1;
        value = attrText.slice(valStart, i);
      }
    }
    attrs.push({ name, value });
  }

  return attrs;
}

/**
 * Deterministic tag-allowlist HTML sanitizer for server/Worker/SSR environments
 * without a DOM. Eliminates single-pass regex bypasses by stripping comments and
 * dangerous container blocks linearly, then tokenizing every remaining tag and
 * emitting ONLY allowlisted tags and validated, escaped attributes.
 */
export function sanitizeRichHtmlServerSafe(dirtyHtml: string | null | undefined): string {
  let working = String(dirtyHtml ?? '');
  if (!working) return '';

  // Remove HTML comments linearly
  while (true) {
    const start = working.indexOf('<!--');
    if (start === -1) break;
    const end = working.indexOf('-->', start + 4);
    working = end === -1 ? working.slice(0, start) : working.slice(0, start) + working.slice(end + 3);
  }

  // Remove dangerous container elements completely
  for (const tag of STRIP_CONTAINER_TAGS) {
    working = stripContainerBlockLinear(working, tag);
  }

  let out = '';
  let i = 0;
  const len = working.length;

  while (i < len) {
    const lt = working.indexOf('<', i);
    if (lt === -1) {
      out += escapeHtml(working.slice(i));
      break;
    }
    if (lt > i) {
      out += escapeHtml(working.slice(i, lt));
    }

    // Locate matching '>' while respecting quoted attributes
    let gt = lt + 1;
    let quote: string | null = null;
    while (gt < len) {
      const ch = working[gt];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      gt += 1;
    }

    if (gt >= len) {
      // Unclosed tag fragment — escape safely
      out += escapeHtml(working.slice(lt));
      break;
    }

    const rawTagInner = working.slice(lt + 1, gt).trim();
    i = gt + 1;

    if (!rawTagInner || rawTagInner.startsWith('!') || rawTagInner.startsWith('?')) {
      continue;
    }

    const isClosing = rawTagInner.startsWith('/');
    const body = isClosing ? rawTagInner.slice(1).trim() : rawTagInner;
    const nameMatch = body.match(/^([a-zA-Z][a-zA-Z0-9]*)/);
    if (!nameMatch) continue;

    const tagName = nameMatch[1].toLowerCase();
    if (!ALLOWED_RICH_TAG_SET.has(tagName)) {
      continue;
    }

    if (isClosing) {
      if (!VOID_TAGS.has(tagName)) {
        out += `</${tagName}>`;
      }
      continue;
    }

    const attrPart = body.slice(nameMatch[0].length);
    const parsedAttrs = parseAttributesLinear(attrPart);
    const safeAttrs: string[] = [];
    let hasBlankTarget = false;

    for (const { name, value } of parsedAttrs) {
      if (name.startsWith('on') || name === 'style' || name === 'srcdoc') continue;
      if (name === 'href' && tagName === 'a') {
        const cleanHref = safeHrefUrl(value);
        if (cleanHref) safeAttrs.push(`href="${escapeHtml(cleanHref)}"`);
      } else if (name === 'src' && tagName === 'img') {
        const cleanSrc = safeImageUrl(value);
        if (cleanSrc) safeAttrs.push(`src="${escapeHtml(cleanSrc)}"`);
      } else if (name === 'target' && tagName === 'a') {
        if (value === '_blank' || value === '_self') {
          safeAttrs.push(`target="${value}"`);
          if (value === '_blank') hasBlankTarget = true;
        }
      } else if (
        (name === 'alt' && tagName === 'img') ||
        name === 'title' ||
        name === 'class' ||
        name === 'id' ||
        name === 'loading' ||
        name === 'decoding' ||
        name === 'align'
      ) {
        const cleanVal = value.trim().slice(0, 300);
        if (cleanVal) safeAttrs.push(`${name}="${escapeHtml(cleanVal)}"`);
      } else if (
        name === 'width' ||
        name === 'height' ||
        name === 'colspan' ||
        name === 'rowspan'
      ) {
        if (/^\d{1,4}$/.test(value.trim())) {
          safeAttrs.push(`${name}="${value.trim()}"`);
        }
      }
    }

    if (tagName === 'a' && hasBlankTarget) {
      safeAttrs.push('rel="noopener noreferrer"');
    }

    const attrSuffix = safeAttrs.length > 0 ? ` ${safeAttrs.join(' ')}` : '';
    out += VOID_TAGS.has(tagName) ? `<${tagName}${attrSuffix} />` : `<${tagName}${attrSuffix}>`;
  }

  return out;
}

/**
 * Sanitizes rich HTML (blog posts, AI-generated editorial drafts, rich descriptions)
 * before rendering with dangerouslySetInnerHTML.
 */
export function sanitizeRichHtml(dirtyHtml: string | null | undefined): string {
  const input = String(dirtyHtml ?? '');
  if (!input) return '';
  if (typeof window === 'undefined') {
    return sanitizeRichHtmlServerSafe(input);
  }
  ensureDomPurifyHooks();
  return DOMPurify.sanitize(input, {
    ALLOWED_TAGS: ALLOWED_RICH_TAGS,
    ALLOWED_ATTR: ALLOWED_RICH_ATTRS,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'svg', 'math'],
    FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick', 'onmouseover', 'srcdoc'],
  });
}

/**
 * Strict HTML entity escaper for safe interpolation into print templates & HTML strings.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates an external web link (maps, meeting points, external pages) allowing ONLY http: or https:.
 */
export function safeHttpUrl(rawUrl: unknown): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * Validates an anchor href allowing http:, https:, mailto:, tel:, safe root-relative path (/...), or anchor (#...).
 * Blocks protocol-relative (//evil.com) and backslash-relative (/\evil.com) redirects.
 */
export function safeHrefUrl(rawUrl: unknown): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (/^\/(?![/\\])/.test(trimmed)) return trimmed;
  if (trimmed.startsWith('#')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:' ||
      parsed.protocol === 'tel:'
    ) {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * Validates an image src allowing http:, https:, or safe root-relative paths (/api/media/..., /assets/...).
 * Blocks protocol-relative (//), backslash-relative (/\), javascript:, data:text/html, and SVG data URLs.
 */
export function safeImageUrl(rawUrl: unknown): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (/^\/(?![/\\])/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * Validates a CSS hex color string for safe injection into print styles.
 */
export function safeHexColor(value: unknown, fallback = '#163326'): string {
  const trimmed = String(value ?? '').trim();
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed) ? trimmed : fallback;
}

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel DDE) in exported cells.
 * Prefixes cells starting with =, +, -, @, \t, or \r with a leading single quote.
 */
export function neutralizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmedStart = str.replace(/^[\u0000-\u0020]+/, '');
  const firstChar = trimmedStart.charAt(0);
  const safe =
    firstChar === '=' ||
    firstChar === '+' ||
    firstChar === '-' ||
    firstChar === '@' ||
    str.startsWith('\t') ||
    str.startsWith('\r')
      ? `'${str}`
      : str;
  return `"${safe.replace(/"/g, '""')}"`;
}
