import type { MindMapDocument, MindNode } from '../types/document';
import { createNode, generateId } from './treeOps';
import { sanitizeSafeUrl } from './urlSafety';

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/\r\n|\r|\n/g, '&#10;');
}

function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function nodeToOutlineXml(node: MindNode, depth: number): string {
  const indent = '  '.repeat(depth);
  const attrs: string[] = [`text="${escapeXmlAttr(node.text || '')}"`];
  if (node.note?.trim()) {
    attrs.push(`_note="${escapeXmlAttr(node.note)}"`);
  }
  const safeUrl = node.link?.url ? sanitizeSafeUrl(node.link.url) : null;
  if (safeUrl) {
    attrs.push(`url="${escapeXmlAttr(safeUrl)}"`);
  }
  if (node.children.length === 0) {
    return `${indent}<outline ${attrs.join(' ')} />`;
  }
  const childrenXml = node.children.map((c) => nodeToOutlineXml(c, depth + 1)).join('\n');
  return `${indent}<outline ${attrs.join(' ')}>\n${childrenXml}\n${indent}</outline>`;
}

export function exportToOpml(doc: MindMapDocument): string {
  const title = doc.title || doc.root.text || '未命名导图';
  const bodyContent = nodeToOutlineXml(doc.root, 2);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${escapeXmlText(title)}</title>`,
    '  </head>',
    '  <body>',
    bodyContent,
    '  </body>',
    '</opml>',
    '',
  ].join('\n');
}

function outlineElementToNode(el: Element, isRoot = false): MindNode {
  const text = el.getAttribute('text') ?? el.getAttribute('title') ?? '';
  const node = createNode(text, isRoot ? generateId('root') : undefined);

  const note = el.getAttribute('_note') ?? el.getAttribute('note');
  if (note && note.trim()) {
    node.note = note;
  }

  const rawUrl = el.getAttribute('url') ?? el.getAttribute('htmlUrl');
  if (rawUrl) {
    const safeUrl = sanitizeSafeUrl(rawUrl);
    if (safeUrl) {
      node.link = { url: safeUrl };
    }
  }

  const childOutlines: Element[] = [];
  for (let i = 0; i < el.children.length; i++) {
    const child = el.children[i];
    if ((child.localName || child.tagName).toLowerCase() === 'outline') {
      childOutlines.push(child);
    }
  }
  node.children = childOutlines.map((c) => outlineElementToNode(c, false));
  return node;
}

export function importFromOpml(
  xmlText: string,
  fallbackTitle = '导入的 OPML 导图'
): MindMapDocument {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');

  const parseError = doc.getElementsByTagName('parsererror')[0];
  if (parseError) {
    throw new Error('OPML 文件格式无效，无法解析 XML');
  }

  const headTitle = doc.querySelector('head > title')?.textContent?.trim();
  const body = doc.querySelector('body');
  if (!body) {
    throw new Error('OPML 文件缺少 <body> 内容');
  }

  const topOutlines: Element[] = [];
  for (let i = 0; i < body.children.length; i++) {
    const child = body.children[i];
    if ((child.localName || child.tagName).toLowerCase() === 'outline') {
      topOutlines.push(child);
    }
  }

  if (topOutlines.length === 0) {
    throw new Error('OPML 文件中未找到任何节点内容');
  }

  const now = Date.now();
  let root: MindNode;
  if (topOutlines.length === 1) {
    root = outlineElementToNode(topOutlines[0], true);
    if (!root.text.trim()) {
      root.text = headTitle || fallbackTitle;
    }
  } else {
    root = createNode(headTitle || fallbackTitle, generateId('root'));
    root.children = topOutlines.map((el) => outlineElementToNode(el, false));
  }

  return {
    id: generateId('doc'),
    schemaVersion: 1,
    title: root.text || headTitle || fallbackTitle,
    folderId: null,
    pinned: false,
    layout: 'mind-both',
    root,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}
