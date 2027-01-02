import { describe, expect, it } from 'vitest';
import { exportToOpml, importFromOpml } from '../core/opmlCodec';
import { importFromMarkdown } from '../core/markdownCodec';

describe('opmlCodec', () => {
  it('round-trips OPML with Chinese text, XML special chars, _note, links, and nested hierarchy', () => {
    const doc = importFromMarkdown(
      [
        '# 幕布迁移 & 测试 <v1> "ok"',
        '> 根节点备注',
        '> 第二行',
        '- 分支 A & B',
        '  - [参考资料](https://example.com/guide?a=1&b=2)',
        '- 分支 C',
      ].join('\n')
    );
    doc.root.children[0].note = '含 <tag> & "quote" 的备注';

    const opml = exportToOpml(doc);
    expect(opml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(opml).toContain('&amp;');

    const imported = importFromOpml(opml);
    expect(imported.title).toBe('幕布迁移 & 测试 <v1> "ok"');
    expect(imported.root.note).toContain('根节点备注');
    expect(imported.root.children).toHaveLength(2);
    expect(imported.root.children[0].text).toBe('分支 A & B');
    expect(imported.root.children[0].note).toBe('含 <tag> & "quote" 的备注');
    expect(imported.root.children[0].children[0].link?.url).toBe(
      'https://example.com/guide?a=1&b=2'
    );
  });

  it('wraps multiple top-level outlines under head title and strips unsafe URLs', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <opml version="2.0">
        <head><title>多根节点</title></head>
        <body>
          <outline text="第一项" url="javascript:alert(1)" />
          <outline text="第二项" htmlUrl="https://example.com" />
        </body>
      </opml>`;
    const doc = importFromOpml(xml);
    expect(doc.title).toBe('多根节点');
    expect(doc.root.children).toHaveLength(2);
    expect(doc.root.children[0].link).toBeUndefined();
    expect(doc.root.children[1].link?.url).toBe('https://example.com/');
  });

  it('throws on malformed XML or empty body', () => {
    expect(() => importFromOpml('<opml><body><outline text="unclosed"></body>')).toThrow();
    expect(() =>
      importFromOpml('<?xml version="1.0"?><opml version="2.0"><head><title>Empty</title></head><body/></opml>')
    ).toThrow();
  });
});
