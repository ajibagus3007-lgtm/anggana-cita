'use client';

import { useState } from 'react';
import { FolderKanban, ListTodo } from 'lucide-react';
import { ProjectsWorkspace } from '@/components/projects/ProjectsWorkspace';
import { TasksWorkspace } from '@/components/tasks/TasksWorkspace';

export default function ProjectsPage() {
  const [activeTab, setActiveTab] = useState<'projects' | 'tasks'>('projects');

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Projects and Tasks"
        className="inline-flex items-center gap-1 p-1 rounded-[var(--radius-medium)] bg-[var(--color-surface-subtle)] border border-[var(--color-border)]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'projects'}
          onClick={() => setActiveTab('projects')}
          className={`min-h-11 px-4 rounded-[var(--radius-small)] text-sm font-medium inline-flex items-center gap-2 transition-colors ${
            activeTab === 'projects'
              ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
          }`}
        >
          <FolderKanban className="h-4 w-4" aria-hidden="true" />
          <span>Projects</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tasks'}
          onClick={() => setActiveTab('tasks')}
          className={`min-h-11 px-4 rounded-[var(--radius-small)] text-sm font-medium inline-flex items-center gap-2 transition-colors ${
            activeTab === 'tasks'
              ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
          }`}
        >
          <ListTodo className="h-4 w-4" aria-hidden="true" />
          <span>Tasks</span>
        </button>
      </div>

      {activeTab === 'projects' ? <ProjectsWorkspace /> : <TasksWorkspace />}
    </div>
  );
}
