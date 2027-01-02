import type { MindMapDocument, ResolvedTheme } from '../types/document';
import type { MindMapLayoutResult } from './mindMapLayout';

const PALETTE = {
  light: {
    canvas: '#FAF9F6',
    card: '#FFFFFF',
    rootFill: '#FFFFFF',
    rootStroke: '#2F5D50',
    border: '#DDD9D0',
    connector: '#B8B2A6',
    ink: '#1C1B19',
    inkSecondary: '#5A5750',
    accent: '#2F5D50',
    accentTint: '#E7F0ED',
    tagBg: '#F1EFE9',
    tagText: '#4F4C45',
  },
  dark: {
    canvas: '#161614',
    card: '#262521',
    rootFill: '#1E2E29',
    rootStroke: '#5CA690',
    border: '#34322D',
    connector: '#5A564D',
    ink: '#ECEAE4',
    inkSecondary: '#A6A298',
    accent: '#5CA690',
    accentTint: '#1E2E29',
    tagBg: '#302E29',
    tagText: '#C5C0B6',
  },
};

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapText(text: string, maxWidthPx: number, fontSize: number): string[] {
  const safeText = text || ' ';
  const paragraphs = safeText.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    let line = '';
    let lineW = 0;
    for (const ch of para) {
      const chW = ch.charCodeAt(0) > 255 ? fontSize * 1.02 : fontSize * 0.56;
      if (lineW + chW > maxWidthPx && line.length > 0) {
        lines.push(line);
        line = ch;
        lineW = chW;
      } else {
        line += ch;
        lineW += chW;
      }
    }
    if (line || lines.length === 0) lines.push(line);
  }
  return lines;
}

export function buildStandaloneSvg(
  doc: MindMapDocument,
  layout: MindMapLayoutResult,
  assetDataUrls: Map<string, string>,
  theme: ResolvedTheme
): { svg: string; width: number; height: number } {
  const p = PALETTE[theme];
  const pad = 56;
  const minX = layout.bounds.minX - pad;
  const minY = layout.bounds.minY - pad;
  const width = Math.max(320, Math.ceil(layout.bounds.width + pad * 2));
  const height = Math.max(240, Math.ceil(layout.bounds.height + pad * 2 + 28));

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${width}" height="${height}" font-family="'Noto Sans SC','PingFang SC','Microsoft YaHei UI',system-ui,sans-serif">`
  );
  parts.push(`<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="${p.canvas}" />`);

  // Edges
  for (const edge of layout.edges) {
    const strokeW = edge.depth === 1 ? 2 : 1.5;
    parts.push(
      `<path d="${edge.path}" fill="none" stroke="${p.connector}" stroke-width="${strokeW}" stroke-linecap="round" />`
    );
  }

  // Nodes
  for (const item of layout.nodes) {
    const isRoot = item.depth === 0;
    const isL1 = item.depth === 1;
    const fill = isRoot ? p.rootFill : isL1 ? p.card : p.card;
    const stroke = isRoot ? p.rootStroke : p.border;
    const strokeW = isRoot ? 2 : 1;
    const radius = isRoot ? 12 : 9;

    parts.push(
      `<rect x="${item.x}" y="${item.y}" width="${item.width}" height="${item.height}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" />`
    );

    const fontSize = isRoot ? 16 : isL1 ? 14 : 13;
    const fontWeight = isRoot ? 600 : isL1 ? 500 : 400;
    const padX = isRoot ? 18 : 14;
    const prefixW =
      (item.node.todo ? 18 : 0) +
      (item.node.priority ? 27 : 0) +
      (item.node.progress !== undefined ? 17 : 0);
    const innerW = Math.max(40, item.width - padX * 2 - prefixW);
    const lines = wrapText(item.node.text || '（空节点）', innerW, fontSize);
    const lineHeight = isRoot ? 24 : 20;

    let cursorY = item.y + (isRoot ? 12 : 9) + fontSize;
    let inlineX = item.x + padX;
    if (item.node.todo) {
      const boxY = cursorY - fontSize + 3;
      const boxFill = item.node.todo === 'done' ? p.accent : 'none';
      parts.push(
        `<rect x="${inlineX}" y="${boxY}" width="12" height="12" rx="3" fill="${boxFill}" stroke="${p.accent}" stroke-width="1.5" />`
      );
      if (item.node.todo === 'done') {
        parts.push(
          `<path d="M ${inlineX + 3} ${boxY + 6} L ${inlineX + 5.3} ${boxY + 8.5} L ${inlineX + 9.2} ${boxY + 3.8}" fill="none" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />`
        );
      }
      inlineX += 18;
    }

    if (item.node.priority) {
      const pColors: Record<1 | 2 | 3, { bg: string; fg: string }> = {
        1: { bg: theme === 'dark' ? '#33201E' : '#F8EBE9', fg: theme === 'dark' ? '#D96B62' : '#B43C32' },
        2: { bg: theme === 'dark' ? '#2F281B' : '#F6EFE0', fg: theme === 'dark' ? '#D4A652' : '#9A742B' },
        3: { bg: p.tagBg, fg: p.tagText },
      };
      const pc = pColors[item.node.priority];
      const py = cursorY - fontSize + 2;
      parts.push(`<rect x="${inlineX}" y="${py}" width="22" height="14" rx="4" fill="${pc.bg}" />`);
      parts.push(
        `<text x="${inlineX + 11}" y="${py + 10.5}" text-anchor="middle" font-size="9.5" font-weight="600" fill="${pc.fg}">P${item.node.priority}</text>`
      );
      inlineX += 27;
    }

    if (item.node.progress !== undefined) {
      const r = 5;
      const cx = inlineX + 6;
      const cy = cursorY - fontSize + 9;
      const circ = 2 * Math.PI * r;
      const dashOffset = circ * (1 - item.node.progress / 100);
      parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${p.border}" stroke-width="2" />`);
      if (item.node.progress > 0) {
        parts.push(
          `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${p.accent}" stroke-width="2" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" stroke-linecap="round" />`
        );
      }
      inlineX += 17;
    }

    const textStartX = inlineX;
    for (const line of lines) {
      const textDec = item.node.todo === 'done' ? ' text-decoration="line-through"' : '';
      const textFill = item.node.todo === 'done' ? p.inkSecondary : p.ink;
      parts.push(
        `<text x="${textStartX}" y="${cursorY}" font-size="${fontSize}" font-weight="${fontWeight}" fill="${textFill}"${textDec}>${escapeXml(line)}</text>`
      );
      cursorY += lineHeight;
    }

    if (item.node.tags && item.node.tags.length > 0) {
      let tagX = item.x + padX;
      const tagY = cursorY - 6;
      for (const tag of item.node.tags.slice(0, 4)) {
        const tagLabel = `#${tag}`;
        const tagW = Math.max(32, tagLabel.length * 10 + 12);
        if (tagX + tagW > item.x + item.width - 8) break;
        parts.push(
          `<rect x="${tagX}" y="${tagY}" width="${tagW}" height="18" rx="9" fill="${p.tagBg}" />`
        );
        parts.push(
          `<text x="${tagX + 6}" y="${tagY + 12.5}" font-size="10.5" fill="${p.tagText}">${escapeXml(tagLabel)}</text>`
        );
        tagX += tagW + 5;
      }
      cursorY += 20;
    }

    if (item.node.images && item.node.images.length > 0) {
      const img = item.node.images[0];
      const dataUrl = assetDataUrls.get(img.hash);
      if (dataUrl) {
        const maxW = item.width - padX * 2;
        const imgH = Math.min(96, Math.round((img.height / Math.max(1, img.width)) * maxW));
        parts.push(
          `<image href="${dataUrl}" x="${item.x + padX}" y="${cursorY - 2}" width="${maxW}" height="${Math.max(40, imgH)}" preserveAspectRatio="xMidYMid meet" />`
        );
      }
    }
  }

  // Subtle watermark
  parts.push(
    `<text x="${minX + width - 20}" y="${minY + height - 12}" text-anchor="end" font-size="11" fill="${p.inkSecondary}" opacity="0.6">${escapeXml(doc.title)} · 墨纲 InkTree</text>`
  );
  parts.push('</svg>');

  return { svg: parts.join(''), width, height };
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function saveOrShareFile(blob: Blob, filename: string): Promise<boolean> {
  const isMobileTouch =
    typeof navigator !== 'undefined' &&
    (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.maxTouchPoints > 1 && typeof window !== 'undefined' && window.innerWidth < 1024));

  if (
    isMobileTouch &&
    typeof File !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    typeof navigator.share === 'function'
  ) {
    try {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return true;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return false;
      }
      // Fall through to standard download fallback
    }
  }

  triggerDownload(blob, filename);
  return true;
}

export async function exportSvgAsPng(
  svgString: string,
  width: number,
  height: number,
  filename: string
): Promise<boolean> {
  const scale = Math.min(2, 4096 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建导出画布');

  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('SVG 渲染 PNG 失败'));
      el.src = url;
    });
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png')
    );
    if (!pngBlob) throw new Error('生成 PNG 文件失败');
    return await saveOrShareFile(pngBlob, filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function sanitizeFilename(name: string): string {
  const cleaned = (name || 'inktree').replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').trim();
  return cleaned || 'inktree';
}
