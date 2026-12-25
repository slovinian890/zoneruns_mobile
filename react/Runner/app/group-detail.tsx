import { StyleSheet, View, Alert, ScrollView, Share } from 'react-native';
import { useState, useCallback } from 'react';
import { ThemedView } from '@/components/themed-view';
import { RunnerAvatar, RunnerName } from '@/components/runner-look';
import { ThemedText } from '@/components/themed-text';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { ScreenHeader } from '@/components/ui/screen-header';
import { SkeletonPage } from '@/components/ui/skeleton';
import { Colors, Spacing, BorderRadius, AuroraColors } from '@/constants/theme';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { TouchableOpacity } from '@/components/ui/pressable';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import {
  getGroup,
  getGroupStats,
  leaveGroup,
  removeMember,
  deleteGroup,
  updateGroup,
  regenerateInviteCode,
  getMyActiveGroup,
  setActiveGroup,
} from '@/services/groupsService';
import { getCurrentUser } from '@/services/authService';
import { formatTiles, tilesFromArea } from '@/services/tiles';
import { showError, showSuccess } from '@/services/toast';
import { Group, GroupMemberStat, MyActiveGroup } from '@/services/supabase';

export default function GroupDetailScreen() {
  const barvnaShema = useColorScheme();
  const barve = Colors[barvnaShema ?? 'light'];
  const usmerjevalnik = useRouter();
  const { groupId } = useLocalSearchParams<{ groupId: string }>();

  const [skupina, setSkupina] = useState<Group | null>(null);
  const [clani, setClani] = useState<GroupMemberStat[]>([]);
  const [trenutniUporabnikId, setTrenutniUporabnikId] = useState<string | null>(null);
  const [nalaganje, setNalaganje] = useState(true);
  const [dejanjeVTeku, setDejanjeVTeku] = useState(false);
  // Which group (if any) the viewer currently takes tiles for —
  // see set_active_group / migrations/017_clan_hex_warfare.sql.
  const [mojAktivniKlan, setMojAktivniKlan] = useState<MyActiveGroup | null>(null);

  const naloziPodatke = useCallback(async () => {
    if (!groupId) return;
    const nalozi = async () => {
      const [uporabnik, rezultatSkupine, statistikaClanov, aktivniKlan] = await Promise.all([
        getCurrentUser(),
        getGroup(groupId),
        getGroupStats(groupId),
        getMyActiveGroup(),
      ]);
      setTrenutniUporabnikId(uporabnik?.id ?? null);
      if (rezultatSkupine.success && rezultatSkupine.group) setSkupina(rezultatSkupine.group);
      setClani(statistikaClanov);
      setMojAktivniKlan(aktivniKlan);
    };
    await nalozi().catch((napaka) => console.error('Error loading group:', napaka));
    setNalaganje(false);
  }, [groupId]);

  useFocusEffect(
    useCallback(() => {
      naloziPodatke();
    }, [naloziPodatke])
  );

  const jeLastnik = !!skupina && !!trenutniUporabnikId && skupina.created_by === trenutniUporabnikId;
  const jeClan = !!trenutniUporabnikId && clani.some((c) => c.user_id === trenutniUporabnikId);
  const jeAktivenZaTaKlub = !!skupina && mojAktivniKlan?.group_id === skupina.id;
  const steviloPolj = clani.reduce((v, c) => v + tilesFromArea(c.area_m2), 0);

  const obdelajPreklopAktivnegaKluba = async () => {
    if (!skupina) return;
    setDejanjeVTeku(true);
    const rezultat = await setActiveGroup(jeAktivenZaTaKlub ? null : skupina.id);
    setDejanjeVTeku(false);
    if (rezultat.success) {
      setMojAktivniKlan(jeAktivenZaTaKlub ? null : { group_id: skupina.id, name: skupina.name, color: skupina.color });
    } else {
      showError('That didn’t change', 'Check your internet and try again.');
    }
  };

  const obdelajDeljenje = async () => {
    if (!skupina) return;
    try {
      await Share.share({
        message: `Join my group "${skupina.name}" on ZoneRuns! Code: ${skupina.invite_code}`,
      });
    } catch {}
  };

  const obdelajZapustitev = () => {
    Alert.alert('Leave this group?', `You won’t see the chat of "${skupina?.name}" any more.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: async () => {
          setDejanjeVTeku(true);
          const rezultat = await leaveGroup(groupId);
          setDejanjeVTeku(false);
          if (rezultat.success) {
            usmerjevalnik.back();
          } else {
            showError('You’re still in the group', rezultat.error || 'Check your internet and try again.');
          }
        },
      },
    ]);
  };

  const obdelajOdstranitev = (clan: GroupMemberStat) => {
    Alert.alert('Remove this member?', `Remove ${clan.display_name || clan.username} from the group?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const rezultat = await removeMember(groupId, clan.user_id);
          if (rezultat.success) {
            naloziPodatke();
          } else {
            showError('They’re still in the group', rezultat.error || 'Check your internet and try again.');
          }
        },
      },
    ]);
  };

  const obdelajBrisanje = () => {
    Alert.alert('Delete this group?', `The group "${skupina?.name}" will be permanently deleted for all members. This action cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setDejanjeVTeku(true);
          const rezultat = await deleteGroup(groupId);
          setDejanjeVTeku(false);
          if (rezultat.success) {
            usmerjevalnik.back();
          } else {
            showError('The group wasn’t deleted', rezultat.error || 'Check your internet and try again.');
          }
        },
      },
    ]);
  };

  const obdelajPreklopVidnosti = async () => {
    if (!skupina) return;
    const rezultat = await updateGroup(groupId, { is_public: !skupina.is_public });
    if (rezultat.success) {
      setSkupina({ ...skupina, is_public: !skupina.is_public });
    } else {
      showError('The group didn’t change', rezultat.error || 'Check your internet and try again.');
    }
  };

  const obdelajNovoKodo = () => {
    Alert.alert('Make a new code?', 'The old code will stop working. Continue?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'New code',
        onPress: async () => {
          const rezultat = await regenerateInviteCode(groupId);
          if (rezultat.success && rezultat.code && skupina) {
            setSkupina({ ...skupina, invite_code: rezultat.code });
            showSuccess('New code', rezultat.code);
          } else {
            showError('You still have the old code', rezultat.error || 'Check your internet and try again.');
          }
        },
      },
    ]);
  };

  if (nalaganje) {
    return (
      <ThemedView style={styles.container}>
        <ScreenHeader title="Group" onBack={() => usmerjevalnik.back()} />
        <SkeletonPage start="circle" />
      </ThemedView>
    );
  }

  if (!skupina) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ThemedText type="body" variant="secondary">Group not found</ThemedText>
          <TouchableOpacity style={[styles.backButton, { backgroundColor: barve.primary }]} onPress={() => usmerjevalnik.back()} activeOpacity={0.7}>
            <ThemedText type="bodyBold" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary}>Back</ThemedText>
          </TouchableOpacity>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader
        title={skupina.name}
        onBack={() => usmerjevalnik.back()}
        actions={
          jeClan
            ? [
                {
                  icon: 'bubble.left.fill',
                  onPress: () => usmerjevalnik.push({ pathname: '/group-chat', params: { groupId: skupina.id } }),
                  accessibilityLabel: 'Group chat',
                },
              ]
            : undefined
        }
      />

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.infoSection}>
          <View style={[styles.colorDotLarge, { backgroundColor: skupina.color }]} />
          <View style={styles.badgeRow}>
            <IconSymbol name={skupina.is_public ? 'magnifyingglass' : 'lock.fill'} size={14} color={barve.textMuted} />
            <ThemedText type="caption" variant="muted" style={{ marginLeft: 4 }}>
              {skupina.is_public ? 'Public group' : 'Private group'} · {clani.length}/{skupina.member_limit} members
            </ThemedText>
          </View>
          {!!skupina.description && (
            <ThemedText type="body" variant="secondary" style={styles.description}>{skupina.description}</ThemedText>
          )}

          <View style={[styles.totalCard, { backgroundColor: barvnaShema === 'dark' ? barve.card : barve.backgroundSecondary, borderWidth: 1, borderColor: barve.border }]}>
            <IconSymbol name="hexagon.fill" size={22} color={barve.primary} />
            <View style={{ flex: 1 }}>
              <ThemedText type="h3" variant="primary">{formatTiles(steviloPolj)}</ThemedText>
              <ThemedText type="bodySmall" variant="muted">Taken by members running for this group</ThemedText>
            </View>
          </View>

          {jeClan && (
            <TouchableOpacity
              style={[
                styles.activeClanRow,
                { backgroundColor: barvnaShema === 'dark' ? barve.card : barve.backgroundSecondary, borderWidth: 1, borderColor: jeAktivenZaTaKlub ? skupina.color : barve.border },
              ]}
              onPress={obdelajPreklopAktivnegaKluba}
              disabled={dejanjeVTeku}
              activeOpacity={0.7}>
              <IconSymbol name={jeAktivenZaTaKlub ? 'checkmark.circle.fill' : 'hexagon.fill'} size={20} color={jeAktivenZaTaKlub ? skupina.color : barve.primary} />
              <View style={{ flex: 1 }}>
                <ThemedText type="bodyBold">{jeAktivenZaTaKlub ? 'You run for this group' : 'Run for this group'}</ThemedText>
                <ThemedText type="caption" variant="muted">
                  {jeAktivenZaTaKlub
                    ? 'It gets the tiles of your next runs. Tap to run for yourself again.'
                    : 'It gets the tiles of your next runs, until you switch back.'}
                </ThemedText>
              </View>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.codeRow, { backgroundColor: barvnaShema === 'dark' ? barve.card : barve.backgroundSecondary, borderWidth: 1, borderColor: barve.border }]}
            onPress={obdelajDeljenje}
            activeOpacity={0.7}>
            <View>
              <ThemedText type="caption" variant="muted">Invite code</ThemedText>
              <ThemedText type="h3" style={{ letterSpacing: 2 }}>{skupina.invite_code}</ThemedText>
            </View>
            <IconSymbol name="square.and.arrow.up" size={20} color={barve.primary} />
          </TouchableOpacity>
        </View>

        <ThemedText type="h3" style={styles.sectionTitle}>Members</ThemedText>
        {clani.map((clan) => {
          const jeTaLastnik = clan.user_id === skupina.created_by;
          return (
            <View key={clan.user_id} style={[styles.memberCard, { backgroundColor: barvnaShema === 'dark' ? barve.card : barve.background, borderWidth: 1, borderColor: barve.border }]}>
              <RunnerAvatar userId={clan.user_id} uri={clan.avatar_url} size={40} />
              <View style={{ flex: 1 }}>
                <View style={styles.groupNameRow}>
                  <RunnerName userId={clan.user_id} type="bodyBold" containerStyle={styles.memberName}>
                    {clan.display_name || clan.username}
                  </RunnerName>
                  {jeTaLastnik && <IconSymbol name="star.fill" size={12} color={barve.primary} style={{ marginLeft: 6 }} />}
                </View>
                <ThemedText type="caption" variant="muted">{formatTiles(tilesFromArea(clan.area_m2))}</ThemedText>
              </View>
              {jeLastnik && !jeTaLastnik && (
                <TouchableOpacity
                  onPress={() => obdelajOdstranitev(clan)}
                  activeOpacity={0.7}
                  style={{ padding: 6 }}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${clan.display_name || clan.username} from group`}>
                  <IconSymbol name="xmark" size={16} color={barve.textMuted} />
                </TouchableOpacity>
              )}
            </View>
          );
        })}

        {jeLastnik ? (
          <View style={styles.ownerSection}>
            <TouchableOpacity
              style={[styles.secondaryButton, { borderWidth: 1, borderColor: barve.border }]}
              onPress={obdelajPreklopVidnosti}
              activeOpacity={0.7}>
              <ThemedText type="bodyBold" variant="primary">
                {skupina.is_public ? 'Make private' : 'Make public'}
              </ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.secondaryButton, { borderWidth: 1, borderColor: barve.border }]}
              onPress={obdelajNovoKodo}
              activeOpacity={0.7}>
              <ThemedText type="bodyBold" variant="primary">New code</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.dangerButton, { borderColor: AuroraColors.danger }]}
              onPress={obdelajBrisanje}
              disabled={dejanjeVTeku}
              activeOpacity={0.7}>
              <ThemedText type="bodyBold" lightColor={AuroraColors.danger} darkColor={AuroraColors.danger}>Delete group</ThemedText>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            style={[styles.dangerButton, { borderColor: AuroraColors.danger, marginTop: Spacing.lg, marginBottom: Spacing.xl }]}
            onPress={obdelajZapustitev}
            disabled={dejanjeVTeku}
            activeOpacity={0.7}>
            <ThemedText type="bodyBold" lightColor={AuroraColors.danger} darkColor={AuroraColors.danger}>Leave group</ThemedText>
          </TouchableOpacity>
        )}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { flex: 1, padding: Spacing.md },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.md },
  backButton: { paddingVertical: Spacing.sm, paddingHorizontal: Spacing.lg, borderRadius: BorderRadius.card },
  infoSection: { alignItems: 'center', marginBottom: Spacing.lg },
  colorDotLarge: { width: 48, height: 48, borderRadius: 24, marginBottom: Spacing.sm },
  badgeRow: { flexDirection: 'row', alignItems: 'center', marginBottom: Spacing.sm },
  description: { textAlign: 'center', marginBottom: Spacing.md },
  totalCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.md, borderRadius: BorderRadius.card, width: '100%', marginBottom: Spacing.sm },
  activeClanRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.md, borderRadius: BorderRadius.card, width: '100%', marginBottom: Spacing.sm },
  codeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: Spacing.md, borderRadius: BorderRadius.card, width: '100%' },
  sectionTitle: { marginBottom: Spacing.sm },
  groupNameRow: { flexDirection: 'row', alignItems: 'center' },
  memberCard: { flexDirection: 'row', alignItems: 'center', padding: Spacing.sm, borderRadius: BorderRadius.card, marginBottom: Spacing.sm, gap: Spacing.sm },
  memberName: { flexShrink: 1 },
  ownerSection: { marginTop: Spacing.md, marginBottom: Spacing.xl, gap: Spacing.sm },
  secondaryButton: { paddingVertical: Spacing.md, borderRadius: BorderRadius.card, alignItems: 'center' },
  dangerButton: { paddingVertical: Spacing.md, borderRadius: BorderRadius.card, alignItems: 'center', borderWidth: 2 },
});
