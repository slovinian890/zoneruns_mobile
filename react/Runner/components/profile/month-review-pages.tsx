import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { HeroSprite } from '@/components/hero-sprite';
import { RunnerAvatar, RunnerName } from '@/components/runner-look';
import { ThemedText } from '@/components/themed-text';
import { getAchievementIconName, IconSymbol } from '@/components/ui/icon-symbol';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import type { MonthReview } from '@/services/profileCardService';
import { describeDay, firstDayOfLastMonth, formatKm, formatPace, monthName, nameRun } from '@/services/runProgress';

export type MonthPageKind = 'numbers' | 'best-run' | 'territory' | 'unlocks' | 'no-runs';

/** The pages this month has something to say on, in order. */
export function getMonthPages(review: MonthReview): MonthPageKind[] {
  if (review.runs === 0) return ['no-runs'];
  const pages: MonthPageKind[] = ['numbers'];
  if (review.best_run) pages.push('best-run');
  if (review.new_tiles > 0 || review.rival) pages.push('territory');
  if (review.heroes.length > 0 || review.badges.length > 0) pages.push('unlocks');
  return pages;
}

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "5 h 12 min" */
export function formatTime(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/** "12.4 km more than in October" */
export function compareWithMonthBefore({ month, km, km_before }: Pick<MonthReview, 'month' | 'km' | 'km_before'>): string {
  const before = monthName(firstDayOfLastMonth(month));
  if (km_before <= 0) return `You didn't run in ${before}`;
  const difference = formatKm(Math.abs(km - km_before));
  if (difference === '0') return `The same as in ${before}`;
  return `${difference} km ${km > km_before ? 'more' : 'less'} than in ${before}`;
}

export function MonthReviewPage({ kind, review }: { kind: MonthPageKind; review: MonthReview }) {
  switch (kind) {
    case 'numbers':
      return <NumbersPage review={review} />;
    case 'best-run':
      return <BestRunPage review={review} />;
    case 'territory':
      return <TerritoryPage review={review} />;
    case 'unlocks':
      return <UnlocksPage review={review} />;
    case 'no-runs':
      return (
        <Page title={`A quiet ${monthName(review.month)}`}>
          <ThemedText variant="secondary">No runs that month. Your next one starts a new story.</ThemedText>
        </Page>
      );
  }
}

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.page}>
      <ThemedText type="h3" accessibilityRole="header">
        {title}
      </ThemedText>
      {children}
    </View>
  );
}

function BigNumber({ value, unit }: { value: string; unit: string }) {
  return (
    <View accessible accessibilityLabel={`${value} ${unit}`}>
      <ThemedText style={styles.bigNumber} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>
        {value}
      </ThemedText>
      <ThemedText type="h3" variant="secondary">
        {unit}
      </ThemedText>
    </View>
  );
}

function NumbersPage({ review }: { review: MonthReview }) {
  return (
    <Page title={`Your ${monthName(review.month)}`}>
      <BigNumber value={formatKm(review.km)} unit="km" />
      <ThemedText>{`${count(review.runs, 'run')} on ${count(review.active_days, 'day')}, ${formatTime(review.seconds)} in total`}</ThemedText>
      <ThemedText variant="secondary">{compareWithMonthBefore(review)}</ThemedText>
    </Page>
  );
}

function BestRunPage({ review }: { review: MonthReview }) {
  const run = review.best_run;
  if (!run) return null;
  return (
    <Page title="Your longest run">
      <BigNumber value={formatKm(run.km)} unit="km" />
      <View>
        <ThemedText type="bodyBold">{nameRun(run.title, run.date)}</ThemedText>
        <ThemedText variant="secondary">{describeDay(run.date)}</ThemedText>
      </View>
      {run.seconds > 0 && (
        <ThemedText variant="secondary">{`${formatTime(run.seconds)}, ${formatPace(run.seconds / run.km)} /km`}</ThemedText>
      )}
    </Page>
  );
}

function TerritoryPage({ review }: { review: MonthReview }) {
  const { new_tiles, rival } = review;
  return (
    <Page title="Your tiles">
      {new_tiles > 0 && <BigNumber value={String(new_tiles)} unit={new_tiles === 1 ? 'new tile' : 'new tiles'} />}
      {rival && (
        <View style={styles.rival}>
          <RunnerAvatar userId={rival.id} uri={rival.avatar_url} size={56} />
          <View style={styles.grow}>
            <ThemedText type="bodySmall" variant="secondary">
              Top rival
            </ThemedText>
            <RunnerName userId={rival.id} type="bodyBold">
              {rival.display_name || rival.username}
            </RunnerName>
            <ThemedText type="bodySmall" variant="secondary">
              {`You took ${count(rival.i_took, 'tile')}, they took ${rival.they_took}`}
            </ThemedText>
          </View>
        </View>
      )}
    </Page>
  );
}

function UnlocksPage({ review }: { review: MonthReview }) {
  return (
    <Page title="New this month">
      {review.heroes.length > 0 && (
        <View style={styles.grid}>
          {review.heroes.map((hero) => (
            <View key={hero.id} style={styles.hero} accessible accessibilityLabel={`New hero, ${hero.name}`}>
              <HeroSprite slug={hero.slug} tier={hero.tier} size={96} />
              <ThemedText type="bodyBold" style={styles.centered}>
                {hero.name}
              </ThemedText>
            </View>
          ))}
        </View>
      )}
      {review.badges.map((badge) => (
        <View key={badge.id} style={styles.badge} accessible accessibilityLabel={`New badge, ${badge.title}`}>
          <View style={styles.badgeIcon}>
            <IconSymbol name={getAchievementIconName(badge.icon)} size={20} color={AuroraColors.accentAmber} />
          </View>
          <ThemedText type="bodyBold" style={styles.grow}>
            {badge.title}
          </ThemedText>
        </View>
      ))}
    </Page>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', gap: Spacing.md, padding: Spacing.lg },
  bigNumber: { fontSize: 88, lineHeight: 100, fontWeight: '700', letterSpacing: -2, fontVariant: ['tabular-nums'] },
  grow: { flex: 1 },
  centered: { textAlign: 'center' },
  rival: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
  hero: { width: 110, alignItems: 'center', gap: Spacing.xs },
  badge: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  badgeIcon: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.primarySoft,
  },
});
