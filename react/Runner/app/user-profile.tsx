import { StyleSheet, View, TouchableOpacity, ScrollView, Alert } from 'react-native';
import { useState, useEffect } from 'react';
import { Image } from 'expo-image';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useHeaderTopPadding } from '@/hooks/use-header-top-padding';
import { Colors, Spacing, BorderRadius, AuroraColors } from '@/constants/theme';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { getProfileById } from '@/services/profileService';
import { getUserStats } from '@/services/statsService';
import { followUser, unfollowUser, isFollowing, getFollowerCount, getFollowingCount } from '@/services/socialService';
import { Profile, UserStats } from '@/services/supabase';
import { getCurrentUser } from '@/services/authService';
import { hasBlocked, unblockUser } from '@/services/moderationService';
import { showBlockDialog, showReportDialog } from '@/components/moderation-actions';

export default function UserProfileScreen() {
  const headerTopPadding = useHeaderTopPadding();
  const barvnaShema = useColorScheme();
  const barve = Colors[barvnaShema ?? 'light'];
  const usmerjevalnik = useRouter();
  const { userId: uporabnikId } = useLocalSearchParams<{ userId: string }>();
  
  const [profil, setProfil] = useState<Profile | null>(null);
  const [statistika, setStatistika] = useState<UserStats | null>(null);
  const [nalaganje, setNalaganje] = useState(true);
  const [sledinUporabniku, setSledinUporabniku] = useState(false);
  const [steviloSledilcev, setSteviloSledilcev] = useState(0);
  const [steviloSledim, setSteviloSledim] = useState(0);
  const [nalaganjeDejanja, setNalaganjeDejanja] = useState(false);
  const [jeMojProfil, setJeMojProfil] = useState(false);
  const [blokiran, setBlokiran] = useState(false);

  useEffect(() => {
    if (uporabnikId) {
      naloziPodatkeProfila();
    }
  }, [uporabnikId]);

  // Load all profile data in parallel – profile, stats, follow state, and counts
  const naloziPodatkeProfila = async () => {
    if (!uporabnikId) return;
    
    try {
      setNalaganje(true);
      const [rezultatProfila, rezultatStatistike, sledenje, stSledilcev, stSledim, jaz, jeBlokiran] = await Promise.all([
        getProfileById(uporabnikId),
        getUserStats(uporabnikId),
        isFollowing(uporabnikId),
        getFollowerCount(uporabnikId),
        getFollowingCount(uporabnikId),
        getCurrentUser(),
        hasBlocked(uporabnikId),
      ]);
      setJeMojProfil(jaz?.id === uporabnikId);
      setBlokiran(jeBlokiran);

      if (rezultatProfila.success && rezultatProfila.profile) {
        setProfil(rezultatProfila.profile);
      }

      if (rezultatStatistike.success && rezultatStatistike.stats) {
        setStatistika(rezultatStatistike.stats);
      }

      setSledinUporabniku(sledenje);
      setSteviloSledilcev(stSledilcev);
      setSteviloSledim(stSledim);
    } catch (napaka) {
      console.error('Error loading profile:', napaka);
      Alert.alert('Error', 'Failed to load profile');
    } finally {
      setNalaganje(false);
    }
  };

  const odpriMeniModeracije = () => {
    if (!uporabnikId || !profil) return;
    const ime = profil.display_name || profil.username;
    Alert.alert(ime, undefined, [
      { text: 'Report this runner', onPress: () => showReportDialog({ contentType: 'user', reportedUserId: uporabnikId }) },
      blokiran
        ? {
            text: `Unblock ${ime}`,
            onPress: async () => {
              const rezultat = await unblockUser(uporabnikId);
              if (rezultat.success) setBlokiran(false);
              else Alert.alert('Unblock failed', rezultat.error || 'Please try again.');
            },
          }
        : {
            text: `Block ${ime}`,
            style: 'destructive' as const,
            onPress: () =>
              showBlockDialog(uporabnikId, ime, () => {
                setBlokiran(true);
                setSledinUporabniku(false);
              }),
          },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const preklopiSledenje = async () => {
    if (!uporabnikId) return;
    
    setNalaganjeDejanja(true);
    const rezultat = sledinUporabniku ? await unfollowUser(uporabnikId) : await followUser(uporabnikId);
    setNalaganjeDejanja(false);

    if (rezultat.success) {
      setSledinUporabniku(!sledinUporabniku);
      setSteviloSledilcev(prej => sledinUporabniku ? prej - 1 : prej + 1);
    } else {
      Alert.alert('Error', rezultat.error || 'Failed to update follow status');
    }
  };

  if (nalaganje) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ThemedText type="body" variant="secondary">Loading...</ThemedText>
        </View>
      </ThemedView>
    );
  }

  if (!profil) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.errorContainer}>
          <ThemedText type="body" variant="secondary">Profile not found</ThemedText>
          <TouchableOpacity
            style={[styles.backButton, { backgroundColor: barve.primary }]}
            onPress={() => usmerjevalnik.back()}
            activeOpacity={0.7}>
            <ThemedText type="bodyBold" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary}>
              Back
            </ThemedText>
          </TouchableOpacity>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.header, {
        paddingTop: headerTopPadding,
        backgroundColor: barvnaShema === 'dark' ? barve.card : barve.backgroundSecondary,
        borderBottomWidth: 1,
        borderBottomColor: barve.border,
      }]}>
        <TouchableOpacity
          onPress={() => usmerjevalnik.back()}
          style={styles.backButtonIcon}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <IconSymbol name="chevron.left" size={24} color={barve.text} />
        </TouchableOpacity>
        <ThemedText type="h3">Profile</ThemedText>
        {jeMojProfil ? (
          <View style={{ width: 24 }} />
        ) : (
          <TouchableOpacity
            onPress={odpriMeniModeracije}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Report or block">
            <IconSymbol name="ellipsis" size={22} color={barve.text} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.profileSection}>
          {/* Profile picture */}
          <View style={styles.imageContainer}>
            {profil.avatar_url ? (
              <Image source={{ uri: profil.avatar_url }} style={styles.profileImage} />
            ) : (
              <View style={[styles.profileImagePlaceholder, { backgroundColor: barve.backgroundSecondary }]}>
                <IconSymbol name="person.fill" size={48} color={barve.primary} />
              </View>
            )}
          </View>

          {/* User info */}
          <ThemedText type="h2" style={styles.displayName}>
            {profil.display_name || profil.username}
          </ThemedText>
          <ThemedText type="body" variant="muted" style={styles.username}>
            @{profil.username}
          </ThemedText>

          {/* Location */}
          {profil.location && (
            <View style={styles.locationContainer}>
              <IconSymbol name="location.fill" size={16} color={barve.icon} />
              <ThemedText type="body" variant="muted" style={styles.locationText}>
                {profil.location}
              </ThemedText>
            </View>
          )}

          {/* Bio */}
          {profil.bio && (
            <ThemedText type="body" style={styles.bio}>
              {profil.bio}
            </ThemedText>
          )}

          {/* Follow stats */}
          <View style={styles.followStats}>
            <View style={styles.followStatItem}>
              <ThemedText type="h3" variant="primary">{steviloSledim}</ThemedText>
              <ThemedText type="bodySmall" variant="muted">Following</ThemedText>
            </View>
            <View style={[styles.statDivider, { backgroundColor: barve.border }]} />
            <View style={styles.followStatItem}>
              <ThemedText type="h3" variant="primary">{steviloSledilcev}</ThemedText>
              <ThemedText type="bodySmall" variant="muted">Followers</ThemedText>
            </View>
          </View>

          {/* Follow and message buttons */}
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[
                styles.followButton,
                {
                  backgroundColor: sledinUporabniku ? barve.backgroundSecondary : barve.primary,
                  borderWidth: 1,
                  borderColor: sledinUporabniku ? barve.border : barve.primary,
                },
                nalaganjeDejanja && { opacity: 0.6 }
              ]}
              onPress={preklopiSledenje}
              activeOpacity={0.7}
              disabled={nalaganjeDejanja}>
              <ThemedText
                type="bodyBold"
                lightColor={sledinUporabniku ? barve.text : AuroraColors.onPrimary}
                darkColor={sledinUporabniku ? barve.text : AuroraColors.onPrimary}>
                {nalaganjeDejanja ? 'Loading...' : sledinUporabniku ? 'Following' : 'Follow'}
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.messageButton,
                { borderWidth: 1, borderColor: barve.border, backgroundColor: barve.background },
              ]}
              onPress={() => uporabnikId && usmerjevalnik.push({ pathname: '/chat', params: { userId: uporabnikId } })}
              activeOpacity={0.7}>
              <IconSymbol name="paperplane.fill" size={18} color={barve.primary} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Stats section */}
        <View style={styles.statsSection}>
          <ThemedText type="h3" style={styles.sectionTitle}>Stats</ThemedText>
          <View style={styles.statsGrid}>
            <View style={[styles.statCard, {
              backgroundColor: barvnaShema === 'dark' ? barve.card : barve.backgroundSecondary,
              borderWidth: 1,
              borderColor: barve.border,
            }]}>
              <ThemedText type="h2" variant="primary">{statistika?.total_runs ?? 0}</ThemedText>
              <ThemedText type="bodySmall" variant="muted">Total runs</ThemedText>
            </View>
            <View style={[styles.statCard, {
              backgroundColor: barvnaShema === 'dark' ? barve.card : barve.backgroundSecondary,
              borderWidth: 1,
              borderColor: barve.border,
            }]}>
              <ThemedText type="h2" variant="primary">{statistika?.total_distance_km?.toFixed(1) ?? '0.0'}</ThemedText>
              <ThemedText type="bodySmall" variant="muted">Total distance (km)</ThemedText>
            </View>
          </View>
          <View style={styles.statsGrid}>
            <View style={[styles.statCard, {
              backgroundColor: barvnaShema === 'dark' ? barve.card : barve.backgroundSecondary,
              borderWidth: 1,
              borderColor: barve.border,
            }]}>
              <ThemedText type="h2" variant="primary">{statistika?.current_streak ?? 0}</ThemedText>
              <ThemedText type="bodySmall" variant="muted">Current streak</ThemedText>
            </View>
            <View style={[styles.statCard, {
              backgroundColor: barvnaShema === 'dark' ? barve.card : barve.backgroundSecondary,
              borderWidth: 1,
              borderColor: barve.border,
            }]}>
              <ThemedText type="h2" variant="primary">{statistika?.best_pace ?? '--'}</ThemedText>
              <ThemedText type="bodySmall" variant="muted">Best pace</ThemedText>
            </View>
          </View>
        </View>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.md,
    paddingHorizontal: Spacing.md,
  },
  backButtonIcon: {
    padding: Spacing.xs,
  },
  backButton: {
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    borderRadius: BorderRadius.card,
    marginTop: Spacing.md,
  },
  content: {
    flex: 1,
    padding: Spacing.md,
  },
  profileSection: {
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  imageContainer: {
    marginBottom: Spacing.md,
    width: 120,
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileImage: {
    width: 110,
    height: 110,
    borderRadius: 55,
    borderWidth: 3,
    borderColor: AuroraColors.text,
  },
  profileImagePlaceholder: {
    width: 110,
    height: 110,
    borderRadius: 55,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: AuroraColors.text,
  },
  displayName: {
    marginBottom: Spacing.xs,
  },
  username: {
    marginBottom: Spacing.sm,
  },
  locationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  locationText: {
    fontSize: 14,
  },
  bio: {
    textAlign: 'center',
    marginBottom: Spacing.md,
    paddingHorizontal: Spacing.md,
  },
  followStats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
    marginBottom: Spacing.md,
  },
  followStatItem: {
    alignItems: 'center',
  },
  statDivider: {
    width: 1,
    height: 30,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  followButton: {
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    borderRadius: BorderRadius.card,
    minWidth: 150,
    alignItems: 'center',
  },
  messageButton: {
    width: 48,
    height: 48,
    borderRadius: BorderRadius.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsSection: {
    marginTop: Spacing.md,
  },
  sectionTitle: {
    marginBottom: Spacing.md,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: Spacing.md,
    marginBottom: Spacing.md,
  },
  statCard: {
    flex: 1,
    padding: Spacing.md,
    borderRadius: BorderRadius.card,
    alignItems: 'center',
  },
});
