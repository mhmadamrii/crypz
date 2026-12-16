/** True in the desktop build (Tauri): no login, no crypz API, market data straight from the exchange. */
export const DESKTOP = import.meta.env.VITE_DESKTOP === 'true'
