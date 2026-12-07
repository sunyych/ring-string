import { useRef, useState } from 'react';
import {
  Copy,
  Download,
  FolderOpen,
  Play,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { getActiveSequence, validateProjectImport } from '../../core/project';
import type { ProjectData } from '../../core/types';
import { formatLength } from '../../core/units';

interface MyProjectsViewProps {
  projects: ProjectData[];
  activeProjectId: string;
  onOpenProject: (project: ProjectData) => void;
  onContinueBuilding: (project: ProjectData) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onRenameProject: (id: string, name: string) => void;
  onImportProject: (project: ProjectData) => void;
  onGoNewProject: () => void;
}

export function MyProjectsView({
  projects,
  activeProjectId,
  onOpenProject,
  onContinueBuilding,
  onDuplicateProject,
  onDeleteProject,
  onRenameProject,
  onImportProject,
  onGoNewProject,
}: MyProjectsViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const handleImportFile = async (file: File) => {
    try {
      setImportError(null);
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = validateProjectImport(parsed);
      if (res.error || !res.project) {
        setImportError(res.error ?? 'Invalid project JSON.');
        return;
      }
      onImportProject(res.project);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to parse project JSON.');
    }
  };

  const handleExportJson = (p: ProjectData) => {
    const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${p.name.replace(/[^a-z0-9_-]+/gi, '_')}_project.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-6xl mx-auto w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">My Projects</h1>
          <p className="text-sm text-slate-400">
            Saved locally in IndexedDB. Resume winding progress or back up projects as JSON.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportFile(f);
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={onGoNewProject}
            className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Project
          </button>
        </div>
      </div>

      {importError && (
        <div className="mb-4 p-3 rounded-lg bg-rose-950/50 border border-rose-800 text-xs text-rose-300">
          {importError}
        </div>
      )}

      {projects.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center text-slate-400">
          No saved projects yet. Click &quot;New Project&quot; to begin.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => {
            const activeSeq = getActiveSequence(p);
            const totalLines = Math.max(0, activeSeq.length - 1);
            const pct = totalLines > 0 ? Math.min(100, Math.round((p.completedSteps / totalLines) * 100)) : 0;
            const isCurrent = p.id === activeProjectId;

            return (
              <div
                key={p.id}
                className={`bg-slate-900 border rounded-xl overflow-hidden flex flex-col ${
                  isCurrent ? 'border-sky-500/70 ring-1 ring-sky-500/30' : 'border-slate-800'
                }`}
              >
                <div className="flex gap-3 p-4 border-b border-slate-800/80">
                  <div className="w-16 h-16 rounded-full bg-slate-950 border border-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
                    {p.thumbnailDataUrl || p.processedImageDataUrl || p.originalImageDataUrl ? (
                      <img
                        src={p.thumbnailDataUrl || p.processedImageDataUrl || p.originalImageDataUrl || ''}
                        alt={p.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[10px] text-slate-500">No Img</span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    {editingId === p.id ? (
                      <input
                        autoFocus
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onBlur={() => {
                          if (editingName.trim()) onRenameProject(p.id, editingName.trim());
                          setEditingId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (editingName.trim()) onRenameProject(p.id, editingName.trim());
                            setEditingId(null);
                          }
                        }}
                        className="w-full bg-slate-950 border border-sky-500 rounded px-2 py-0.5 text-sm text-white"
                      />
                    ) : (
                      <h3
                        onDoubleClick={() => {
                          setEditingId(p.id);
                          setEditingName(p.name);
                        }}
                        title="Double-click to rename"
                        className="text-sm font-semibold text-white truncate cursor-text"
                      >
                        {p.name}
                      </h3>
                    )}

                    <div className="flex items-center gap-1.5 mt-1">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-sky-300">
                        {p.status}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {p.frameSettings.frameType === 'typeA' ? 'Type A' : 'Type B'}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-400 mt-1">
                      Modified {new Date(p.updatedAt).toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="p-4 text-xs space-y-2 flex-1">
                  <div className="grid grid-cols-3 gap-2 text-center bg-slate-950/70 rounded-lg p-2">
                    <div>
                      <div className="text-[10px] text-slate-500">Ring Radius</div>
                      <div className="font-mono text-slate-200">
                        {formatLength(p.frameSettings.nailCircleRadiusMm, p.frameSettings.unit)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Nails</div>
                      <div className="font-mono text-slate-200">{p.frameSettings.nailCount}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Lines</div>
                      <div className="font-mono text-slate-200">{totalLines.toLocaleString()}</div>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-slate-400">Build Progress</span>
                      <span className="font-mono text-emerald-300">
                        {p.completedSteps} / {totalLines} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="px-4 py-3 bg-slate-950/60 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenProject(p)}
                      className="px-2.5 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white flex items-center gap-1 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Open
                    </button>
                    {totalLines > 0 && (
                      <button
                        type="button"
                        onClick={() => onContinueBuilding(p)}
                        className="px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Build
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Rename"
                      onClick={() => {
                        setEditingId(p.id);
                        setEditingName(p.name);
                      }}
                      className="px-2 py-1.5 rounded hover:bg-slate-800 text-[11px] text-slate-400 hover:text-white cursor-pointer"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      title="Duplicate"
                      onClick={() => onDuplicateProject(p.id)}
                      className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Export JSON"
                      onClick={() => handleExportJson(p)}
                      className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete"
                      onClick={() => onDeleteProject(p.id)}
                      className="p-1.5 rounded hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
