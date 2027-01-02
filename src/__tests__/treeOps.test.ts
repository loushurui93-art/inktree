import { describe, expect, it } from 'vitest';
import {
  cloneNodeWithFreshIds,
  createDocument,
  createNode,
  deleteNode,
  diffMindTrees,
  findMatchingNodeIds,
  findNode,
  findNodePath,
  flattenFilteredNodes,
  flattenVisibleNodes,
  indentNode,
  insertChild,
  insertSiblingAfter,
  moveNodeDown,
  moveNodeUp,
  outdentNode,
  reparentNode,
  searchDocumentMatch,
  toggleCollapse,
} from '../core/treeOps';

describe('treeOps', () => {
  it('inserts siblings and children without mutating source', () => {
    const root = createNode('根节点', 'r');
    const c1 = insertChild(root, 'r', 'A');
    expect(root.children).toHaveLength(0);
    expect(c1.root.children).toHaveLength(1);

    const s1 = insertSiblingAfter(c1.root, c1.newNodeId, 'B');
    expect(s1.root.children.map((n) => n.text)).toEqual(['A', 'B']);

    // Inserting sibling on root inserts first child
    const rSib = insertSiblingAfter(s1.root, 'r', '置顶');
    expect(rSib.root.children[0].text).toBe('置顶');
  });

  it('indents, outdents, and reorders nodes cleanly', () => {
    let root = createNode('Root', 'r');
    const a = insertChild(root, 'r', 'A');
    const b = insertChild(a.root, 'r', 'B');
    const c = insertChild(b.root, 'r', 'C');
    root = c.root;

    const indented = indentNode(root, b.newNodeId);
    expect(indented.children.map((n) => n.id)).toEqual([a.newNodeId, c.newNodeId]);
    expect(indented.children[0].children.map((n) => n.id)).toEqual([b.newNodeId]);

    const outdented = outdentNode(indented, b.newNodeId);
    expect(outdented.children.map((n) => n.id)).toEqual([a.newNodeId, b.newNodeId, c.newNodeId]);

    const movedDown = moveNodeDown(outdented, a.newNodeId);
    expect(movedDown.children.map((n) => n.text)).toEqual(['B', 'A', 'C']);

    const movedUp = moveNodeUp(movedDown, c.newNodeId);
    expect(movedUp.children.map((n) => n.text)).toEqual(['B', 'C', 'A']);
  });

  it('guards against deleting root and reparenting into descendants', () => {
    let root = createNode('Root', 'r');
    const a = insertChild(root, 'r', 'A');
    const a1 = insertChild(a.root, a.newNodeId, 'A1');
    const a1x = insertChild(a1.root, a1.newNodeId, 'A1x');
    root = a1x.root;

    expect(deleteNode(root, 'r').root).toBe(root);
    // Moving A into its own grandchild A1x is blocked
    expect(reparentNode(root, a.newNodeId, a1x.newNodeId)).toBe(root);
    // Deleting A focuses root
    const del = deleteNode(root, a.newNodeId);
    expect(del.root.children).toHaveLength(0);
    expect(del.nextFocusId).toBe('r');
  });

  it('supports breadcrumb path, collapse visibility, and full-text search', () => {
    let root = createNode('项目计划', 'r');
    const a = insertChild(root, 'r', '第一阶段');
    const a1 = insertChild(a.root, a.newNodeId, '用户调研');
    root = a1.root;

    expect(findNodePath(root, a1.newNodeId).map((n) => n.text)).toEqual([
      '项目计划',
      '第一阶段',
      '用户调研',
    ]);

    expect(flattenVisibleNodes(root)).toHaveLength(3);
    const collapsed = toggleCollapse(root, a.newNodeId);
    expect(flattenVisibleNodes(collapsed)).toHaveLength(2);
    expect(findNode(collapsed, a.newNodeId)?.collapsed).toBe(true);

    const doc = createDocument('季度总结');
    doc.root = root;
    expect(searchDocumentMatch(doc, '调研')).toBe(true);
    expect(searchDocumentMatch(doc, '不存在的关键词')).toBe(false);
  });

  it('findMatchingNodeIds returns matching ids in DFS order across text, note, tags, and link labels', () => {
    let root = createNode('根主题', 'r');
    const a = insertChild(root, 'r', '模块 Alpha');
    const b = insertChild(a.root, a.newNodeId, '子节点');
    const c = insertChild(b.root, 'r', '其他节点');
    root = c.root;
    root.children[0].children[0].note = '包含关键字 alpha-note';
    root.children[1].tags = ['ALPHA'];
    const d = insertChild(root, 'r', '纯文本');
    root = d.root;
    root.children[2].link = { url: 'https://example.com', label: 'Alpha 参考' };

    expect(findMatchingNodeIds(root, 'alpha')).toEqual([
      a.newNodeId,
      b.newNodeId,
      c.newNodeId,
      d.newNodeId,
    ]);
    expect(findMatchingNodeIds(root, '   ')).toEqual([]);
  });

  it('diffMindTrees reports added, modified, and removed nodes accurately', () => {
    const remote = createNode('根', 'r');
    remote.children = [
      { id: 'n1', text: '保持不变', children: [] },
      { id: 'n2', text: '旧文本', children: [] },
      { id: 'n3', text: '已删除节点', children: [] },
    ];
    const local = createNode('根', 'r');
    local.children = [
      { id: 'n1', text: '保持不变', children: [] },
      { id: 'n2', text: '新文本', children: [] },
      { id: 'n4', text: '新增节点', children: [] },
    ];

    expect(diffMindTrees(remote, local)).toEqual({
      added: ['新增节点'],
      modified: ['新文本'],
      removed: ['已删除节点'],
    });
  });

  it('flattenFilteredNodes keeps ancestors for matching open todos and tags', () => {
    const root = createNode('项目', 'r');
    root.children = [
      {
        id: 'p1',
        text: '分组一',
        collapsed: true,
        children: [
          { id: 'c1', text: '待办项', todo: 'open', tags: ['核心'], children: [] },
          { id: 'c2', text: '已完成', todo: 'done', tags: ['核心'], children: [] },
        ],
      },
      {
        id: 'p2',
        text: '分组二',
        children: [],
      },
    ];

    expect(flattenFilteredNodes(root, null, { onlyOpenTodo: true }).map((x) => x.node.id)).toEqual([
      'r',
      'p1',
      'c1',
    ]);
    expect(flattenFilteredNodes(root, null, { tag: '核心' }).map((x) => x.node.id)).toEqual([
      'r',
      'p1',
      'c1',
      'c2',
    ]);
  });

  it('cloneNodeWithFreshIds deep-clones subtree with distinct ids without mutating source', () => {
    const orig = createNode('原主题', 'root_orig');
    orig.note = '备注';
    orig.tags = ['t1'];
    orig.children = [{ id: 'c_orig', text: '子项', todo: 'open', children: [] }];

    const cloned = cloneNodeWithFreshIds(orig, true);
    expect(cloned.id).not.toBe(orig.id);
    expect(cloned.children[0].id).not.toBe(orig.children[0].id);
    expect(cloned.text).toBe('原主题');
    expect(cloned.note).toBe('备注');
    expect(cloned.tags).toEqual(['t1']);

    cloned.tags!.push('t2');
    cloned.children[0].text = '改过';
    expect(orig.tags).toEqual(['t1']);
    expect(orig.children[0].text).toBe('子项');
  });
});
