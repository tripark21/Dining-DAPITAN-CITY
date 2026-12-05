import { formatPagination } from './common.view';

export function formatPublicRestaurant<
  T extends {
    restaurant_id: string;
    average_rating: unknown;
    review_count: unknown;
    cover_image_id?: string | null;
  },
>(row: T) {
  return {
    ...row,
    average_rating: Number(row.average_rating),
    review_count: Number(row.review_count),
    cover_image_url: row.cover_image_id
      ? `/api/v1/restaurants/${row.restaurant_id}/images/${row.cover_image_id}/file`
      : null,
  };
}

export function formatPublicRestaurantList<
  T extends {
    restaurant_id: string;
    average_rating: unknown;
    review_count: unknown;
    cover_image_id?: string | null;
  },
>(rows: T[], page: number, limit: number, total: number) {
  return {
    restaurants: rows.map((row) => formatPublicRestaurant(row)),
    pagination: formatPagination(page, limit, total),
  };
}

export function formatRestaurantImage<T extends { restaurant_image_id: string }>(
  restaurantId: string,
  img: T
) {
  return {
    ...img,
    url: `/api/v1/restaurants/${restaurantId}/images/${img.restaurant_image_id}/file`,
  };
}

export function formatBusinessDocument<T extends { business_document_id: string }>(
  restaurantId: string,
  doc: T
) {
  return {
    ...doc,
    download_url: `/api/v1/restaurants/${restaurantId}/business-documents/${doc.business_document_id}/file`,
  };
}

export function formatRestaurantDetail(
  restaurantId: string,
  data: {
    restaurant: Record<string, unknown>;
    averageRating: string | number | undefined;
    reviewCount: string | number | undefined;
    images: Array<{ restaurant_image_id: string } & Record<string, unknown>>;
    operatingHours: Array<Record<string, unknown>>;
    upcomingClosures: Array<Record<string, unknown>>;
    paymentMethods: Array<
      { restaurant_payment_method_id: string; has_qr: boolean } & Record<string, unknown>
    >;
  }
) {
  return {
    restaurant: {
      ...data.restaurant,
      average_rating: Number(data.averageRating ?? 0),
      review_count: Number(data.reviewCount ?? 0),
    },
    images: data.images.map((img) => formatRestaurantImage(restaurantId, img)),
    operating_hours: data.operatingHours,
    upcoming_closures: data.upcomingClosures,
    payment_methods: data.paymentMethods.map((pm) => ({
      ...pm,
      qr_url: pm.has_qr
        ? `/api/v1/restaurants/${restaurantId}/payment-methods/${pm.restaurant_payment_method_id}/qr`
        : null,
    })),
  };
}
