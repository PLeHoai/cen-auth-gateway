import { useCallback, useState } from 'react';
import {
  Activity,
  BookOpen,
  ClipboardList,
  Download,
  FolderGit2,
  GitBranch,
  Menu,
  Scale,
  X,
} from 'lucide-react';
import {
  buildMonorepoFiles,
  generateMonorepoBootstrapScript,
} from './data/monorepoFiles';
import {
  DEFAULT_LEGACY_TOKEN_CONFIG,
  FALLBACK_SOURCE_META,
  getEffectiveLegacyConfig,
} from './engine/gatewaySimulator';
import type { LegacyTokenConfig } from './engine/types';
import { DEFERRED_STRATEGIES, IMPLEMENTED_STRATEGIES_SUMMARY } from './data/deferredStrategies';
import { SequenceDiagramView } from './components/SequenceDiagramView';
import { RoutingSandboxView } from './components/RoutingSandboxView';
import { MonorepoExplorerView } from './components/MonorepoExplorerView';
import { TechEvaluationView } from './components/TechEvaluationView';
import { ImplementationGuideView } from './components/ImplementationGuideView';
import { ScopeBacklogView } from './components/ScopeBacklogView';

const LEGACY_CONFIG_STORAGE_KEY = 'cen-auth-gateway.legacy-token-config.v1';

function loadLegacyConfig(): LegacyTokenConfig {
  try {
    const raw = window.localStorage.getItem(LEGACY_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_LEGACY_TOKEN_CONFIG;
    const parsed = JSON.parse(raw) as Partial<LegacyTokenConfig>;
    return getEffectiveLegacyConfig(parsed);
  } catch {
    return DEFAULT_LEGACY_TOKEN_CONFIG;
  }
}

type WorkspaceTab =
  | 'flows'
  | 'routing'
  | 'monorepo'
  | 'backlog'
  | 'evaluation'
  | 'guide';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  breadcrumb: string;
  icon: typeof Activity;
}> = [
  {
    id: 'flows',
    label: 'Flow & Sequence',
    breadcrumb: 'Flow & Sequence Simulator',
    icon: Activity,
  },
  {
    id: 'routing',
    label: 'Routing & Sandbox',
    breadcrumb: 'API Routing & Sandbox',
    icon: GitBranch,
  },
  {
    id: 'monorepo',
    label: 'Monorepo',
    breadcrumb: 'Monorepo Blueprint',
    icon: FolderGit2,
  },
  {
    id: 'backlog',
    label: 'Scope & Backlog',
    breadcrumb: 'Scope & Not-Included Backlog',
    icon: ClipboardList,
  },
  {
    id: 'evaluation',
    label: 'Tech Evaluation',
    breadcrumb: 'Gateway Technology Evaluation',
    icon: Scale,
  },
  {
    id: 'guide',
    label: 'Implementation',
    breadcrumb: 'Step-by-Step Guide',
    icon: BookOpen,
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('flows');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [monorepoFocusFileId, setMonorepoFocusFileId] = useState<string | null>(null);
  const [legacyConfig, setLegacyConfig] = useState<LegacyTokenConfig>(loadLegacyConfig);

  const effectiveLegacyConfig = getEffectiveLegacyConfig(legacyConfig);
  const activeFallbackEnv = FALLBACK_SOURCE_META[effectiveLegacyConfig.fallbackSource].envValue;

  const handleChangeLegacyConfig = useCallback((next: LegacyTokenConfig) => {
    setLegacyConfig(next);
    try {
      const toPersist = getEffectiveLegacyConfig(next);
      window.localStorage.setItem(LEGACY_CONFIG_STORAGE_KEY, JSON.stringify(toPersist));
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }, []);

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  const deferredCount = DEFERRED_STRATEGIES.filter((s) => s.status === 'Deferred').length;
  const simulatedOnlyCount = DEFERRED_STRATEGIES.filter(
    (s) => s.status === 'Simulated Only'
  ).length;
  const excludedCount = DEFERRED_STRATEGIES.filter((s) => s.status === 'Excluded').length;

  const handleOpenScopeDocInRepo = useCallback(() => {
    setMonorepoFocusFileId('docs-auth-backlog');
    setActiveTab('monorepo');
  }, []);

  const handleConsumeFocusFile = useCallback(() => {
    setMonorepoFocusFileId(null);
  }, []);

  const handleDownloadMonorepo = () => {
    const script = generateMonorepoBootstrapScript(buildMonorepoFiles(effectiveLegacyConfig));
    const blob = new Blob([script], { type: 'text/x-shellscript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'bootstrap-cen-auth-gateway.sh';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setExportNotice('Downloaded bootstrap-cen-auth-gateway.sh');
    window.setTimeout(() => setExportNotice(null), 3000);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto bg-white border-r border-slate-200">
        <div className="h-14 px-5 flex items-center border-b border-slate-200">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('flows');
            }}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap"
          >
            cen-auth-gateway
          </a>
        </div>

        <nav aria-label="Primary workspace navigation" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-xs text-slate-600 space-y-4">
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900">Selected Architecture</div>
            <div className="space-y-1 leading-relaxed text-[11px]">
              <div>Edge: Envoy Gateway (K8s Gateway API)</div>
              <div>STS / Adapter: Spring Boot + Security 7</div>
              <div>
                Legacy Field:{' '}
                <code className="font-mono text-slate-900">{effectiveLegacyConfig.fieldName}</code>
              </div>
              <div>
                Fallback:{' '}
                <code className="font-mono text-slate-900">{activeFallbackEnv}</code>
              </div>
              <div>Policy: Pod-local OPA over UDS</div>
              <div>State: Redis (Sessions, BCL, Quotas)</div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-1.5">
            <div className="font-semibold text-slate-900">Auth Scope Note</div>
            <p className="text-[11px] leading-relaxed text-slate-600 tabular-nums">
              {IMPLEMENTED_STRATEGIES_SUMMARY.length} baseline strategies active ·{' '}
              {deferredCount} deferred (SAML, PAR, JWE, SLO, API Key, dynamic iss) ·{' '}
              {simulatedOnlyCount} simulated only · {excludedCount} excluded (Password Grant).
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('backlog')}
              className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
            >
              View Scope & Backlog →
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-[80vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold tracking-tight text-slate-900">
                cen-auth-gateway
              </span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = item.id === activeTab;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md cursor-pointer ${
                      active
                        ? 'bg-blue-50 text-blue-700'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 text-[11px] text-slate-600 space-y-1">
              <div className="font-semibold text-slate-900 text-xs">Auth Scope Note</div>
              <p className="leading-relaxed tabular-nums">
                {IMPLEMENTED_STRATEGIES_SUMMARY.length} active · {deferredCount} deferred ·{' '}
                {simulatedOnlyCount} simulated only · {excludedCount} excluded.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar strictly obeying clean breadcrumb + primary action contract */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 hidden sm:inline">cen-auth-gateway</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">
                {activeNav.breadcrumb}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {exportNotice && (
              <span className="text-xs text-emerald-700 font-medium hidden md:inline">
                {exportNotice}
              </span>
            )}
            <button
              type="button"
              onClick={handleDownloadMonorepo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Monorepo
            </button>
          </div>
        </header>

        {/* Active Workspace View */}
        <main id="top" className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1360px] w-full mx-auto">
          {activeTab === 'flows' && (
            <SequenceDiagramView
              legacyConfig={legacyConfig}
              onChangeLegacyConfig={handleChangeLegacyConfig}
            />
          )}
          {activeTab === 'routing' && (
            <RoutingSandboxView
              legacyConfig={legacyConfig}
              onChangeLegacyConfig={handleChangeLegacyConfig}
            />
          )}
          {activeTab === 'monorepo' && (
            <MonorepoExplorerView
              legacyConfig={legacyConfig}
              onChangeLegacyConfig={handleChangeLegacyConfig}
              onDownloadAll={handleDownloadMonorepo}
              focusFileId={monorepoFocusFileId}
              onConsumeFocusFile={handleConsumeFocusFile}
            />
          )}
          {activeTab === 'backlog' && (
            <ScopeBacklogView onOpenRepoDoc={handleOpenScopeDocInRepo} />
          )}
          {activeTab === 'evaluation' && <TechEvaluationView />}
          {activeTab === 'guide' && <ImplementationGuideView />}
        </main>
      </div>
    </div>
  );
}
