// Shared pagination shape for the admin-list hooks (I-DB-04).
// Every admin list fetches ONE page with .range() + { count: "exact" }
// so the 1,000-row PostgREST cap can never silently truncate a list:
// the total is always known and shown to the admin.

export interface PageParams {
  /** Zero-based page. Defaults to 0. */
  page?: number;
  /** Rows per page. Defaults to 50. */
  pageSize?: number;
}

export interface PageResult<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** Resolve page/pageSize with defaults. */
export function resolvePage(params: PageParams | undefined): { page: number; pageSize: number } {
  const page = Math.max(0, params?.page ?? 0);
  const pageSize = Math.min(100, Math.max(1, params?.pageSize ?? 50));
  return { page, pageSize };
}

/** PostgREST .range() bounds for a page. */
export function pageRange(page: number, pageSize: number): { from: number; to: number } {
  return { from: page * pageSize, to: (page + 1) * pageSize - 1 };
}

/** Build the PageResult from fetched rows + the exact count. */
export function toPageResult<T>(rows: T[], total: number, page: number, pageSize: number): PageResult<T> {
  return {
    rows,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
