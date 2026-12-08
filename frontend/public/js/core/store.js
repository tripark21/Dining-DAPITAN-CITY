const STORAGE_KEYS = {
  ACCESS_TOKEN: 'dd_access_token',
  REFRESH_TOKEN: 'dd_refresh_token',
  CART: 'dd_cart_v1',
  ACTIVE_RESTAURANT: 'dd_active_restaurant_id',
};

const hasLocalStorage = typeof globalThis !== 'undefined' && typeof globalThis.localStorage !== 'undefined';

function readStorage(key) {
  if (!hasLocalStorage) return null;
  try {
    return globalThis.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  if (!hasLocalStorage) return;
  try {
    if (value === null || value === undefined) {
      globalThis.localStorage.removeItem(key);
    } else {
      globalThis.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function loadInitialCart() {
  try {
    const raw = readStorage(STORAGE_KEYS.CART);
    if (!raw) return { restaurantId: null, restaurantName: null, items: [], mode: 'TAKEOUT', reservationId: null };
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items)) {
      return { restaurantId: null, restaurantName: null, items: [], mode: 'TAKEOUT', reservationId: null };
    }
    return parsed;
  } catch {
    return { restaurantId: null, restaurantName: null, items: [], mode: 'TAKEOUT', reservationId: null };
  }
}

const listeners = new Set();

export const store = {
  state: {
    accessToken: readStorage(STORAGE_KEYS.ACCESS_TOKEN),
    refreshToken: readStorage(STORAGE_KEYS.REFRESH_TOKEN),
    user: null,
    customerProfile: null,
    latestVerification: null,
    memberships: [],
    policies: null,
    unreadNotifications: 0,
    activeRestaurantId: readStorage(STORAGE_KEYS.ACTIVE_RESTAURANT),
    cart: loadInitialCart(),
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  emit() {
    for (const fn of listeners) {
      try {
        fn(this.state);
      } catch (err) {
        console.error('Store listener error:', err);
      }
    }
  },

  setTokens(accessToken, refreshToken) {
    this.state.accessToken = accessToken || null;
    this.state.refreshToken = refreshToken || null;
    writeStorage(STORAGE_KEYS.ACCESS_TOKEN, this.state.accessToken);
    writeStorage(STORAGE_KEYS.REFRESH_TOKEN, this.state.refreshToken);
    this.emit();
  },

  setSessionProfile(payload) {
    this.state.user = payload?.user ?? null;
    this.state.customerProfile = payload?.customer_profile ?? null;
    this.state.latestVerification = payload?.latest_verification ?? null;
    this.state.memberships = payload?.restaurant_memberships ?? [];

    if (this.state.memberships.length > 0) {
      const stillValid = this.state.memberships.some(
        (m) => m.restaurant_id === this.state.activeRestaurantId && m.is_active
      );
      if (!stillValid) {
        const firstActive = this.state.memberships.find((m) => m.is_active) || this.state.memberships[0];
        this.setActiveRestaurant(firstActive?.restaurant_id ?? null);
      }
    }
    this.emit();
  },

  setPolicies(policies) {
    this.state.policies = policies;
    this.emit();
  },

  setUnreadNotifications(count) {
    this.state.unreadNotifications = Number(count) || 0;
    this.emit();
  },

  setActiveRestaurant(restaurantId) {
    this.state.activeRestaurantId = restaurantId || null;
    writeStorage(STORAGE_KEYS.ACTIVE_RESTAURANT, this.state.activeRestaurantId);
    this.emit();
  },

  clearSession() {
    this.state.accessToken = null;
    this.state.refreshToken = null;
    this.state.user = null;
    this.state.customerProfile = null;
    this.state.latestVerification = null;
    this.state.memberships = [];
    this.state.unreadNotifications = 0;
    this.state.activeRestaurantId = null;
    writeStorage(STORAGE_KEYS.ACCESS_TOKEN, null);
    writeStorage(STORAGE_KEYS.REFRESH_TOKEN, null);
    writeStorage(STORAGE_KEYS.ACTIVE_RESTAURANT, null);
    this.clearCart();
  },

  // Shopping Cart (strictly single-restaurant scoped)
  persistCart() {
    writeStorage(STORAGE_KEYS.CART, JSON.stringify(this.state.cart));
    this.emit();
  },

  addToCart({ restaurantId, restaurantName, item, quantity = 1, mode = null, reservationId = null }) {
    const cart = this.state.cart;
    if (cart.restaurantId && cart.restaurantId !== restaurantId && cart.items.length > 0) {
      return { conflict: true, currentRestaurantName: cart.restaurantName };
    }
    cart.restaurantId = restaurantId;
    cart.restaurantName = restaurantName;
    if (mode) cart.mode = mode;
    if (reservationId !== null) cart.reservationId = reservationId;

    const existing = cart.items.find((i) => i.menu_item_id === item.menu_item_id);
    if (existing) {
      existing.quantity = Math.min(100, existing.quantity + quantity);
      existing.price = Number(item.price);
      existing.item_name = item.item_name;
      existing.image_url = item.images?.[0]?.url || existing.image_url || null;
    } else {
      cart.items.push({
        menu_item_id: item.menu_item_id,
        item_name: item.item_name,
        price: Number(item.price),
        quantity: Math.max(1, Math.min(100, quantity)),
        image_url: item.images?.[0]?.url || null,
        special_instructions: '',
      });
    }
    this.persistCart();
    return { conflict: false };
  },

  setCartMode(mode, reservationId = null) {
    this.state.cart.mode = mode;
    this.state.cart.reservationId = mode === 'DINE_IN' ? reservationId : null;
    this.persistCart();
  },

  updateCartQuantity(menuItemId, quantity) {
    if (quantity <= 0) {
      this.removeFromCart(menuItemId);
      return;
    }
    const target = this.state.cart.items.find((i) => i.menu_item_id === menuItemId);
    if (target) {
      target.quantity = Math.min(100, quantity);
      this.persistCart();
    }
  },

  updateCartItemNotes(menuItemId, notes) {
    const target = this.state.cart.items.find((i) => i.menu_item_id === menuItemId);
    if (target) {
      target.special_instructions = notes;
      this.persistCart();
    }
  },

  removeFromCart(menuItemId) {
    this.state.cart.items = this.state.cart.items.filter((i) => i.menu_item_id !== menuItemId);
    if (this.state.cart.items.length === 0) {
      this.state.cart.restaurantId = null;
      this.state.cart.restaurantName = null;
      this.state.cart.reservationId = null;
    }
    this.persistCart();
  },

  clearCart() {
    this.state.cart = {
      restaurantId: null,
      restaurantName: null,
      items: [],
      mode: 'TAKEOUT',
      reservationId: null,
    };
    this.persistCart();
  },

  getCartCount() {
    return this.state.cart.items.reduce((sum, item) => sum + item.quantity, 0);
  },

  getCartSubtotal() {
    return this.state.cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  },

  isVerifiedCustomer() {
    return (
      this.state.user?.role === 'CUSTOMER' &&
      this.state.latestVerification?.status === 'APPROVED'
    );
  },
};
