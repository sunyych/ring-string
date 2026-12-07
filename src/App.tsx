import { useCallback, useEffect, useRef, useState } from 'react';
import { BuildModeView } from './components/build-mode/BuildModeView';
import { ExportCenterView } from './components/export-center/ExportCenterView';
import { FrameDesignerView } from './components/frame-designer/FrameDesignerView';
import { StringGeneratorView } from './components/generator/StringGeneratorView';
import { ImageEditorView } from './components/image-editor/ImageEditorView';
import { TopNav } from './components/layout/TopNav';
import { MyProjectsView } from './components/projects/MyProjectsView';
import { NewProjectView } from './components/projects/NewProjectView';
import { createNewProject, deriveProjectStatus } from './core/project';
import type { FrameSettings, NavTab, ProjectData } from './core/types';
import { createThumbnailDataUrl } from './engine/imageProcessor';
import {
  deleteProject,
  duplicateProject,
  getLastActiveProjectId,
  getProject,
  listProjects,
  saveProject,
} from './storage/projectDb';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('new-project');
  const [projects, setProjects] = useState<ProjectData[]>([]);
  const [project, setProject] = useState<ProjectData>(() =>
    createNewProject('Ring String Art #1')
  );
  const [hydrated, setHydrated] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load saved projects & restore last active project on startup
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const all = await listProjects();
        const lastId = getLastActiveProjectId();
        let active: ProjectData | undefined;
        if (lastId) {
          active = await getProject(lastId);
        }
        if (!active && all.length > 0) {
          active = all[0];
        }
        if (!cancelled) {
          setProjects(all);
          if (active) {
            setProject(active);
            // If user had build progress or sequence, open straight into their workflow
            if (active.completedSteps > 0 || active.currentBuildStep > 0) {
              setActiveTab('build-mode');
            } else if (active.stringSequence.length > 1) {
              setActiveTab('generator');
            } else if (active.originalImageDataUrl) {
              setActiveTab('image-editor');
            }
          }
        }
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced IndexedDB persistence whenever active project updates
  const persistProject = useCallback((next: ProjectData) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      const saved = await saveProject(next);
      const all = await listProjects();
      setProjects(all);
      setProject((cur) => (cur.id === saved.id ? { ...cur, status: saved.status } : cur));
    }, 220);
  }, []);

  const updateProject = useCallback(
    (updater: (prev: ProjectData) => ProjectData) => {
      setProject((prev) => {
        const next = updater(prev);
        next.status = deriveProjectStatus(next);
        next.updatedAt = new Date().toISOString();
        if (hydrated) persistProject(next);
        return next;
      });
    },
    [hydrated, persistProject]
  );

  // Create thumbnail when processed image updates
  useEffect(() => {
    const src = project.processedImageDataUrl || project.originalImageDataUrl;
    if (!src) return;
    let cancelled = false;
    createThumbnailDataUrl(src, 160).then((thumb) => {
      if (!cancelled && thumb !== project.thumbnailDataUrl) {
        updateProject((p) => ({ ...p, thumbnailDataUrl: thumb }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [project.processedImageDataUrl, project.originalImageDataUrl]);

  const handleCreateProject = async (draft: ProjectData, goToEditor = true) => {
    const saved = await saveProject(draft);
    const all = await listProjects();
    setProjects(all);
    setProject(saved);
    if (goToEditor) {
      setActiveTab('image-editor');
    }
  };

  const handleUpdateFrame = (patch: Partial<FrameSettings>) => {
    updateProject((prev) => {
      const nailCountChanged =
        patch.nailCount !== undefined && patch.nailCount !== prev.frameSettings.nailCount;
      // Modifying bed size, joints, or frame width/thickness MUST NOT invalidate stringSequence
      return {
        ...prev,
        frameSettings: { ...prev.frameSettings, ...patch },
        generationSettings: nailCountChanged
          ? { ...prev.generationSettings, nailCount: patch.nailCount! }
          : prev.generationSettings,
        generationStale:
          prev.generationStale || (nailCountChanged && prev.stringSequence.length > 0),
      };
    });
  };

  const refreshProjectsList = async () => {
    setProjects(await listProjects());
  };

  return (
    <div className="h-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        project={project}
        onRenameProject={(name) => updateProject((p) => ({ ...p, name }))}
      />

      {activeTab === 'new-project' && (
        <NewProjectView onCreateProject={handleCreateProject} />
      )}

      {activeTab === 'my-projects' && (
        <MyProjectsView
          projects={projects}
          activeProjectId={project.id}
          onOpenProject={(p) => {
            setProject(p);
            setActiveTab(p.stringSequence.length > 1 ? 'generator' : 'image-editor');
          }}
          onContinueBuilding={(p) => {
            setProject(p);
            setActiveTab('build-mode');
          }}
          onDuplicateProject={async (id) => {
            await duplicateProject(id);
            await refreshProjectsList();
          }}
          onDeleteProject={async (id) => {
            await deleteProject(id);
            const all = await listProjects();
            setProjects(all);
            if (id === project.id) {
              setProject(all[0] ?? createNewProject('Ring String Art #1'));
            }
          }}
          onRenameProject={async (id, name) => {
            const target = projects.find((x) => x.id === id);
            if (target) {
              await saveProject({ ...target, name });
              if (project.id === id) setProject((p) => ({ ...p, name }));
              await refreshProjectsList();
            }
          }}
          onImportProject={async (imported) => {
            const saved = await saveProject(imported);
            await refreshProjectsList();
            setProject(saved);
            setActiveTab('image-editor');
          }}
          onGoNewProject={() => setActiveTab('new-project')}
        />
      )}

      {activeTab === 'image-editor' && (
        <ImageEditorView
          project={project}
          onUpdateImage={(patch) =>
            updateProject((prev) => ({
              ...prev,
              originalImageDataUrl:
                patch.originalImageDataUrl !== undefined
                  ? patch.originalImageDataUrl
                  : prev.originalImageDataUrl,
              processedImageDataUrl:
                patch.processedImageDataUrl !== undefined
                  ? patch.processedImageDataUrl
                  : prev.processedImageDataUrl,
              imageSettings: patch.imageSettings ?? prev.imageSettings,
              generationStale: prev.generationStale || Boolean(patch.markStale),
            }))
          }
          onProceedToGenerator={() => setActiveTab('generator')}
        />
      )}

      {activeTab === 'generator' && (
        <StringGeneratorView
          project={project}
          onUpdateProject={updateProject}
          onGoToFrameDesigner={() => setActiveTab('frame-designer')}
          onGoToBuildMode={() => setActiveTab('build-mode')}
        />
      )}

      {activeTab === 'frame-designer' && (
        <FrameDesignerView
          project={project}
          onUpdateFrame={handleUpdateFrame}
          onGoToExportCenter={() => setActiveTab('export-center')}
        />
      )}

      {activeTab === 'build-mode' && (
        <BuildModeView
          project={project}
          onUpdateBuildState={(patch) => updateProject((prev) => ({ ...prev, ...patch }))}
          onGoToGenerator={() => setActiveTab('generator')}
        />
      )}

      {activeTab === 'export-center' && (
        <ExportCenterView
          project={project}
          onUpdateThreadWastePercent={(wastePercent) =>
            updateProject((prev) => ({
              ...prev,
              threadConfig: { ...prev.threadConfig, wastePercent },
            }))
          }
        />
      )}
    </div>
  );
}
