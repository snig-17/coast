import { useState } from 'react';
import { ScrollView, View, Pressable, TextInput, Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Transaction } from '@coast/core';
import { useCoastStore } from '../src/store/store';
import { parseAddParams, buildTransaction, entryToParams, isUnchanged } from '../src/store/addEntry';
import { Screen } from '../src/design/primitives/Screen';
import { AppText } from '../src/design/primitives/Text';
import { Money } from '../src/design/primitives/Money';
import { PillButton } from '../src/design/primitives/PillButton';
import { AmountField } from '../src/design/primitives/AmountField';
import { theme } from '../src/design/theme';

let seq = 0;

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/**
 * One screen for adding and for editing.
 *
 * With an `id` it edits that transaction; without one it adds. The form is
 * identical either way, so a second screen would be the same fields with a
 * different save handler.
 */
export default function AddEntry() {
  const params = useLocalSearchParams<{
    id?: string;
    amount?: string;
    category?: string;
    note?: string;
    merchant?: string;
  }>();
  const router = useRouter();
  const data = useCoastStore((s) => s.data);
  const addTransaction = useCoastStore((s) => s.addTransaction);
  const editTransaction = useCoastStore((s) => s.editTransaction);
  const deleteTransaction = useCoastStore((s) => s.deleteTransaction);

  const editingId = one(params.id);
  const existing = editingId ? data.transactions.find((t) => t.id === editingId) : undefined;
  const editing = existing !== undefined;

  // An id that no longer resolves means the entry was deleted. Falling through
  // to the add form would quietly turn a correction into a new purchase.
  const missing = editingId !== undefined && existing === undefined;

  const seeded = existing
    ? entryToParams(existing)
    : {
        amount: one(params.amount),
        category: one(params.category),
        note: one(params.note),
        merchant: one(params.merchant),
      };

  const [amount, setAmount] = useState(seeded.amount ?? '');
  const [note, setNote] = useState(seeded.note ?? '');
  const [categoryId, setCategoryId] = useState(
    () => parseAddParams(seeded, data.categories).categoryId,
  );

  const chips = data.categories.filter((c) => c.group === 'discretionary');
  const parsed = parseAddParams(
    { amount, category: categoryId, note, merchant: seeded.merchant },
    data.categories,
  );
  const canSave = parsed.amount > 0;

  const onSave = () => {
    if (!canSave) return;
    if (existing) {
      // Saving stamps editedAt, and a row carrying that must never be
      // overwritten by a later sync. Opening a row out of curiosity and
      // pressing save would otherwise freeze it against the feed forever.
      if (isUnchanged(existing, { amount: parsed.amount, categoryId: parsed.categoryId, note: parsed.note })) {
        router.back();
        return;
      }
      const next: Transaction = {
        ...existing,
        amount: parsed.amount,
        categoryId: parsed.categoryId,
      };
      if (parsed.note) next.note = parsed.note;
      else delete next.note;
      editTransaction(next);
      router.back();
      return;
    }
    const now = new Date();
    const dateIso = now.toISOString().slice(0, 10);
    const id = `t_${now.getTime()}_${seq++}`;
    addTransaction(buildTransaction(parsed, dateIso, id));
    router.back();
  };

  const confirmDelete = () => {
    if (!existing) return;
    const label = existing.merchant ?? existing.note ?? 'this entry';
    Alert.alert('Delete entry?', `${label} will be removed from your spending. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteTransaction(existing.id);
          router.back();
        },
      },
    ]);
  };

  if (missing) {
    return (
      <Screen>
        <View style={{ marginTop: theme.space.xl }}>
          <AppText variant="title">That entry is gone</AppText>
          <AppText variant="body" muted style={{ marginTop: theme.space.sm }}>
            It was deleted, so there is nothing left to change.
          </AppText>
          <View style={{ marginTop: theme.space.xxl }}>
            <PillButton label="CLOSE" onPress={() => router.back()} />
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: theme.space.lg }}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <AppText variant="label" muted>Cancel</AppText>
        </Pressable>
        <AppText variant="label" muted>{editing ? 'EDIT ENTRY' : 'NEW ENTRY'}</AppText>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <AppText variant="label" muted style={{ marginTop: theme.space.xl }}>AMOUNT</AppText>
        <AmountField value={amount} onChangeText={setAmount} scale="hero" />
        <AppText variant="body" muted>That's <Money pence={parsed.amount} variant="body" /></AppText>

        <AppText variant="label" muted style={{ marginTop: theme.space.xl }}>CATEGORY</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm, marginTop: theme.space.sm }}>
          {chips.map((c) => {
            const selected = c.id === categoryId;
            return (
              <Pressable
                key={c.id}
                onPress={() => setCategoryId(c.id)}
                style={{ borderRadius: theme.radius.pill, paddingVertical: theme.space.sm, paddingHorizontal: theme.space.lg, backgroundColor: selected ? theme.text : theme.card }}
              >
                <AppText variant="label" style={{ color: selected ? theme.onDark : theme.text }}>{c.name}</AppText>
              </Pressable>
            );
          })}
        </View>

        <AppText variant="label" muted style={{ marginTop: theme.space.xl }}>NOTE</AppText>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="Optional"
          placeholderTextColor={theme.textMuted}
          style={{ fontFamily: theme.type.body.family, fontSize: theme.type.body.size, color: theme.text, borderBottomWidth: 1, borderBottomColor: theme.line, paddingVertical: theme.space.sm }}
        />

        <View style={{ marginTop: theme.space.xxl, opacity: canSave ? 1 : 0.4 }}>
          <PillButton label={editing ? 'SAVE CHANGES' : 'SAVE ENTRY'} onPress={onSave} />
        </View>

        {editing ? (
          <Pressable
            onPress={confirmDelete}
            hitSlop={12}
            accessibilityRole="button"
            style={{ marginTop: theme.space.xl, alignItems: 'center', paddingVertical: theme.space.md }}
          >
            <AppText variant="label" style={{ color: theme.overPace }}>DELETE ENTRY</AppText>
          </Pressable>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
