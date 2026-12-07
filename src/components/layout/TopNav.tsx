import {
  Box,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Play,
  PlusCircle,
  Sparkles,
} from 'lucide-react';
import type { NavTab, ProjectData } from '../../core/types';

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  project: ProjectData;
  onRenameProject: (name: string) => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof PlusCircle }> = [
  { id: 'new-project', label: 'New Project', icon: PlusCircle },
  { id: 'my-projects', label: 'My Projects', icon: FolderOpen },
  { id: 'image-editor', label: 'Image Editor', icon: ImageIcon },
  { id: 'generator', label: 'String Art Generator', icon: Sparkles },
  { id: 'frame-designer', label: '3D Frame Designer', icon: Box },
  { id: 'build-mode', label: 'Build Mode', icon: Play },
  { id: 'export-center', label: 'Export Center', icon: Download },
];

export function TopNav({
  activeTab,
  onSelectTab,
  project,
  onRenameProject,
}: TopNavProps) {
  return (
    <header className="border-b border-slate-800 bg-slate-900/95 backdrop-blur px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center shadow-md shadow-sky-900/40">
            <span className="text-xs font-bold tracking-tight text-white">RS</span>
          </div>
          <div className="hidden sm:block">
            <div className="text-sm font-semibold text-slate-100 leading-tight">
              Ring String Art Studio
            </div>
            <div className="text-[11px] text-slate-400">
              Parametric CAD · STL · Guided Winding
            </div>
          </div>
        </div>

        <div className="h-6 w-px bg-slate-800 hidden md:block" />

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={project.name}
            onChange={(e) => onRenameProject(e.target.value)}
            aria-label="Project Name"
            className="bg-slate-950/80 border border-slate-800 hover:border-slate-700 focus:border-sky-500 focus:outline-none rounded-md px-2.5 py-1 text-xs font-medium text-slate-100 w-36 sm:w-48"
          />
          <span className="hidden lg:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-sky-300 border border-slate-700">
            {project.status}
          </span>
        </div>
      </div>

      <nav className="flex items-center gap-1 overflow-x-auto max-w-full py-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80 border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </header>
  );
}
