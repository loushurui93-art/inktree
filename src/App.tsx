import { useEffect } from 'react';
import { FilePlus2 } from 'lucide-react';
import { useAppStore } from './store/useAppStore';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { OutlineView } from './components/OutlineView';
import { MindMapView } from './components/MindMapView';
import { NodeDetailPanel } from './components/NodeDetailPanel';
import { SyncSettingsModal } from './components/SyncSettingsModal';
import { ConflictModal } from './components/ConflictModal';
import { ExportModal } from './components/ExportModal';
import { ImageLightbox } from './components/ImageLightbox';
import { ToastContainer } from './components/ToastContainer';

export function App() {
  const initialized = useAppStore((s) => s.initialized);
  const documents = useAppStore((s) => s.documents);
  const activeDocId = useAppStore((s) => s.activeDocId);
  const activeView = useAppStore((s) => s.activeView);

  const initApp = useAppStore((s) => s.initApp);
  const createNewDocument = useAppStore((s) => s.createNewDocument);

  useEffect(() => {
    void initApp();
  }, [initApp]);

  const activeDoc = documents.find((d) => d.id === activeDocId && d.deletedAt === null) ?? null;

  if (!initialized) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-muted)] text-[14px]">
        正在打开墨纲...
      </div>
    );
  }

  return (
    <div className="h-full w-full flex overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Sidebar />

      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        <TopBar />

        <main className="flex-1 min-h-0 flex overflow-hidden">
          {activeDoc ? (
            <>
              {activeView === 'outline' ? <OutlineView /> : <MindMapView />}
              <NodeDetailPanel />
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
              <h1 className="font-serif-ink text-[22px] font-semibold text-[var(--text-primary)]">
                开始记录你的第一个想法
              </h1>
              <p className="text-[13.5px] text-[var(--text-secondary)] max-w-sm leading-relaxed">
                所有内容默认保存在本地，断网也能秒开与编辑；需要跨端时再连接你的 GitHub 或坚果云即可。
              </p>
              <button
                type="button"
                onClick={() => void createNewDocument('未命名导图')}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[13.5px] font-medium ink-transition cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4" />
                新建导图
              </button>
            </div>
          )}
        </main>
      </div>

      <SyncSettingsModal />
      <ConflictModal />
      <ExportModal />
      <ImageLightbox />
      <ToastContainer />
    </div>
  );
}

export default App;
