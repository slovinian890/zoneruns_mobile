// Jest-wide setup. AsyncStorage has no real native module in the Jest
// environment (there's no app running), so every test that touches it
// needs the library's own official mock substituted in — see
// https://react-native-async-storage.github.io/async-storage/docs/advanced/jest
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// services/supabase.ts builds a real supabase-js client at *import* time,
// which just validates these look like a URL/key (no network call) — but
// throws if they're missing. Jest's process never loads the app's real
// .env, so anything that transitively imports services/supabase.ts (e.g.
// services/territoryService.ts) needs a well-formed placeholder to import
// at all, even in a test that never touches the network.
process.env.EXPO_PUBLIC_SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://example.supabase.co';
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'test-placeholder-anon-key';
