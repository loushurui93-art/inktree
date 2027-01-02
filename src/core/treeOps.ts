import type { MindMapDocument, MindNode, NodeImageRef } from '../types/document';

let fallbackCounter = 0;

export function generateId(prefix = 'n'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  fallbackCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${fallbackCounter.toString(36)}`;
}

export function createNode(text = '', id?: string): MindNode {
  return {
    id: id ?? generateId('n'),
    text,
    children: [],
  };
}

export function cloneNodeWithFreshIds(node: MindNode, isRoot = false): MindNode {
  return {
    id: generateId(isRoot ? 'root' : 'n'),
    text: node.text,
    ...(node.note !== undefined ? { note: node.note } : {}),
    ...(node.link ? { link: { ...node.link } } : {}),
    ...(node.tags ? { tags: [...node.tags] } : {}),
    ...(node.todo ? { todo: node.todo } : {}),
    ...(node.progress !== undefined ? { progress: node.progress } : {}),
    ...(node.priority ? { priority: node.priority } : {}),
    ...(node.images ? { images: node.images.map((img) => ({ ...img })) } : {}),
    ...(node.collapsed ? { collapsed: true } : {}),
    children: node.children.map((child) => cloneNodeWithFreshIds(child, false)),
  };
}

export function createDocument(title = '未命名导图', folderId: string | null = null): MindMapDocument {
  const now = Date.now();
  return {
    id: generateId('doc'),
    schemaVersion: 1,
    title,
    folderId,
    pinned: false,
    layout: 'mind-both',
    root: {
      id: generateId('root'),
      text: title,
      children: [createNode('核心想法')],
    },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

export function findNode(root: MindNode, id: string): MindNode | null {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export function findNodePath(root: MindNode, id: string): MindNode[] {
  if (root.id === id) return [root];
  for (const child of root.children) {
    const subPath = findNodePath(child, id);
    if (subPath.length > 0) return [root, ...subPath];
  }
  return [];
}

export function findParent(
  root: MindNode,
  id: string
): { parent: MindNode; index: number } | null {
  for (let i = 0; i < root.children.length; i++) {
    const child = root.children[i];
    if (child.id === id) return { parent: root, index: i };
    const found = findParent(child, id);
    if (found) return found;
  }
  return null;
}

export function isDescendant(root: MindNode, ancestorId: string, candidateId: string): boolean {
  const ancestor = findNode(root, ancestorId);
  if (!ancestor) return false;
  return findNode(ancestor, candidateId) !== null;
}

export function updateNode(
  root: MindNode,
  id: string,
  updater: (node: MindNode) => MindNode
): MindNode {
  if (root.id === id) {
    return updater(root);
  }
  let changed = false;
  const nextChildren = root.children.map((child) => {
    const updated = updateNode(child, id, updater);
    if (updated !== child) changed = true;
    return updated;
  });
  return changed ? { ...root, children: nextChildren } : root;
}

export function insertSiblingAfter(
  root: MindNode,
  targetId: string,
  text = ''
): { root: MindNode; newNodeId: string } {
  const newNode = createNode(text);
  if (targetId === root.id) {
    return {
      root: {
        ...root,
        collapsed: false,
        children: [newNode, ...root.children],
      },
      newNodeId: newNode.id,
    };
  }
  const parentInfo = findParent(root, targetId);
  if (!parentInfo) return { root, newNodeId: targetId };

  const nextRoot = updateNode(root, parentInfo.parent.id, (parent) => {
    const nextChildren = [...parent.children];
    nextChildren.splice(parentInfo.index + 1, 0, newNode);
    return { ...parent, children: nextChildren };
  });
  return { root: nextRoot, newNodeId: newNode.id };
}

export function insertChild(
  root: MindNode,
  parentId: string,
  text = '',
  index?: number
): { root: MindNode; newNodeId: string } {
  const target = findNode(root, parentId);
  if (!target) return { root, newNodeId: parentId };
  const newNode = createNode(text);
  const nextRoot = updateNode(root, parentId, (parent) => {
    const nextChildren = [...parent.children];
    const insertAt =
      typeof index === 'number'
        ? Math.max(0, Math.min(index, nextChildren.length))
        : nextChildren.length;
    nextChildren.splice(insertAt, 0, newNode);
    return { ...parent, collapsed: false, children: nextChildren };
  });
  return { root: nextRoot, newNodeId: newNode.id };
}

function removeSubtree(root: MindNode, targetId: string): { root: MindNode; removed: MindNode | null } {
  let removed: MindNode | null = null;
  const walk = (node: MindNode): MindNode => {
    const idx = node.children.findIndex((c) => c.id === targetId);
    if (idx !== -1) {
      removed = node.children[idx];
      return {
        ...node,
        children: node.children.filter((_, i) => i !== idx),
      };
    }
    let changed = false;
    const nextChildren = node.children.map((child) => {
      const next = walk(child);
      if (next !== child) changed = true;
      return next;
    });
    return changed ? { ...node, children: nextChildren } : node;
  };
  const nextRoot = walk(root);
  return { root: nextRoot, removed };
}

export function deleteNode(
  root: MindNode,
  targetId: string
): { root: MindNode; nextFocusId: string } {
  if (targetId === root.id) {
    return { root, nextFocusId: root.id };
  }
  const visible = flattenVisibleNodes(root);
  const visibleIdx = visible.findIndex((item) => item.node.id === targetId);
  const parentInfo = findParent(root, targetId);
  const { root: nextRoot, removed } = removeSubtree(root, targetId);
  if (!removed) return { root, nextFocusId: targetId };

  let nextFocusId = parentInfo?.parent.id ?? root.id;
  if (visibleIdx > 0) {
    const candidate = visible[visibleIdx - 1].node.id;
    if (findNode(nextRoot, candidate)) {
      nextFocusId = candidate;
    }
  } else if (visibleIdx === 0 && visible.length > 1) {
    const candidate = visible[1].node.id;
    if (findNode(nextRoot, candidate)) {
      nextFocusId = candidate;
    }
  }
  return { root: nextRoot, nextFocusId };
}

export function indentNode(root: MindNode, targetId: string): MindNode {
  if (targetId === root.id) return root;
  const parentInfo = findParent(root, targetId);
  if (!parentInfo || parentInfo.index === 0) return root;
  const prevSibling = parentInfo.parent.children[parentInfo.index - 1];
  const { root: stripped, removed } = removeSubtree(root, targetId);
  if (!removed) return root;
  return updateNode(stripped, prevSibling.id, (sibling) => ({
    ...sibling,
    collapsed: false,
    children: [...sibling.children, removed],
  }));
}

export function outdentNode(root: MindNode, targetId: string): MindNode {
  if (targetId === root.id) return root;
  const parentInfo = findParent(root, targetId);
  if (!parentInfo || parentInfo.parent.id === root.id) return root;
  const grandParentInfo = findParent(root, parentInfo.parent.id);
  if (!grandParentInfo) return root;

  const { root: stripped, removed } = removeSubtree(root, targetId);
  if (!removed) return root;
  return updateNode(stripped, grandParentInfo.parent.id, (gp) => {
    const nextChildren = [...gp.children];
    nextChildren.splice(grandParentInfo.index + 1, 0, removed);
    return { ...gp, children: nextChildren };
  });
}

export function moveNodeUp(root: MindNode, targetId: string): MindNode {
  if (targetId === root.id) return root;
  const parentInfo = findParent(root, targetId);
  if (!parentInfo || parentInfo.index === 0) return root;
  return updateNode(root, parentInfo.parent.id, (parent) => {
    const next = [...parent.children];
    const i = parentInfo.index;
    [next[i - 1], next[i]] = [next[i], next[i - 1]];
    return { ...parent, children: next };
  });
}

export function moveNodeDown(root: MindNode, targetId: string): MindNode {
  if (targetId === root.id) return root;
  const parentInfo = findParent(root, targetId);
  if (!parentInfo || parentInfo.index >= parentInfo.parent.children.length - 1) return root;
  return updateNode(root, parentInfo.parent.id, (parent) => {
    const next = [...parent.children];
    const i = parentInfo.index;
    [next[i], next[i + 1]] = [next[i + 1], next[i]];
    return { ...parent, children: next };
  });
}

export function reparentNode(
  root: MindNode,
  sourceId: string,
  targetParentId: string,
  insertIndex?: number
): MindNode {
  if (sourceId === root.id) return root;
  if (sourceId === targetParentId) return root;
  if (isDescendant(root, sourceId, targetParentId)) return root;

  const sourceParentInfo = findParent(root, sourceId);
  if (!sourceParentInfo) return root;
  if (!findNode(root, targetParentId)) return root;

  let adjustedIndex = insertIndex;
  if (
    sourceParentInfo.parent.id === targetParentId &&
    typeof adjustedIndex === 'number' &&
    sourceParentInfo.index < adjustedIndex
  ) {
    adjustedIndex -= 1;
  }

  const { root: stripped, removed } = removeSubtree(root, sourceId);
  if (!removed) return root;

  return updateNode(stripped, targetParentId, (target) => {
    const nextChildren = [...target.children];
    const idx =
      typeof adjustedIndex === 'number'
        ? Math.max(0, Math.min(adjustedIndex, nextChildren.length))
        : nextChildren.length;
    nextChildren.splice(idx, 0, removed);
    return { ...target, collapsed: false, children: nextChildren };
  });
}

export function toggleCollapse(root: MindNode, id: string): MindNode {
  return updateNode(root, id, (node) =>
    node.children.length === 0 ? node : { ...node, collapsed: !node.collapsed }
  );
}

export function setAllCollapsed(root: MindNode, collapsed: boolean): MindNode {
  const walk = (node: MindNode, isRoot: boolean): MindNode => ({
    ...node,
    collapsed: isRoot ? false : node.children.length > 0 ? collapsed : false,
    children: node.children.map((c) => walk(c, false)),
  });
  return walk(root, true);
}

export function countDescendants(node: MindNode): number {
  let count = 0;
  for (const child of node.children) {
    count += 1 + countDescendants(child);
  }
  return count;
}

export function countAllNodes(root: MindNode): number {
  return 1 + countDescendants(root);
}

export interface FlattenedOutlineNode {
  node: MindNode;
  depth: number;
  parentId: string | null;
  hasChildren: boolean;
}

export function flattenVisibleNodes(
  root: MindNode,
  focusRootId?: string | null
): FlattenedOutlineNode[] {
  const startNode = focusRootId ? findNode(root, focusRootId) ?? root : root;
  const result: FlattenedOutlineNode[] = [];
  const walk = (node: MindNode, depth: number, parentId: string | null) => {
    result.push({
      node,
      depth,
      parentId,
      hasChildren: node.children.length > 0,
    });
    if (node.collapsed) return;
    for (const child of node.children) {
      walk(child, depth + 1, node.id);
    }
  };
  walk(startNode, 0, null);
  return result;
}

export function collectAssetHashes(root: MindNode): Set<string> {
  const hashes = new Set<string>();
  const walk = (node: MindNode) => {
    if (node.images) {
      for (const img of node.images) {
        if (img.hash) hashes.add(img.hash);
      }
    }
    for (const child of node.children) walk(child);
  };
  walk(root);
  return hashes;
}

export function collectAssetRefs(root: MindNode): NodeImageRef[] {
  const byHash = new Map<string, NodeImageRef>();
  const walk = (node: MindNode) => {
    if (node.images) {
      for (const img of node.images) {
        if (img.hash && !byHash.has(img.hash)) {
          byHash.set(img.hash, img);
        }
      }
    }
    for (const child of node.children) walk(child);
  };
  walk(root);
  return Array.from(byHash.values());
}

export function searchDocumentMatch(doc: MindMapDocument, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (doc.title.toLowerCase().includes(q)) return true;
  const walk = (node: MindNode): boolean => {
    if (node.text.toLowerCase().includes(q)) return true;
    if (node.note && node.note.toLowerCase().includes(q)) return true;
    if (node.tags && node.tags.some((t) => t.toLowerCase().includes(q))) return true;
    if (node.link?.label && node.link.label.toLowerCase().includes(q)) return true;
    return node.children.some(walk);
  };
  return walk(doc.root);
}

export function findMatchingNodeIds(root: MindNode, query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matches: string[] = [];
  const walk = (node: MindNode) => {
    const hit =
      node.text.toLowerCase().includes(q) ||
      Boolean(node.note && node.note.toLowerCase().includes(q)) ||
      Boolean(node.tags && node.tags.some((t) => t.toLowerCase().includes(q))) ||
      Boolean(node.link?.label && node.link.label.toLowerCase().includes(q));
    if (hit) matches.push(node.id);
    for (const child of node.children) walk(child);
  };
  walk(root);
  return matches;
}

export interface NodeDiffSummary {
  added: string[];
  modified: string[];
  removed: string[];
}

export function diffMindTrees(
  remoteRoot: MindNode | null,
  localRoot: MindNode
): NodeDiffSummary {
  const flattenMap = (root: MindNode): Map<string, MindNode> => {
    const map = new Map<string, MindNode>();
    const walk = (n: MindNode) => {
      map.set(n.id, n);
      for (const c of n.children) walk(c);
    };
    walk(root);
    return map;
  };

  const localMap = flattenMap(localRoot);
  if (!remoteRoot) {
    return {
      added: Array.from(localMap.values()).map((n) => n.text || '（空节点）'),
      modified: [],
      removed: [],
    };
  }
  const remoteMap = flattenMap(remoteRoot);
  const added: string[] = [];
  const modified: string[] = [];
  const removed: string[] = [];

  for (const [id, lNode] of localMap.entries()) {
    const rNode = remoteMap.get(id);
    if (!rNode) {
      added.push(lNode.text || '（空节点）');
      continue;
    }
    const sig = (n: MindNode) =>
      JSON.stringify({
        text: n.text,
        note: n.note ?? '',
        todo: n.todo ?? '',
        progress: n.progress ?? null,
        priority: n.priority ?? null,
        tags: n.tags ?? [],
        link: n.link ?? null,
        images: n.images?.map((i) => i.hash) ?? [],
      });
    if (sig(lNode) !== sig(rNode)) {
      modified.push(lNode.text || rNode.text || '（空节点）');
    }
  }

  for (const [id, rNode] of remoteMap.entries()) {
    if (!localMap.has(id)) {
      removed.push(rNode.text || '（空节点）');
    }
  }

  return { added, modified, removed };
}

export function collectDocumentTags(root: MindNode): string[] {
  const tags = new Set<string>();
  const walk = (node: MindNode) => {
    if (node.tags) {
      for (const t of node.tags) {
        if (t.trim()) tags.add(t.trim());
      }
    }
    for (const c of node.children) walk(c);
  };
  walk(root);
  return Array.from(tags);
}

export function hasAnyTodo(root: MindNode): boolean {
  if (root.todo) return true;
  return root.children.some(hasAnyTodo);
}

export function flattenFilteredNodes(
  root: MindNode,
  focusRootId: string | null | undefined,
  filter: { onlyOpenTodo?: boolean; tag?: string | null }
): FlattenedOutlineNode[] {
  const onlyOpenTodo = Boolean(filter.onlyOpenTodo);
  const tag = filter.tag?.trim() || null;
  if (!onlyOpenTodo && !tag) {
    return flattenVisibleNodes(root, focusRootId);
  }

  const startNode = focusRootId ? findNode(root, focusRootId) ?? root : root;
  const matches = (node: MindNode): boolean => {
    if (onlyOpenTodo && node.todo !== 'open') return false;
    if (tag && !(node.tags && node.tags.includes(tag))) return false;
    return true;
  };

  const result: FlattenedOutlineNode[] = [];
  const keepIds = new Set<string>();
  const mark = (node: MindNode, isStart: boolean): boolean => {
    let descendantHit = false;
    for (const c of node.children) {
      if (mark(c, false)) descendantHit = true;
    }
    const selfHit = matches(node);
    if (isStart || selfHit || descendantHit) {
      keepIds.add(node.id);
      return true;
    }
    return false;
  };
  mark(startNode, true);

  const collect = (node: MindNode, depth: number, parentId: string | null) => {
    if (!keepIds.has(node.id)) return;
    result.push({
      node,
      depth,
      parentId,
      hasChildren: node.children.length > 0,
    });
    for (const child of node.children) {
      collect(child, depth + 1, node.id);
    }
  };
  collect(startNode, 0, null);
  return result;
}
