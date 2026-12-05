export function formatDeliveryAddressList(rows: Array<Record<string, unknown>>) {
  return { delivery_addresses: rows };
}

export function formatDeliveryAddress(row: Record<string, unknown>) {
  return { delivery_address: row };
}
