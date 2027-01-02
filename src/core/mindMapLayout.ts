import type { MapLayout, MindNode } from '../types/document';
import { countDescendants, findNode, findParent } from './treeOps';

export interface NodeSize {
  width: number;
  height: number;
}

export interface LayoutNode {
  id: string;
  node: MindNode;
  depth: number;
  side: 'center' | 'left' | 'right' | 'down';
  x: number; // left
  y: number; // top
  width: number;
  height: number;
  hiddenCount: number;
  parentId: string | null;
}

export interface LayoutEdge {
  id: string;
  sourceId: string;
  targetId: string;
  path: string;
  depth: number;
}

export interface LayoutBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface MindMapLayoutResult {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  bounds: LayoutBounds;
}

const H_GAP = 56;
const H_GAP_ROOT = 72;
const V_GAP = 16;
const TREE_H_GAP = 24;
const TREE_V_GAP = 58;

export function estimateNodeSize(node: MindNode, depth: number): NodeSize {
  const text = node.text || ' ';
  let visualChars = 0;
  for (const ch of text) {
    visualChars += ch.charCodeAt(0) > 255 ? 1.85 : 1;
  }
  const fontSize = depth === 0 ? 17 : depth === 1 ? 14 : 13.5;
  const charW = fontSize * 0.6;
  const horizontalPad = depth === 0 ? 44 : 28;
  const extraPrefix =
    (node.todo ? 22 : 0) +
    (node.progress !== undefined ? 24 : 0) +
    (node.priority ? 34 : 0) +
    (node.link ? 20 : 0) +
    (node.note ? 18 : 0);

  const maxCardW = depth === 0 ? 280 : 252;
  const minCardW = depth === 0 ? 112 : 68;
  const rawW = visualChars * charW + horizontalPad + extraPrefix;
  const width = Math.max(minCardW, Math.min(maxCardW, Math.ceil(rawW)));

  const innerW = Math.max(40, width - horizontalPad - extraPrefix);
  const lines = Math.max(1, Math.ceil((visualChars * charW) / innerW));
  let height = (depth === 0 ? 24 : 16) + lines * (depth === 0 ? 25 : 21);

  if (node.tags && node.tags.length > 0) {
    height += 24;
  }
  if (node.images && node.images.length > 0) {
    const thumbH = Math.min(110, Math.round((node.images[0].height / Math.max(1, node.images[0].width)) * 140));
    height += Math.max(60, thumbH) + 10;
  }

  return { width, height: Math.ceil(height) };
}

function getSize(node: MindNode, depth: number, measured?: Map<string, NodeSize>): NodeSize {
  const m = measured?.get(node.id);
  if (m && m.width > 10 && m.height > 10) return m;
  return estimateNodeSize(node, depth);
}

function makeHorizontalBezier(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.abs(x2 - x1);
  const c = Math.max(24, dx * 0.48);
  const cx1 = x2 >= x1 ? x1 + c : x1 - c;
  const cx2 = x2 >= x1 ? x2 - c : x2 + c;
  return `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;
}

function makeVerticalBezier(x1: number, y1: number, x2: number, y2: number): string {
  const dy = Math.abs(y2 - y1);
  const c = Math.max(22, dy * 0.48);
  return `M ${x1} ${y1} C ${x1} ${y1 + c}, ${x2} ${y2 - c}, ${x2} ${y2}`;
}

function computeSubtreeHeight(
  node: MindNode,
  depth: number,
  measured?: Map<string, NodeSize>,
  cache = new Map<string, number>()
): number {
  const cached = cache.get(node.id);
  if (cached !== undefined) return cached;
  const self = getSize(node, depth, measured);
  if (node.collapsed || node.children.length === 0) {
    cache.set(node.id, self.height);
    return self.height;
  }
  let childrenTotal = 0;
  for (let i = 0; i < node.children.length; i++) {
    childrenTotal += computeSubtreeHeight(node.children[i], depth + 1, measured, cache);
    if (i > 0) childrenTotal += V_GAP;
  }
  const h = Math.max(self.height, childrenTotal);
  cache.set(node.id, h);
  return h;
}

function computeSubtreeWidth(
  node: MindNode,
  depth: number,
  measured?: Map<string, NodeSize>,
  cache = new Map<string, number>()
): number {
  const cached = cache.get(node.id);
  if (cached !== undefined) return cached;
  const self = getSize(node, depth, measured);
  if (node.collapsed || node.children.length === 0) {
    cache.set(node.id, self.width);
    return self.width;
  }
  let childrenTotal = 0;
  for (let i = 0; i < node.children.length; i++) {
    childrenTotal += computeSubtreeWidth(node.children[i], depth + 1, measured, cache);
    if (i > 0) childrenTotal += TREE_H_GAP;
  }
  const w = Math.max(self.width, childrenTotal);
  cache.set(node.id, w);
  return w;
}

function calcBounds(nodes: LayoutNode[]): LayoutBounds {
  if (nodes.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.width > maxX) maxX = n.x + n.width;
    if (n.y + n.height > maxY) maxY = n.y + n.height;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

export function computeMindMapLayout(
  root: MindNode,
  layout: MapLayout,
  measured?: Map<string, NodeSize>
): MindMapLayoutResult {
  const nodes: LayoutNode[] = [];
  const edges: LayoutEdge[] = [];

  if (layout === 'logic-right') {
    const hCache = new Map<string, number>();
    const placeRight = (
      node: MindNode,
      depth: number,
      x: number,
      centerY: number,
      parentId: string | null,
      parentAnchor?: { x: number; y: number }
    ) => {
      const sz = getSize(node, depth, measured);
      const topY = centerY - sz.height / 2;
      nodes.push({
        id: node.id,
        node,
        depth,
        side: depth === 0 ? 'center' : 'right',
        x,
        y: topY,
        width: sz.width,
        height: sz.height,
        hiddenCount: node.collapsed ? countDescendants(node) : 0,
        parentId,
      });
      if (parentId && parentAnchor) {
        edges.push({
          id: `${parentId}->${node.id}`,
          sourceId: parentId,
          targetId: node.id,
          path: makeHorizontalBezier(parentAnchor.x, parentAnchor.y, x, centerY),
          depth,
        });
      }
      if (node.collapsed || node.children.length === 0) return;

      const gap = depth === 0 ? H_GAP_ROOT : H_GAP;
      const childX = x + sz.width + gap;
      const childHeights = node.children.map((c) =>
        computeSubtreeHeight(c, depth + 1, measured, hCache)
      );
      const totalH =
        childHeights.reduce((sum, h) => sum + h, 0) + V_GAP * (node.children.length - 1);
      let cursorY = centerY - totalH / 2;
      const anchor = { x: x + sz.width, y: centerY };

      for (let i = 0; i < node.children.length; i++) {
        const ch = childHeights[i];
        placeRight(node.children[i], depth + 1, childX, cursorY + ch / 2, node.id, anchor);
        cursorY += ch + V_GAP;
      }
    };
    placeRight(root, 0, 0, 0, null);
    return { nodes, edges, bounds: calcBounds(nodes) };
  }

  if (layout === 'mind-both') {
    const hCache = new Map<string, number>();
    const rootSize = getSize(root, 0, measured);
    const rootX = -rootSize.width / 2;
    const rootY = -rootSize.height / 2;
    nodes.push({
      id: root.id,
      node: root,
      depth: 0,
      side: 'center',
      x: rootX,
      y: rootY,
      width: rootSize.width,
      height: rootSize.height,
      hiddenCount: root.collapsed ? countDescendants(root) : 0,
      parentId: null,
    });

    if (!root.collapsed && root.children.length > 0) {
      const rightChildren: MindNode[] = [];
      const leftChildren: MindNode[] = [];
      let rightH = 0;
      let leftH = 0;

      // Balanced distribution preserving visual order per side
      for (const child of root.children) {
        const ch = computeSubtreeHeight(child, 1, measured, hCache);
        if (rightChildren.length === 0 || rightH <= leftH) {
          rightChildren.push(child);
          rightH += ch + (rightChildren.length > 1 ? V_GAP : 0);
        } else {
          leftChildren.push(child);
          leftH += ch + (leftChildren.length > 1 ? V_GAP : 0);
        }
      }

      const placeBranch = (
        node: MindNode,
        depth: number,
        side: 'left' | 'right',
        nearX: number,
        centerY: number,
        parentId: string,
        parentAnchor: { x: number; y: number }
      ) => {
        const sz = getSize(node, depth, measured);
        const x = side === 'right' ? nearX : nearX - sz.width;
        const topY = centerY - sz.height / 2;
        nodes.push({
          id: node.id,
          node,
          depth,
          side,
          x,
          y: topY,
          width: sz.width,
          height: sz.height,
          hiddenCount: node.collapsed ? countDescendants(node) : 0,
          parentId,
        });
        const targetX = side === 'right' ? x : x + sz.width;
        edges.push({
          id: `${parentId}->${node.id}`,
          sourceId: parentId,
          targetId: node.id,
          path: makeHorizontalBezier(parentAnchor.x, parentAnchor.y, targetX, centerY),
          depth,
        });
        if (node.collapsed || node.children.length === 0) return;

        const childHeights = node.children.map((c) =>
          computeSubtreeHeight(c, depth + 1, measured, hCache)
        );
        const totalH =
          childHeights.reduce((sum, h) => sum + h, 0) + V_GAP * (node.children.length - 1);
        let cursorY = centerY - totalH / 2;
        const nextNearX = side === 'right' ? x + sz.width + H_GAP : x - H_GAP;
        const anchor = { x: side === 'right' ? x + sz.width : x, y: centerY };

        for (let i = 0; i < node.children.length; i++) {
          const ch = childHeights[i];
          placeBranch(
            node.children[i],
            depth + 1,
            side,
            nextNearX,
            cursorY + ch / 2,
            node.id,
            anchor
          );
          cursorY += ch + V_GAP;
        }
      };

      // Place right side
      if (rightChildren.length > 0) {
        const rHeights = rightChildren.map((c) => computeSubtreeHeight(c, 1, measured, hCache));
        const totalR = rHeights.reduce((s, h) => s + h, 0) + V_GAP * (rightChildren.length - 1);
        let cursorY = -totalR / 2;
        const rightAnchor = { x: rootX + rootSize.width, y: 0 };
        for (let i = 0; i < rightChildren.length; i++) {
          placeBranch(
            rightChildren[i],
            1,
            'right',
            rightAnchor.x + H_GAP_ROOT,
            cursorY + rHeights[i] / 2,
            root.id,
            rightAnchor
          );
          cursorY += rHeights[i] + V_GAP;
        }
      }

      // Place left side
      if (leftChildren.length > 0) {
        const lHeights = leftChildren.map((c) => computeSubtreeHeight(c, 1, measured, hCache));
        const totalL = lHeights.reduce((s, h) => s + h, 0) + V_GAP * (leftChildren.length - 1);
        let cursorY = -totalL / 2;
        const leftAnchor = { x: rootX, y: 0 };
        for (let i = 0; i < leftChildren.length; i++) {
          placeBranch(
            leftChildren[i],
            1,
            'left',
            leftAnchor.x - H_GAP_ROOT,
            cursorY + lHeights[i] / 2,
            root.id,
            leftAnchor
          );
          cursorY += lHeights[i] + V_GAP;
        }
      }
    }

    return { nodes, edges, bounds: calcBounds(nodes) };
  }

  // tree-down
  const wCache = new Map<string, number>();
  const placeDown = (
    node: MindNode,
    depth: number,
    centerX: number,
    topY: number,
    parentId: string | null,
    parentAnchor?: { x: number; y: number }
  ) => {
    const sz = getSize(node, depth, measured);
    const x = centerX - sz.width / 2;
    nodes.push({
      id: node.id,
      node,
      depth,
      side: depth === 0 ? 'center' : 'down',
      x,
      y: topY,
      width: sz.width,
      height: sz.height,
      hiddenCount: node.collapsed ? countDescendants(node) : 0,
      parentId,
    });
    if (parentId && parentAnchor) {
      edges.push({
        id: `${parentId}->${node.id}`,
        sourceId: parentId,
        targetId: node.id,
        path: makeVerticalBezier(parentAnchor.x, parentAnchor.y, centerX, topY),
        depth,
      });
    }
    if (node.collapsed || node.children.length === 0) return;

    const childWidths = node.children.map((c) =>
      computeSubtreeWidth(c, depth + 1, measured, wCache)
    );
    const totalW =
      childWidths.reduce((sum, w) => sum + w, 0) + TREE_H_GAP * (node.children.length - 1);
    let cursorX = centerX - totalW / 2;
    const childY = topY + sz.height + TREE_V_GAP;
    const anchor = { x: centerX, y: topY + sz.height };

    for (let i = 0; i < node.children.length; i++) {
      const cw = childWidths[i];
      placeDown(node.children[i], depth + 1, cursorX + cw / 2, childY, node.id, anchor);
      cursorX += cw + TREE_H_GAP;
    }
  };
  placeDown(root, 0, 0, 0, null);
  return { nodes, edges, bounds: calcBounds(nodes) };
}

export function resolveMindMapArrowTarget(
  layoutNodes: LayoutNode[],
  root: MindNode,
  currentId: string,
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
): string | null {
  const byId = new Map(layoutNodes.map((n) => [n.id, n]));
  const current = byId.get(currentId);
  if (!current) return null;

  const visibleChildren = layoutNodes.filter((n) => n.parentId === currentId);
  const parentInfo = findParent(root, currentId);
  const currentNode = findNode(root, currentId);
  const firstChildId =
    currentNode && !currentNode.collapsed && visibleChildren.length > 0
      ? visibleChildren[0].id
      : null;

  const pickSibling = (delta: -1 | 1, matchSide?: LayoutNode['side']): string | null => {
    if (!current.parentId) return null;
    const siblings = layoutNodes.filter(
      (n) => n.parentId === current.parentId && (!matchSide || n.side === matchSide)
    );
    const idx = siblings.findIndex((n) => n.id === currentId);
    if (idx === -1) return null;
    return siblings[idx + delta]?.id ?? null;
  };

  if (current.side === 'center' || current.id === root.id) {
    const rightChildren = visibleChildren.filter((n) => n.side === 'right');
    const leftChildren = visibleChildren.filter((n) => n.side === 'left');
    const downChildren = visibleChildren.filter((n) => n.side === 'down');

    if (downChildren.length > 0 && rightChildren.length === 0 && leftChildren.length === 0) {
      return key === 'ArrowDown' ? downChildren[0].id : null;
    }
    if (key === 'ArrowRight') {
      return rightChildren[0]?.id ?? firstChildId;
    }
    if (key === 'ArrowLeft') {
      return leftChildren[0]?.id ?? null;
    }
    if (key === 'ArrowDown') {
      return downChildren[0]?.id ?? null;
    }
    return null;
  }

  if (current.side === 'down') {
    if (key === 'ArrowUp') return parentInfo?.parent.id ?? null;
    if (key === 'ArrowDown') return firstChildId;
    if (key === 'ArrowLeft') return pickSibling(-1, 'down');
    if (key === 'ArrowRight') return pickSibling(1, 'down');
    return null;
  }

  if (current.side === 'left') {
    if (key === 'ArrowRight') return parentInfo?.parent.id ?? null;
    if (key === 'ArrowLeft') return firstChildId;
    if (key === 'ArrowUp') return pickSibling(-1, 'left');
    if (key === 'ArrowDown') return pickSibling(1, 'left');
    return null;
  }

  if (key === 'ArrowLeft') return parentInfo?.parent.id ?? null;
  if (key === 'ArrowRight') return firstChildId;
  if (key === 'ArrowUp') return pickSibling(-1, 'right');
  if (key === 'ArrowDown') return pickSibling(1, 'right');
  return null;
}
