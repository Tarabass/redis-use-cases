// Shared by the caching endpoints (use case 1).
export const CATEGORIES = ['Electronics', 'Home', 'Garden', 'Sports', 'Toys', 'Books', 'Fashion', 'Beauty', 'Tools', 'Food']

/** Seconds a cached report lives before it is recomputed. */
export const CACHE_TTL = 60

export const reportKey = (category: string) => `cache:report:category:${category}`
