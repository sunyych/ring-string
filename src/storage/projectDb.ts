import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { deriveProjectStatus, generateProjectId } from '../core/project';
import type { ProjectData } from '../core/types';

interface RingStringDB extends DBSchema {
  projects: {
    key: string;
    value: ProjectData;
    indexes: { 'by-updated': string };
  };
}

const DB_NAME = 'ring-string-art-studio';
const DB_VERSION = 1;
const LAST_PROJECT_KEY = 'ring_string_last_project_id';

let dbPromise: Promise<IDBPDatabase<RingStringDB>> | null = null;

function getDb(): Promise<IDBPDatabase<RingStringDB>> {
  if (!dbPromise) {
    dbPromise = openDB<RingStringDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          const store = db.createObjectStore('projects', { keyPath: 'id' });
          store.createIndex('by-updated', 'updatedAt');
        }
      },
    });
  }
  return dbPromise;
}

export async function listProjects(): Promise<ProjectData[]> {
  const db = await getDb();
  const all = await db.getAll('projects');
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getProject(id: string): Promise<ProjectData | undefined> {
  const db = await getDb();
  return db.get('projects', id);
}

export async function saveProject(project: ProjectData): Promise<ProjectData> {
  const db = await getDb();
  const updated: ProjectData = {
    ...project,
    updatedAt: new Date().toISOString(),
    status: deriveProjectStatus(project),
  };
  await db.put('projects', updated);
  setLastActiveProjectId(updated.id);
  return updated;
}

export async function deleteProject(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('projects', id);
  if (getLastActiveProjectId() === id) {
    try {
      localStorage.removeItem(LAST_PROJECT_KEY);
    } catch {
      // ignore storage unavailability
    }
  }
}

export async function duplicateProject(id: string): Promise<ProjectData | null> {
  const existing = await getProject(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  const copy: ProjectData = {
    ...existing,
    id: generateProjectId(),
    name: `${existing.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
  };
  return saveProject(copy);
}

export function getLastActiveProjectId(): string | null {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
}

export function setLastActiveProjectId(id: string): void {
  try {
    localStorage.setItem(LAST_PROJECT_KEY, id);
  } catch {
    // ignore
  }
}
