import { Fragment, useMemo } from 'react';
import { buildPaginationItems } from './paginationUtils.js';
import './TablePagination.css';

export default function TablePagination({
  currentPage = 1,
  totalPages = 1,
  onPageChange,
  className = '',
  alwaysShow = false,
  compact = false,
}) {
  const safeTotal = Math.max(1, Math.trunc(Number(totalPages) || 1));
  const safePage = Math.min(Math.max(1, Math.trunc(Number(currentPage) || 1)), safeTotal);

  const items = useMemo(
    () => buildPaginationItems(safePage, safeTotal),
    [safePage, safeTotal]
  );

  if (!alwaysShow && safeTotal <= 1) {
    return null;
  }

  function goToPage(nextPage) {
    const clamped = Math.min(Math.max(1, nextPage), safeTotal);
    if (clamped !== safePage && typeof onPageChange === 'function') {
      onPageChange(clamped);
    }
  }

  return (
    <nav
      className={`ri-pagination-bar ${compact ? 'is-compact' : ''} ${className}`.trim()}
      aria-label="Pagination"
    >
      <div className="ri-pagination-inner">
        <button
          type="button"
          className="ri-page-btn ri-page-prev"
          onClick={() => goToPage(safePage - 1)}
          disabled={safePage <= 1}
          aria-label="Previous page"
        >
          <span className="ri-page-arrow" aria-hidden="true">
            ‹
          </span>
          <span>Previous</span>
        </button>

        <div className="ri-page-numbers" role="list">
          {items.map((item, idx) => (
            <Fragment key={typeof item === 'number' ? item : item}>
              {idx > 0 && (
                <span className="ri-page-sep" aria-hidden="true">
                  |
                </span>
              )}
              {typeof item === 'number' ? (
                <button
                  type="button"
                  className={`ri-page-num ${item === safePage ? 'is-active' : ''}`}
                  aria-current={item === safePage ? 'page' : undefined}
                  aria-label={`Page ${item}`}
                  onClick={() => goToPage(item)}
                >
                  {item}
                </button>
              ) : (
                <span className="ri-page-ellipsis" aria-hidden="true">
                  ...
                </span>
              )}
            </Fragment>
          ))}
        </div>

        <button
          type="button"
          className="ri-page-btn ri-page-next"
          onClick={() => goToPage(safePage + 1)}
          disabled={safePage >= safeTotal}
          aria-label="Next page"
        >
          <span>Next</span>
          <span className="ri-page-arrow" aria-hidden="true">
            ›
          </span>
        </button>
      </div>
    </nav>
  );
}
