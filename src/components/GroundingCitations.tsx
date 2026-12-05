import { ChevronRight, ExternalLink, Globe } from 'lucide-react';

export interface GroundingSource {
  title: string;
  uri: string;
  domain?: string;
}

export interface GroundingResult {
  grounded: boolean;
  mode?: 'live' | 'unavailable';
  model?: string;
  kind?: 'chat' | 'bom' | 'debug';
  summary: string;
  sources: GroundingSource[];
  searchQueries: string[];
  cached?: boolean;
  latencyMs?: number;
}

interface GroundingCitationsProps {
  grounding?: GroundingResult | null;
  loading?: boolean;
  defaultOpen?: boolean;
  compact?: boolean;
}

/**
 * Non-blocking citation block hydrated asynchronously by Vertex AI Google Search Grounding
 * (`POST /api/gemini/grounding`). Renders a subtle background spinner while loading, and
 * clickable grounded web/datasheet links once resolved.
 */
export function GroundingCitations({
  grounding,
  loading = false,
  defaultOpen = false,
  compact = false,
}: GroundingCitationsProps) {
  if (loading && !grounding) {
    return (
      <div className="mt-2 flex items-center gap-1.5 border-t border-bench-hairline pt-2 font-mono text-[12px] text-bench-muted">
        <Globe className="h-3.5 w-3.5 animate-pulse text-sky-400" />
        <span>Grounding with Google Search in background...</span>
      </div>
    );
  }

  if (!grounding || (!grounding.grounded && !grounding.summary)) {
    return null;
  }

  const sourceCount = grounding.sources?.length ?? 0;
  const secLabel =
    typeof grounding.latencyMs === 'number'
      ? `${(grounding.latencyMs / 1000).toFixed(1)}s`
      : null;

  return (
    <details
      open={defaultOpen || compact}
      className="group mt-2 border-t border-bench-hairline pt-2 text-[12px] text-bench-muted"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-sky-300 transition-colors duration-200 ease-studio hover:text-sky-200">
        <span className="inline-flex items-center gap-1.5">
          <Globe className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <span>
            Grounded with Google Search
            {sourceCount > 0 ? ` (${sourceCount} source${sourceCount === 1 ? '' : 's'})` : ''}
          </span>
        </span>
        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-bench-muted">
          {grounding.cached ? 'cached' : secLabel}
          <ChevronRight className="h-3.5 w-3.5 transition-transform duration-200 ease-studio group-open:rotate-90" />
        </span>
      </summary>

      <div className="mt-1.5 space-y-1.5 border-l-2 border-sky-400/40 pl-2.5">
        {grounding.summary && (
          <p className="leading-snug text-bench-ink/90">{grounding.summary}</p>
        )}

        {grounding.sources && grounding.sources.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {grounding.sources.map((src, idx) => (
              <a
                key={`${src.uri}-${idx}`}
                href={src.uri}
                target="_blank"
                rel="noreferrer"
                title={src.title}
                className="inline-flex max-w-full items-center gap-1 rounded border border-bench-hairline bg-bench-elevated px-2 py-0.5 text-[11px] font-medium text-sky-300 transition-colors duration-200 ease-studio hover:border-sky-400/60 hover:text-sky-200"
              >
                <span className="max-w-[180px] truncate">{src.title || src.domain}</span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-80" />
              </a>
            ))}
          </div>
        )}

        {grounding.searchQueries && grounding.searchQueries.length > 0 && (
          <div className="truncate font-mono text-[11px] text-bench-muted/80">
            Queries: {grounding.searchQueries.join(' · ')}
          </div>
        )}
      </div>
    </details>
  );
}
