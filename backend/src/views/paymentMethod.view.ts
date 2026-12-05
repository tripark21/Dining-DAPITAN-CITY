export function formatPaymentMethod<
  T extends { restaurant_payment_method_id: string; has_qr: boolean },
>(restaurantId: string, pm: T) {
  return {
    ...pm,
    qr_url: pm.has_qr
      ? `/api/v1/restaurants/${restaurantId}/payment-methods/${pm.restaurant_payment_method_id}/qr`
      : null,
  };
}

export function formatPaymentMethodList<
  T extends { restaurant_payment_method_id: string; has_qr: boolean },
>(restaurantId: string, methods: T[]) {
  return {
    payment_methods: methods.map((pm) => formatPaymentMethod(restaurantId, pm)),
  };
}
