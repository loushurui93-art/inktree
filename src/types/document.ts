export interface NodeImageRef {
  hash: string; // SHA-256 hex digest -> assets/<hash>.<ext>
  width: number;
  height: number;
  mimeType: string;
  alt?: string;
}

export interface NodeLink {
  url: string;
  label?: string;
}

export type ProgressValue = 0 | 25 | 50 | 75 | 100;
export type PriorityLevel = 1 | 2 | 3; // 1 = P1 high, 2 = P2 medium, 3 = P3 low

export interface MindNode {
  id: string;
  text: string;
  note?: string;
  link?: NodeLink;
  tags?: string[];
  todo?: 'open' | 'done';
  progress?: ProgressValue;
  priority?: PriorityLevel;
  images?: NodeImageRef[];
  collapsed?: boolean;
  children: MindNode[];
}

export type MapLayout = 'logic-right' | 'mind-both' | 'tree-down';
export type ViewMode = 'outline' | 'mindmap';
export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';
export type SidebarFilterMode = 'all' | 'pinned' | 'trash' | 'folder';

export interface MindMapDocument {
  id: string;
  schemaVersion: 1;
  title: string;
  folderId: string | null;
  pinned: boolean;
  layout: MapLayout;
  root: MindNode;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Folder {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface StoredAsset {
  hash: string;
  mimeType: string;
  blob: Blob;
  width: number;
  height: number;
  syncedRemotes?: string[];
}
