import { formatPagination } from './common.view';

export function formatReview(review: Record<string, unknown>) {
  return { review };
}

export function formatReviewList(
  averageRating: string | number | undefined,
  reviews: Array<Record<string, unknown>>,
  page: number,
  limit: number,
  total: number
) {
  return {
    average_rating: Number(averageRating ?? 0),
    reviews,
    pagination: formatPagination(page, limit, total),
  };
}
