import { useRef, type ReactNode } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

export interface Column<T> {
  key: string;
  header: ReactNode;
  width: string; // CSS grid track, e.g. "minmax(180px,2fr)" or "90px"
  render: (row: T) => ReactNode;
  sortValue?: (row: T) => string | number;
  align?: 'right';
}

/**
 * Virtualized grid table: renders only visible rows so tables with tens of
 * thousands of entries stay responsive.
 */
export function VirtualTable<T>({
  rows,
  columns,
  rowKey,
  height = 'calc(100vh - 330px)',
  sort,
  onSort,
  rowClass,
  onRowClick,
  scrollToIndex,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (r: T) => string;
  height?: string;
  sort?: { key: string; dir: 1 | -1 };
  onSort?: (key: string) => void;
  rowClass?: (r: T) => string;
  onRowClick?: (r: T) => void;
  scrollToIndex?: number;
}) {
  const parent = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => parent.current, estimateSize: () => 36, overscan: 12 });
  const lastScroll = useRef<number | undefined>(undefined);
  if (scrollToIndex !== undefined && scrollToIndex >= 0 && lastScroll.current !== scrollToIndex) {
    lastScroll.current = scrollToIndex;
    setTimeout(() => v.scrollToIndex(scrollToIndex, { align: 'center' }), 0);
  }
  const template = columns.map((c) => c.width).join(' ');
  const minWidth = columns.reduce((a, c) => a + (parseInt(/(\d+)px/.exec(c.width)?.[1] ?? '80', 10) || 80), 0);
  return (
    <div ref={parent} className="overflow-auto rounded-b-lg" style={{ height, minHeight: 260 }}>
      <div style={{ minWidth }}>
        <div className="sticky top-0 z-10 grid border-b border-line bg-panel2" style={{ gridTemplateColumns: template }} role="row">
          {columns.map((c) => (
            <div
              key={c.key}
              role="columnheader"
              className={`th flex items-center gap-1 ${c.align === 'right' ? 'justify-end' : ''} ${c.sortValue && onSort ? 'cursor-pointer hover:text-fg' : ''}`}
              onClick={() => c.sortValue && onSort?.(c.key)}
            >
              {c.header}
              {sort?.key === c.key && <span className="text-accent">{sort.dir === 1 ? '▲' : '▼'}</span>}
            </div>
          ))}
        </div>
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((vi) => {
            const r = rows[vi.index];
            return (
              <div
                key={rowKey(r)}
                role="row"
                onClick={() => onRowClick?.(r)}
                className={`absolute left-0 right-0 grid items-center border-b border-line/60 text-sm hover:bg-panel2/60 ${rowClass?.(r) ?? ''} ${onRowClick ? 'cursor-pointer' : ''}`}
                style={{ transform: `translateY(${vi.start}px)`, height: vi.size, gridTemplateColumns: template }}
              >
                {columns.map((c) => (
                  <div key={c.key} className={`td min-w-0 truncate ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}>
                    {c.render(r)}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        {!rows.length && <div className="p-8 text-center text-sm text-muted">No rows match the current filters.</div>}
      </div>
    </div>
  );
}

export function useSorted<T>(rows: T[], columns: Column<T>[], sort?: { key: string; dir: 1 | -1 }): T[] {
  if (!sort) return rows;
  const col = columns.find((c) => c.key === sort.key);
  if (!col?.sortValue) return rows;
  const sv = col.sortValue;
  return [...rows].sort((a, b) => {
    const x = sv(a),
      y = sv(b);
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.dir;
  });
}
