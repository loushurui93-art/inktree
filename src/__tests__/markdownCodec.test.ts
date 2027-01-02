import { describe, expect, it } from 'vitest';
import {
  exportToJson,
  exportToMarkdown,
  exportWorkspaceBackup,
  importFromJson,
  importFromMarkdown,
  tryParseWorkspaceBackup,
} from '../core/markdownCodec';
import { parseMarkdownInline } from '../core/safeMarkdown';

describe('markdownCodec', () => {
  it('round-trips hierarchy, todos, tags, links, and Chinese notes', () => {
    const md = [
      '# 墨纲发布清单',
      '> 这是根节点备注',
      '- [x] [P1] [100%] 完成核心引擎 #核心 #里程碑',
      '  > 支持中文与多行备注',
      '  - [ ] 编写单元测试',
      '  - [InkTree 文档](https://example.com/docs)',
      '- 准备跨端打包',
    ].join('\n');

    const doc = importFromMarkdown(md);
    expect(doc.title).toBe('墨纲发布清单');
    expect(doc.root.note).toBe('这是根节点备注');
    expect(doc.root.children).toHaveLength(2);

    const first = doc.root.children[0];
    expect(first.todo).toBe('done');
    expect(first.priority).toBe(1);
    expect(first.progress).toBe(100);
    expect(first.tags).toEqual(['核心', '里程碑']);
    expect(first.note).toBe('支持中文与多行备注');
    expect(first.children[0].todo).toBe('open');
    expect(first.children[1].link).toEqual({
      label: 'InkTree 文档',
      url: 'https://example.com/docs',
    });

    const exported = exportToMarkdown(doc);
    expect(exported).toContain('# 墨纲发布清单');
    expect(exported).toContain('[x] [P1] [100%]');
    expect(exported).toContain('#核心');
    expect(exported).toContain('[InkTree 文档](https://example.com/docs)');
    expect(exported).toContain('> 支持中文与多行备注');

    const reimported = importFromMarkdown(exported);
    expect(reimported.title).toBe('墨纲发布清单');
    expect(reimported.root.children).toHaveLength(2);
  });

  it('round-trips full JSON document accurately', () => {
    const doc = importFromMarkdown('# JSON 测试\n- 子节点 A\n  - 孙节点 B');
    const json = exportToJson(doc);
    const parsed = importFromJson(json);
    expect(parsed.id).toBe(doc.id);
    expect(parsed.root.children[0].children[0].text).toBe('孙节点 B');
  });

  it('round-trips workspace backup and strips unsafe URLs', () => {
    const doc = importFromMarkdown('# 备份测试\n- 节点一');
    doc.root.children[0].link = { url: 'javascript:alert(1)', label: '危险链接' };
    const folders = [
      { id: 'f1', name: '工作', createdAt: 100, updatedAt: 200, deletedAt: null },
    ];
    const json = exportWorkspaceBackup(folders, [doc]);
    const parsed = tryParseWorkspaceBackup(json);
    expect(parsed).not.toBeNull();
    expect(parsed?.folders).toHaveLength(1);
    expect(parsed?.folders[0].name).toBe('工作');
    expect(parsed?.documents).toHaveLength(1);
    expect(parsed?.documents[0].root.children[0].link).toBeUndefined();

    // Non-backup single doc returns null
    expect(tryParseWorkspaceBackup(exportToJson(doc))).toBeNull();
  });

  it('round-trips optional embedded assets in workspace backup', () => {
    const doc = importFromMarkdown('# 带图备份\n- 节点');
    const json = exportWorkspaceBackup([], [doc], [
      {
        hash: 'abc123',
        mimeType: 'image/webp',
        width: 320,
        height: 240,
        dataBase64: 'AAECAw==',
      },
    ]);
    const parsed = tryParseWorkspaceBackup(json);
    expect(parsed?.assets).toEqual([
      {
        hash: 'abc123',
        mimeType: 'image/webp',
        width: 320,
        height: 240,
        dataBase64: 'AAECAw==',
      },
    ]);
  });

  it('parseMarkdownInline parses bold, italic, code, safe links and strips unsafe URLs', () => {
    const tokens = parseMarkdownInline(
      '说明 **加粗** *斜体* `code` [安全](https://example.com) [危险](javascript:alert(1))'
    );
    expect(tokens).toEqual([
      { type: 'text', value: '说明 ' },
      { type: 'bold', value: '加粗' },
      { type: 'text', value: ' ' },
      { type: 'italic', value: '斜体' },
      { type: 'text', value: ' ' },
      { type: 'code', value: 'code' },
      { type: 'text', value: ' ' },
      { type: 'link', label: '安全', url: 'https://example.com/' },
      { type: 'text', value: ' ' },
      { type: 'text', value: '[危险]' },
    ]);
  });
});
