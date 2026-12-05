export interface PaginationEnvelope {
  page: number;
  limit: number;
  total: number;
}

export function formatPagination(page: number, limit: number, total: number): PaginationEnvelope {
  return {
    page,
    limit,
    total,
  };
}

export function formatErrorResponse(code: string, message: string, details?: unknown) {
  return {
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  };
}
