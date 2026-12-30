import type { Folder, MindMapDocument } from '../types/document';

export function createSeedData(): { folders: Folder[]; documents: MindMapDocument[] } {
  const now = Date.now();
  const folderId = 'fld_getting_started';

  const folders: Folder[] = [
    {
      id: folderId,
      name: '入门指南',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
  ];

  const welcomeDoc: MindMapDocument = {
    id: 'doc_welcome_inktree',
    schemaVersion: 1,
    title: '欢迎使用墨纲 · InkTree',
    folderId,
    pinned: true,
    layout: 'mind-both',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    root: {
      id: 'n_root_welcome',
      text: '墨纲 · InkTree',
      note: '本地优先、自带云端（BYOC）的双视图大纲与思维导图。所有内容保存在你的设备与个人云盘中。',
      children: [
        {
          id: 'n_dual_view',
          text: '大纲与导图一键切换',
          tags: ['核心'],
          progress: 100,
          children: [
            {
              id: 'n_outline_tip',
              text: '大纲视图适合快速记录与梳理逻辑',
              todo: 'done',
              note: '点击任意节点左侧圆点，即可聚焦进入该分支；点击顶部面包屑返回上一层。',
              children: [],
            },
            {
              id: 'n_mind_tip',
              text: '导图视图支持逻辑图、脑图与树状图',
              todo: 'open',
              children: [],
            },
          ],
        },
        {
          id: 'n_shortcuts',
          text: '常用键盘快捷键',
          priority: 1,
          children: [
            { id: 'n_sc_1', text: 'Enter：新建同级节点', children: [] },
            { id: 'n_sc_2', text: 'Tab / Shift+Tab：缩进或提升层级', children: [] },
            { id: 'n_sc_3', text: 'Alt+↑ / ↓：调整节点上下顺序', children: [] },
            { id: 'n_sc_4', text: 'Ctrl/Cmd+Z：撤销修改', children: [] },
          ],
        },
        {
          id: 'n_byoc',
          text: '自带云端（BYOC）跨端同步',
          tags: ['同步'],
          progress: 50,
          link: {
            label: '查看 GitHub 同步配置',
            url: 'https://docs.github.com/zh/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens',
          },
          children: [
            {
              id: 'n_byoc_gh',
              text: 'GitHub 私有仓库（全端含 iPhone PWA 直连）',
              note: '建议使用 Fine-grained PAT，仅勾选单个私有仓库的 Contents 读写权限。',
              children: [],
            },
            {
              id: 'n_byoc_dav',
              text: '坚果云 / 通用 WebDAV（支持转发脚本）',
              children: [],
            },
            {
              id: 'n_byoc_img',
              text: '节点插图自动压缩，与文本分离存储',
              note: '在任意节点按 Ctrl+V 粘贴图片，或在右侧节点详情面板中选择图片即可添加。',
              children: [],
            },
          ],
        },
      ],
    },
  };

  return { folders, documents: [welcomeDoc] };
}
