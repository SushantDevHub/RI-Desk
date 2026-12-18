/**
 * Build a symmetric pagination sequence matching `1 | 2 | 3 | ... | 12`.
 * Always preserves first page, last page, current page, and immediate neighbors.
 */
export function buildPaginationItems(currentPage = 1, totalPages = 1) {
  const safeTotal = Math.max(1, Math.trunc(Number(totalPages) || 1));
  const safePage = Math.min(Math.max(1, Math.trunc(Number(currentPage) || 1)), safeTotal);

  if (safeTotal <= 7) {
    return Array.from({ length: safeTotal }, (_, idx) => idx + 1);
  }

  if (safePage <= 2) {
    return [1, 2, 3, 'ellipsis-right', safeTotal];
  }

  if (safePage === 3) {
    return [1, 2, 3, 4, 'ellipsis-right', safeTotal];
  }

  if (safePage === 4) {
    return [1, 2, 3, 4, 5, 'ellipsis-right', safeTotal];
  }

  if (safePage >= safeTotal - 1) {
    return [1, 'ellipsis-left', safeTotal - 2, safeTotal - 1, safeTotal];
  }

  if (safePage === safeTotal - 2) {
    return [1, 'ellipsis-left', safeTotal - 3, safeTotal - 2, safeTotal - 1, safeTotal];
  }

  if (safePage === safeTotal - 3) {
    return [1, 'ellipsis-left', safeTotal - 4, safeTotal - 3, safeTotal - 2, safeTotal - 1, safeTotal];
  }

  return [1, 'ellipsis-left', safePage - 1, safePage, safePage + 1, 'ellipsis-right', safeTotal];
}

/**
 * Safely clamp currentPage and slice an array for client-side paginated tables.
 */
export function getPaginationSlice(items = [], currentPage = 1, pageSize = 10) {
  const list = Array.isArray(items) ? items : [];
  const size = Math.max(1, Math.trunc(Number(pageSize) || 10));
  const totalPages = Math.max(1, Math.ceil(list.length / size));
  const safePage = Math.min(Math.max(1, Math.trunc(Number(currentPage) || 1)), totalPages);
  const startIndex = (safePage - 1) * size;

  return {
    safePage,
    totalPages,
    startIndex,
    pagedItems: list.slice(startIndex, startIndex + size),
  };
}
