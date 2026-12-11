/** Where the server lives. Set EXPO_PUBLIC_API_URL when running on a phone. */
export const API_URL: string = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787';
export const WS_URL: string = API_URL.replace(/^http/, 'ws') + '/ws';
