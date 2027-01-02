import type { Folder, MindMapDocument, MindNode, PriorityLevel, ProgressValue } from '../types/document';
import { createNode, generateId } from './treeOps';
import { sanitizeSafeUrl } from './urlSafety';

function formatNodeLine(node: MindNode): string {
  const parts: string[] = [];
  if (node.todo === 'open') parts.push('[ ]');
  if (node.todo === 'done') parts.push('[x]');
  if (node.priority) parts.push(`[P${node.priority}]`);
  if (node.progress !== undefined) parts.push(`[${node.progress}%]`);

  let text = node.text || '（空节点）';
  if (node.link?.url) {
    const label = node.link.label?.trim() || text;
    text = `[${label}](${node.link.url})`;
  }
  parts.push(text);

  if (node.tags && node.tags.length > 0) {
    parts.push(...node.tags.map((t) => `#${t}`));
  }
  return parts.join(' ');
}

export function exportToMarkdown(doc: MindMapDocument): string {
  const lines: string[] = [`# ${doc.title || doc.root.text || '未命名导图'}`];

  if (doc.root.note?.trim()) {
    for (const nLine of doc.root.note.trim().split('\n')) {
      lines.push(`> ${nLine}`);
    }
  }

  const walk = (node: MindNode, depth: number) => {
    const indent = '  '.repeat(depth);
    lines.push(`${indent}- ${formatNodeLine(node)}`);
    if (node.note?.trim()) {
      for (const nLine of node.note.trim().split('\n')) {
        lines.push(`${indent}  > ${nLine}`);
      }
    }
    for (const child of node.children) {
      walk(child, depth + 1);
    }
  };

  for (const child of doc.root.children) {
    walk(child, 0);
  }
  return lines.join('\n') + '\n';
}

function parseNodeContent(raw: string): Partial<MindNode> {
  let rest = raw.trim();
  const patch: Partial<MindNode> = {};

  // Todo checkbox
  if (/^\[x\]\s+/i.test(rest)) {
    patch.todo = 'done';
    rest = rest.replace(/^\[x\]\s+/i, '');
  } else if (/^\[\s\]\s+/.test(rest)) {
    patch.todo = 'open';
    rest = rest.replace(/^\[\s\]\s+/, '');
  }

  // Priority [P1]..[P3]
  const pMatch = rest.match(/^\[P([123])\]\s+/i);
  if (pMatch) {
    patch.priority = Number(pMatch[1]) as PriorityLevel;
    rest = rest.slice(pMatch[0].length);
  }

  // Progress [0%]..[100%]
  const progMatch = rest.match(/^\[(0|25|50|75|100)%\]\s+/);
  if (progMatch) {
    patch.progress = Number(progMatch[1]) as ProgressValue;
    rest = rest.slice(progMatch[0].length);
  }

  // Trailing #tags
  const tags: string[] = [];
  rest = rest.replace(/\s+#([^\s#]+)(?=$|\s+#)/g, (_, tag: string) => {
    tags.push(tag);
    return '';
  });
  if (tags.length > 0) {
    patch.tags = tags;
  }

  // Markdown link [label](url)
  const linkMatch = rest.match(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/);
  if (linkMatch) {
    const safeUrl = sanitizeSafeUrl(linkMatch[2]);
    if (safeUrl) {
      patch.link = { label: linkMatch[1], url: safeUrl };
    }
    rest = rest.replace(linkMatch[0], linkMatch[1]);
  }

  patch.text = rest.trim();
  return patch;
}

export function importFromMarkdown(markdown: string, fallbackTitle = '导入的导图'): MindMapDocument {
  const rawLines = markdown.replace(/\r\n/g, '\n').split('\n');
  const now = Date.now();
  const root = createNode(fallbackTitle, generateId('root'));
  let title = fallbackTitle;
  let hasTitle = false;

  // Stack stores { level, node }; level 0 is root
  const stack: Array<{ level: number; node: MindNode }> = [{ level: 0, node: root }];
  let currentNode: MindNode = root;
  let lastHeadingLevel = 0;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Note blockquote attached to current node
    if (/^>\s?/.test(trimmed)) {
      const noteText = trimmed.replace(/^>\s?/, '');
      currentNode.note = currentNode.note ? `${currentNode.note}\n${noteText}` : noteText;
      continue;
    }

    // Headings
    const headingMatch = rawLine.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const hLevel = headingMatch[1].length;
      const content = headingMatch[2].trim();
      if (hLevel === 1 && !hasTitle) {
        title = content || fallbackTitle;
        root.text = title;
        hasTitle = true;
        lastHeadingLevel = 1;
        stack.length = 1;
        currentNode = root;
        continue;
      }
      const level = Math.max(1, hLevel - (hasTitle ? 1 : 0));
      const newNode = createNode(content);
      while (stack.length > 1 && stack[stack.length - 1].level >= level) {
        stack.pop();
      }
      stack[stack.length - 1].node.children.push(newNode);
      stack.push({ level, node: newNode });
      currentNode = newNode;
      lastHeadingLevel = hLevel;
      continue;
    }

    // Bullet / numbered list
    const listMatch = rawLine.match(/^(\s*)(?:[-*+]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      const indentRaw = listMatch[1].replace(/\t/g, '  ');
      const indentDepth = Math.floor(indentRaw.length / 2);
      const baseLevel = lastHeadingLevel > 1 ? lastHeadingLevel : 1;
      const level = baseLevel + indentDepth;
      const parsed = parseNodeContent(listMatch[2]);
      const newNode = createNode(parsed.text || '');
      if (parsed.todo) newNode.todo = parsed.todo;
      if (parsed.priority) newNode.priority = parsed.priority;
      if (parsed.progress !== undefined) newNode.progress = parsed.progress;
      if (parsed.tags) newNode.tags = parsed.tags;
      if (parsed.link) newNode.link = parsed.link;

      while (stack.length > 1 && stack[stack.length - 1].level >= level) {
        stack.pop();
      }
      stack[stack.length - 1].node.children.push(newNode);
      stack.push({ level, node: newNode });
      currentNode = newNode;
      continue;
    }

    // Standalone paragraph -> append as child of root or note if currentNode exists
    if (!hasTitle && root.children.length === 0) {
      title = trimmed.slice(0, 60);
      root.text = title;
      hasTitle = true;
    } else {
      const pNode = createNode(trimmed);
      stack[stack.length - 1].node.children.push(pNode);
      currentNode = pNode;
    }
  }

  return {
    id: generateId('doc'),
    schemaVersion: 1,
    title,
    folderId: null,
    pinned: false,
    layout: 'mind-both',
    root,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

export function exportToJson(doc: MindMapDocument): string {
  return JSON.stringify(doc, null, 2);
}

export function importFromJson(raw: string): MindMapDocument {
  const parsed = JSON.parse(raw) as Partial<MindMapDocument>;
  if (!parsed || typeof parsed !== 'object' || !parsed.root || typeof parsed.root !== 'object') {
    throw new Error('JSON 文件格式不正确：缺少有效的 root 节点');
  }
  const now = Date.now();
  return {
    id: typeof parsed.id === 'string' && parsed.id ? parsed.id : generateId('doc'),
    schemaVersion: 1,
    title: typeof parsed.title === 'string' && parsed.title ? parsed.title : parsed.root.text || '导入的导图',
    folderId: parsed.folderId ?? null,
    pinned: Boolean(parsed.pinned),
    layout:
      parsed.layout === 'logic-right' || parsed.layout === 'mind-both' || parsed.layout === 'tree-down'
        ? parsed.layout
        : 'mind-both',
    root: normalizeNode(parsed.root),
    createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : now,
    updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : now,
    deletedAt: typeof parsed.deletedAt === 'number' ? parsed.deletedAt : null,
  };
}

function normalizeNode(node: Partial<MindNode>): MindNode {
  const safeUrl = node.link?.url ? sanitizeSafeUrl(String(node.link.url)) : null;
  return {
    id: typeof node.id === 'string' && node.id ? node.id : generateId('n'),
    text: typeof node.text === 'string' ? node.text : '',
    ...(node.note ? { note: String(node.note) } : {}),
    ...(safeUrl ? { link: { url: safeUrl, label: node.link?.label ? String(node.link.label) : undefined } } : {}),
    ...(Array.isArray(node.tags) && node.tags.length > 0 ? { tags: node.tags.map(String) } : {}),
    ...(node.todo === 'open' || node.todo === 'done' ? { todo: node.todo } : {}),
    ...(typeof node.progress === 'number' ? { progress: node.progress as ProgressValue } : {}),
    ...(node.priority === 1 || node.priority === 2 || node.priority === 3
      ? { priority: node.priority }
      : {}),
    ...(Array.isArray(node.images) && node.images.length > 0 ? { images: node.images } : {}),
    ...(node.collapsed ? { collapsed: true } : {}),
    children: Array.isArray(node.children) ? node.children.map(normalizeNode) : [],
  };
}

export interface EmbeddedBackupAsset {
  hash: string;
  mimeType: string;
  width: number;
  height: number;
  dataBase64: string;
}

export interface WorkspaceBackup {
  schema: 'inktree-workspace-backup';
  version: 1;
  exportedAt: number;
  folders: Folder[];
  documents: MindMapDocument[];
  assets?: EmbeddedBackupAsset[];
}

export function exportWorkspaceBackup(
  folders: Folder[],
  documents: MindMapDocument[],
  assets?: EmbeddedBackupAsset[]
): string {
  const payload: WorkspaceBackup = {
    schema: 'inktree-workspace-backup',
    version: 1,
    exportedAt: Date.now(),
    folders,
    documents,
    ...(assets && assets.length > 0 ? { assets } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

export function tryParseWorkspaceBackup(raw: string): WorkspaceBackup | null {
  try {
    const parsed = JSON.parse(raw) as Partial<WorkspaceBackup>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.schema !== 'inktree-workspace-backup' ||
      !Array.isArray(parsed.documents)
    ) {
      return null;
    }
    const now = Date.now();
    const folders: Folder[] = Array.isArray(parsed.folders)
      ? parsed.folders
          .filter((f): f is Folder => Boolean(f && typeof f === 'object' && typeof f.id === 'string'))
          .map((f) => ({
            id: f.id,
            name: typeof f.name === 'string' && f.name.trim() ? f.name : '未命名文件夹',
            createdAt: typeof f.createdAt === 'number' ? f.createdAt : now,
            updatedAt: typeof f.updatedAt === 'number' ? f.updatedAt : now,
            deletedAt: typeof f.deletedAt === 'number' ? f.deletedAt : null,
          }))
      : [];
    const documents: MindMapDocument[] = parsed.documents
      .filter((d) => Boolean(d && typeof d === 'object' && d.root && typeof d.root === 'object'))
      .map((d) => importFromJson(JSON.stringify(d)));
    const assets: EmbeddedBackupAsset[] = Array.isArray(parsed.assets)
      ? parsed.assets
          .filter(
            (a): a is EmbeddedBackupAsset =>
              Boolean(
                a &&
                  typeof a === 'object' &&
                  typeof a.hash === 'string' &&
                  a.hash &&
                  typeof a.dataBase64 === 'string' &&
                  a.dataBase64
              )
          )
          .map((a) => ({
            hash: a.hash,
            mimeType: typeof a.mimeType === 'string' && a.mimeType ? a.mimeType : 'image/webp',
            width: typeof a.width === 'number' && a.width > 0 ? a.width : 800,
            height: typeof a.height === 'number' && a.height > 0 ? a.height : 600,
            dataBase64: a.dataBase64,
          }))
      : [];
    return {
      schema: 'inktree-workspace-backup',
      version: 1,
      exportedAt: typeof parsed.exportedAt === 'number' ? parsed.exportedAt : now,
      folders,
      documents,
      ...(assets.length > 0 ? { assets } : {}),
    };
  } catch {
    return null;
  }
}
