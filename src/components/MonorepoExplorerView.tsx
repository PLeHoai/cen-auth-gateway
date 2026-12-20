import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderTree, Search } from 'lucide-react';
import {
  buildMonorepoFiles,
  buildMonorepoModules,
  generateMonorepoBootstrapScript,
  type MonorepoFile,
} from '../data/monorepoFiles';
import type { LegacyTokenConfig } from '../engine/types';
import { InlineCodeText } from './InlineCodeText';
import { LegacyConfigBar } from './LegacyConfigBar';

interface MonorepoExplorerViewProps {
  legacyConfig: LegacyTokenConfig;
  onChangeLegacyConfig: (next: LegacyTokenConfig) => void;
  onDownloadAll: () => void;
  focusFileId?: string | null;
  onConsumeFocusFile?: () => void;
}

export function MonorepoExplorerView({
  legacyConfig,
  onChangeLegacyConfig,
  onDownloadAll,
  focusFileId,
  onConsumeFocusFile,
}: MonorepoExplorerViewProps) {
  const [selectedModule, setSelectedModule] = useState<'all' | MonorepoFile['module']>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFileId, setSelectedFileId] = useState<string>(
    focusFileId ?? 'legacy-auth-properties'
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const modules = useMemo(() => buildMonorepoModules(legacyConfig), [legacyConfig]);
  const files = useMemo(() => buildMonorepoFiles(legacyConfig), [legacyConfig]);

  useEffect(() => {
    if (!focusFileId) return;
    const match = files.find((f) => f.id === focusFileId);
    if (match) {
      setSelectedModule(match.module);
      setSearchQuery('');
      setSelectedFileId(match.id);
    }
    onConsumeFocusFile?.();
  }, [focusFileId, files, onConsumeFocusFile]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((file) => {
      const moduleOk = selectedModule === 'all' || file.module === selectedModule;
      const queryOk =
        !q ||
        file.path.toLowerCase().includes(q) ||
        file.summary.toLowerCase().includes(q) ||
        file.content.toLowerCase().includes(q);
      return moduleOk && queryOk;
    });
  }, [files, selectedModule, searchQuery]);

  const activeFile =
    filteredFiles.find((f) => f.id === selectedFileId) ??
    filteredFiles[0] ??
    files[0];

  const handleCopyFile = async (file: MonorepoFile) => {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopiedId(file.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard may be restricted in headless mode; still toggle feedback cleanly
      setCopiedId(file.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    }
  };

  const scriptByteSize = useMemo(
    () => new Blob([generateMonorepoBootstrapScript(files)]).size,
    [files]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Extensible Monorepo Blueprint (<code className="text-xl font-mono">cen-auth-gateway</code>)
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Built for long-term extensibility without unnecessary design-pattern bloat: a single pure Java 21{' '}
            <code className="text-xs font-mono">AuthStrategy</code> interface + sealed{' '}
            <code className="text-xs font-mono">AuthDecision</code> contract, auto-discovered in priority order by Spring Boot’s{' '}
            <code className="text-xs font-mono">EnvoyExtAuthzGrpcService</code>.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadAll}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Download Bootstrap Script ({(scriptByteSize / 1024).toFixed(1)} KB)
        </button>
      </div>

      <LegacyConfigBar
        config={legacyConfig}
        onChange={onChangeLegacyConfig}
        compact
      />

      {/* Pragmatic Extension Boundary Overview */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Module Dependency Boundaries (Zero Unnecessary Patterns)
          </h2>
          <span className="text-xs text-slate-500">
            Java 21 · Spring Boot 3.4 / 4 · Spring Security 7 · Envoy Gateway v1.9+
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 text-xs">
          {modules.filter((m) => m.id.startsWith('modules/')).map((mod, idx) => (
            <div key={mod.id} className="border border-slate-200 rounded-md p-3.5 space-y-1">
              <div className="font-mono font-semibold text-blue-700">
                0{idx + 1}. {mod.label}
              </div>
              <p className="text-slate-600 leading-relaxed">
                <InlineCodeText text={mod.role} />
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Module Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedModule('all')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectedModule === 'all'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
            }`}
          >
            All Modules ({files.length})
          </button>
          {modules.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedModule(m.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedModule === m.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="monorepo-search" className="sr-only">
            Filter monorepo files
          </label>
          <input
            id="monorepo-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter files or symbols..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      {/* File Tree + Code Viewer */}
      <div id="monorepo-file-viewer" className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2 text-xs font-semibold text-slate-700">
            <FolderTree className="w-4 h-4 text-slate-500" />
            <span>Repository Tree</span>
          </div>
          {filteredFiles.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-xs text-slate-500">No files match "{searchQuery}".</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedModule('all');
                }}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                Reset filter
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filteredFiles.map((file) => {
                const isSelected = activeFile?.id === file.id;
                return (
                  <li key={file.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedFileId(file.id)}
                      className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                        isSelected ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <FileCode2
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? 'text-blue-700' : 'text-slate-400'
                          }`}
                        />
                        <span className="text-xs font-mono font-medium truncate">
                          {file.path.split('/').pop()}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5 pl-5.5">
                        {file.path}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          {activeFile && (
            <>
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-mono font-semibold text-slate-900 truncate">
                    {activeFile.path}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    <InlineCodeText text={activeFile.summary} />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyFile(activeFile)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedId === activeFile.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy File
                    </>
                  )}
                </button>
              </div>

              <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 text-xs text-slate-700 leading-relaxed">
                <strong className="font-semibold text-slate-900">Design Rationale:</strong>{' '}
                <InlineCodeText text={activeFile.designNote} />
              </div>

              <div className="bg-slate-950 text-slate-100 p-4 overflow-x-auto max-h-[540px] overflow-y-auto">
                <pre className="text-xs font-mono leading-relaxed">
                  {activeFile.content.split('\n').map((line, i) => (
                    <div key={i} className="table-row">
                      <span className="table-cell pr-4 text-right select-none text-slate-500 tabular-nums">
                        {i + 1}
                      </span>
                      <span className="table-cell whitespace-pre">{line}</span>
                    </div>
                  ))}
                </pre>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
