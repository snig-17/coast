import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fontMap } from '../src/design/fonts';
import { coastStore } from '../src/store/store';
import { loadState, loadQueue, createPersister } from '../src/store/persistence';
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
    // One writer, serialised: the store emits on every change, and two persists
    // in flight can interleave their awaits and land a later state beside an
    // earlier queue.
    const write = createPersister(asyncStorageKV);
    const unsub = coastStore.subscribe((state) => {
      // Collapsed on the way to disk: a row edited twenty times offline is one
      // pending write, so the queue stays proportional to rows touched.
      write(state.data, state.queueOwner, collapse(state.queue)).catch(
        (e) => console.error('Coast could not save to this device:', e),
      );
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
