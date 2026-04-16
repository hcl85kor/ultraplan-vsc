import { useEffect, useRef, useState } from 'react';
import { useStore } from './store';
import { searchAll, loadSession, type SearchHit, type SearchResponse } from './api';

export default function SearchModal() {
  const open = useStore((s) => s.searchOpen);
  const setSearchOpen = useStore((s) => s.setSearchOpen);
  const setSession = useStore((s) => s.setSession);
  const setSelected = useStore((s) => s.setSelected);
  const currentSessionId = useStore((s) => s.currentSession?.id ?? null);

  const [query, setQuery] = useState('');
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Focus input when opened, reset state when closed
  useEffect(() => {
    if (open) {
      setQuery('');
      setResult(null);
      setError(null);
      setCursor(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  // Debounced search on query change
  useEffect(() => {
    if (!open) return;
    if (!query.trim()) {
      setResult(null);
      return;
    }
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const r = await searchAll(query.trim());
        setResult(r);
        setCursor(0);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => clearTimeout(t);
  }, [query, open]);

  async function jumpToHit(hit: SearchHit) {
    try {
      if (hit.sessionId !== currentSessionId) {
        const s = await loadSession(hit.sessionId);
        setSession(s);
      }
      setSelected(hit.nodeId);
      setSearchOpen(false);
      // Give the canvas a moment to re-render, then scroll the target into view
      setTimeout(() => {
        const el = document.querySelector(`[data-id='${hit.nodeId}']`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!result || result.hits.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(result.hits.length - 1, c + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = result.hits[cursor];
      if (hit) jumpToHit(hit);
    }
  }

  if (!open) return null;

  return (
    <div className="perm-modal-backdrop" onClick={() => setSearchOpen(false)}>
      <div
        className="perm-modal search-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          className="search-modal__input"
          placeholder="모든 세션에서 검색… (Esc: 닫기, ↑↓: 이동, Enter: 이동)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKey}
          autoFocus
        />
        <div className="search-modal__status">
          {loading && '검색 중…'}
          {error && <span style={{ color: '#f87171' }}>오류: {error}</span>}
          {result && !loading && !error && (
            <>
              {result.hits.length}개 결과 · 세션 {result.scanned.sessions}개 · 노드 {result.scanned.nodes}개 검사
              {result.truncated && ' · 상위 100개만'}
            </>
          )}
        </div>
        <div className="search-modal__results">
          {result?.hits.map((hit, i) => (
            <button
              key={`${hit.sessionId}_${hit.nodeId}_${hit.field}_${hit.matchIndex}`}
              className={`search-hit${i === cursor ? ' active' : ''}`}
              onClick={() => jumpToHit(hit)}
              onMouseEnter={() => setCursor(i)}
            >
              <div className="search-hit__head">
                <span className="search-hit__session">{hit.sessionName}</span>
                <span className="search-hit__meta">
                  {hit.nodeType === 'question' ? '🧑' : '🤖'} ·{' '}
                  {hit.nodeState}
                  {hit.field === 'summary' ? ' · 📝' : ''}
                </span>
              </div>
              <div className="search-hit__snippet">
                <Highlighted text={hit.snippet} query={result.query} />
              </div>
            </button>
          ))}
          {result && result.hits.length === 0 && !loading && (
            <div className="search-modal__empty">결과 없음</div>
          )}
        </div>
      </div>
    </div>
  );
}

function Highlighted({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const q = query.toLowerCase();
  const lower = text.toLowerCase();
  const parts: React.ReactNode[] = [];
  let i = 0;
  while (i < text.length) {
    const idx = lower.indexOf(q, i);
    if (idx === -1) {
      parts.push(text.slice(i));
      break;
    }
    if (idx > i) parts.push(text.slice(i, idx));
    parts.push(
      <mark key={idx} className="search-hit__mark">
        {text.slice(idx, idx + q.length)}
      </mark>,
    );
    i = idx + q.length;
  }
  return <>{parts}</>;
}
