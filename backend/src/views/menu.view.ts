export function formatMenuItemImage<T extends { menu_item_image_id: string }>(
  restaurantId: string,
  menuItemId: string,
  img: T
) {
  return {
    ...img,
    url: `/api/v1/restaurants/${restaurantId}/menu/items/${menuItemId}/images/${img.menu_item_image_id}/file`,
  };
}

export function formatMenuItem<T extends { price: unknown }>(item: T) {
  return {
    ...item,
    price: Number(item.price),
  };
}

export function formatMenuItemList<
  TItem extends {
    menu_item_id: string;
    price: unknown;
    average_rating: unknown;
    review_count: unknown;
  },
  TImg extends { menu_item_image_id: string; menu_item_id: string },
>(restaurantId: string, items: TItem[], images: TImg[]) {
  const imagesByItem = new Map<string, Array<ReturnType<typeof formatMenuItemImage<TImg>>>>();

  for (const img of images) {
    const list = imagesByItem.get(img.menu_item_id) ?? [];
    list.push(formatMenuItemImage(restaurantId, img.menu_item_id, img));
    imagesByItem.set(img.menu_item_id, list);
  }

  return {
    items: items.map((item) => ({
      ...item,
      price: Number(item.price),
      average_rating: Number(item.average_rating),
      review_count: Number(item.review_count),
      images: imagesByItem.get(item.menu_item_id) ?? [],
    })),
  };
}

export function formatMenuItemDetail<
  TItem extends {
    price: unknown;
    average_rating: unknown;
    review_count: unknown;
  },
  TImg extends { menu_item_image_id: string },
>(restaurantId: string, menuItemId: string, item: TItem, images: TImg[]) {
  return {
    item: {
      ...item,
      price: Number(item.price),
      average_rating: Number(item.average_rating),
      review_count: Number(item.review_count),
      images: images.map((img) => formatMenuItemImage(restaurantId, menuItemId, img)),
    },
  };
}
