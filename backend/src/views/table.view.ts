export function formatTableImage<T extends { table_image_id: string }>(
  restaurantId: string,
  tableId: string,
  img: T
) {
  return {
    ...img,
    url: `/api/v1/restaurants/${restaurantId}/tables/${tableId}/images/${img.table_image_id}/file`,
  };
}

export function formatTableList<
  TTable extends { table_id: string },
  TImg extends { table_image_id: string; table_id: string },
>(
  restaurantId: string,
  closureBlocked: boolean,
  tables: TTable[],
  images: TImg[],
  availabilityBlockedReason: string | null = null
) {
  const imagesByTable = new Map<string, Array<ReturnType<typeof formatTableImage<TImg>>>>();

  for (const img of images) {
    const list = imagesByTable.get(img.table_id) ?? [];
    list.push(formatTableImage(restaurantId, img.table_id, img));
    imagesByTable.set(img.table_id, list);
  }

  return {
    closure_blocked: closureBlocked,
    availability_blocked_reason: availabilityBlockedReason,
    tables: tables.map((t) => ({
      ...t,
      images: imagesByTable.get(t.table_id) ?? [],
    })),
  };
}

export function formatTable(table: Record<string, unknown>) {
  return { table };
}
