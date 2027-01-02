import { describe, expect, it } from 'vitest';
import { computeMindMapLayout, resolveMindMapArrowTarget } from '../core/mindMapLayout';
import type { MapLayout, MindNode } from '../types/document';

function buildSampleTree(): MindNode {
  return {
    id: 'root',
    text: '核心主题：跨端自带云思维导图',
    children: [
      {
        id: 'b1',
        text: '产品定位与极简纸墨设计风格',
        tags: ['设计'],
        children: [
          { id: 'b1_1', text: '大纲视图极速编辑', children: [] },
          { id: 'b1_2', text: '导图画布一键切换', children: [] },
        ],
      },
      {
        id: 'b2',
        text: '本地优先架构',
        children: [
          { id: 'b2_1', text: 'IndexedDB 离线秒开', children: [] },
          { id: 'b2_2', text: '图片 WebP 压缩分离存储', children: [] },
        ],
      },
      {
        id: 'b3',
        text: '同步适配器',
        children: [
          { id: 'b3_1', text: 'GitHub 私有仓库直连', children: [] },
          { id: 'b3_2', text: '坚果云 WebDAV 预设模板', children: [] },
        ],
      },
      {
        id: 'b4',
        text: '跨三端交付计划',
        children: [
          { id: 'b4_1', text: 'Windows 与 Android', children: [] },
        ],
      },
    ],
  };
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  return (
    a.x < b.x + b.width - 0.5 &&
    a.x + a.width > b.x + 0.5 &&
    a.y < b.y + b.height - 0.5 &&
    a.y + a.height > b.y + 0.5
  );
}

describe('mindMapLayout', () => {
  const layouts: MapLayout[] = ['logic-right', 'mind-both', 'tree-down'];

  for (const layout of layouts) {
    it(`lays out ${layout} with zero overlapping nodes`, () => {
      const tree = buildSampleTree();
      const result = computeMindMapLayout(tree, layout);

      expect(result.nodes).toHaveLength(12);
      expect(result.edges).toHaveLength(11);

      for (let i = 0; i < result.nodes.length; i++) {
        for (let j = i + 1; j < result.nodes.length; j++) {
          expect(boxesOverlap(result.nodes[i], result.nodes[j])).toBe(false);
        }
      }
    });
  }

  it('hides descendants when a branch is collapsed and reports hiddenCount', () => {
    const tree = buildSampleTree();
    tree.children[0].collapsed = true;
    const result = computeMindMapLayout(tree, 'logic-right');
    expect(result.nodes).toHaveLength(10);
    const b1 = result.nodes.find((n) => n.id === 'b1');
    expect(b1?.hiddenCount).toBe(2);
  });

  it('resolveMindMapArrowTarget navigates accurately across logic-right, mind-both, and tree-down', () => {
    const tree = buildSampleTree();

    const logic = computeMindMapLayout(tree, 'logic-right');
    expect(resolveMindMapArrowTarget(logic.nodes, tree, 'root', 'ArrowRight')).toBe('b1');
    expect(resolveMindMapArrowTarget(logic.nodes, tree, 'b1', 'ArrowLeft')).toBe('root');
    expect(resolveMindMapArrowTarget(logic.nodes, tree, 'b1', 'ArrowRight')).toBe('b1_1');
    expect(resolveMindMapArrowTarget(logic.nodes, tree, 'b1', 'ArrowDown')).toBe('b2');

    const both = computeMindMapLayout(tree, 'mind-both');
    const leftBranch = both.nodes.find((n) => n.parentId === 'root' && n.side === 'left');
    const rightBranch = both.nodes.find((n) => n.parentId === 'root' && n.side === 'right');
    expect(leftBranch).toBeTruthy();
    expect(rightBranch).toBeTruthy();
    expect(resolveMindMapArrowTarget(both.nodes, tree, 'root', 'ArrowLeft')).toBe(leftBranch!.id);
    expect(resolveMindMapArrowTarget(both.nodes, tree, 'root', 'ArrowRight')).toBe(rightBranch!.id);
    expect(resolveMindMapArrowTarget(both.nodes, tree, leftBranch!.id, 'ArrowRight')).toBe('root');

    const down = computeMindMapLayout(tree, 'tree-down');
    expect(resolveMindMapArrowTarget(down.nodes, tree, 'root', 'ArrowDown')).toBe('b1');
    expect(resolveMindMapArrowTarget(down.nodes, tree, 'b1', 'ArrowUp')).toBe('root');
    expect(resolveMindMapArrowTarget(down.nodes, tree, 'b1', 'ArrowRight')).toBe('b2');
    expect(resolveMindMapArrowTarget(down.nodes, tree, 'b2', 'ArrowLeft')).toBe('b1');
  });
});
