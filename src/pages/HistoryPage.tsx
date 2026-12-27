import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Search, Trash2 } from 'lucide-react';
import type { CommandLogStatus } from '@/types/robot';
import { useRobotStore } from '@/store/useRobotStore';
import { GlassCard, ModeBadge, SectionHeader } from '@/components/ui/GlassCard';
import { MetallicButton } from '@/components/effects/MotionPrimitives';
import { downloadTextFile, formatTimestamp } from '@/lib/utils';

export const HistoryPage: React.FC = () => {
  const commandHistory = useRobotStore((s) => s.commandHistory);
  const clearCommandHistory = useRobotStore((s) => s.clearCommandHistory);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CommandLogStatus>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return commandHistory.filter((entry) => {
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
      if (!q) return true;
      return (
        entry.summary.toLowerCase().includes(q) ||
        entry.type.toLowerCase().includes(q) ||
        (entry.responseMessage?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [commandHistory, query, statusFilter]);

  const exportCsv = () => {
    const header = 'timestamp,mode,type,status,latencyMs,summary,responseMessage\n';
    const rows = filtered
      .map((e) =>
        [
          new Date(e.timestamp).toISOString(),
          e.mode,
          e.type,
          e.status,
          e.latencyMs ?? '',
          `"${e.summary.replace(/"/g, '""')}"`,
          `"${(e.responseMessage ?? '').replace(/"/g, '""')}"`,
        ].join(','),
      )
      .join('\n');
    downloadTextFile('kinetic8-command-history.csv', header + rows, 'text/csv');
  };

  return (
    <div className="space-y-6 pb-8">
      <SectionHeader
        eyebrow="Audit Trail"
        title="Command History"
        description="Complete chronological record of movement, servo, calibration, pose, and E-Stop commands with exact JSON payloads and hardware ACK status."
        action={
          <>
            <MetallicButton variant="glass" onClick={exportCsv} disabled={filtered.length === 0}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </MetallicButton>
            <MetallicButton
              variant="glass"
              onClick={clearCommandHistory}
              disabled={commandHistory.length === 0}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </MetallicButton>
          </>
        }
      />

      <GlassCard>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search commands, joints, errors…"
              className="robotics-input w-full rounded-xl py-2 pl-9 pr-3 text-xs outline-none"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | CommandLogStatus)}
            className="glass-subtle rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] outline-none cursor-pointer"
          >
            <option value="all">All Statuses ({commandHistory.length})</option>
            <option value="simulated">Simulated</option>
            <option value="sent">Sent</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="error">Error</option>
            <option value="timeout">Timeout</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <p className="py-12 text-center text-xs text-[var(--text-muted)]">
            No matching command entries recorded.
          </p>
        ) : (
          <div className="divide-y divide-[var(--glass-border)]">
            {filtered.map((entry) => {
              const open = expandedId === entry.id;
              return (
                <div key={entry.id} className="py-2.5">
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : entry.id)}
                    className="flex w-full flex-wrap items-center justify-between gap-2 text-left text-xs cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {open ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      )}
                      <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                        {formatTimestamp(entry.timestamp)}
                      </span>
                      <span className="font-mono-tech rounded bg-white/5 px-1.5 py-0.5 text-[9px] uppercase text-[var(--accent-champagne)]">
                        {entry.type}
                      </span>
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {entry.summary}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {entry.latencyMs !== undefined && (
                        <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                          {entry.latencyMs}ms
                        </span>
                      )}
                      <ModeBadge
                        tone={
                          entry.status === 'acknowledged'
                            ? 'ok'
                            : entry.status === 'error' ||
                                entry.status === 'timeout' ||
                                entry.status === 'rejected'
                              ? 'danger'
                              : entry.status === 'simulated'
                                ? 'sim'
                                : 'warn'
                        }
                        label={entry.status}
                      />
                    </div>
                  </button>
                  {open && (
                    <div className="mt-2 ml-6 space-y-2">
                      {entry.responseMessage && (
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          Response: {entry.responseMessage}
                        </p>
                      )}
                      <pre className="robotics-code font-mono-tech overflow-x-auto rounded-xl p-3 text-[11px]">
                        {JSON.stringify(entry.payload, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
