import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fontMap } from '../src/design/fonts';
import { coastStore } from '../src/store/store';
import { loadState, loadQueue, persist } from '../src/store/persistence';
import { collapse } from '../src/store/mutations';
import { asyncStorageKV } from '../src/store/asyncStorage';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded] = useFonts(fontMap);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    // Both before the splash lifts, so the first frame is the real figures and
    // Home never renders a loading state for the spend room.
    Promise.all([loadState(asyncStorageKV), loadQueue(asyncStorageKV)])
      .then(([state, stored]) => coastStore.getState().hydrate(state, stored))
      .finally(() => setHydrated(true));
  }, []);

  useEffect(() => {
    if (fontsLoaded && hydrated) SplashScreen.hideAsync();
  }, [fontsLoaded, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    const unsub = coastStore.subscribe((state) => {
      // Collapsed on the way to disk: a row edited twenty times offline is one
      // pending write, so the queue stays proportional to rows touched. persist
      // writes the queue first, so a crash can only replay a write, never lose
      // one.
      void persist(asyncStorageKV, state.data, state.queueOwner, collapse(state.queue));
    });
    return unsub;
  }, [hydrated]);

  if (!fontsLoaded || !hydrated) return null;

  return (
    <SafeAreaProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </SafeAreaProvider>
  );
}
