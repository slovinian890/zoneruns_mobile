import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getMonthPages, MonthReviewPage } from '@/components/profile/month-review-pages';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/empty-state';
import { Pressable } from '@/components/ui/pressable';
import { HeaderIconButton } from '@/components/ui/screen-header';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { getMonthReview, type MonthReview } from '@/services/profileCardService';
import { firstDayOfLastMonth, monthName } from '@/services/runProgress';
import { localDateYmd } from '@/services/runsService';

/** The left part of the screen goes back, the rest goes on. */
const BACK_ZONE = 1 / 3;

type ReviewState = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; review: MonthReview };

export default function MonthReviewScreen() {
  const params = useLocalSearchParams<{ month?: string }>();
  const [lastMonth] = useState(() => firstDayOfLastMonth(localDateYmd(new Date())));
  const month = /^\d{4}-(0[1-9]|1[0-2])-01$/.test(params.month ?? '') ? params.month! : lastMonth;

  // A link to another month starts over, so its name never stands above the old month's pages.
  return <MonthStory key={month} month={month} />;
}

function MonthStory({ month }: { month: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<ReviewState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    getMonthReview(month).then((review) => {
      if (isCurrent) setState(review ? { status: 'ready', review } : { status: 'failed' });
    });
    return () => {
      isCurrent = false;
    };
  }, [month, attempt]);

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + Spacing.sm }]}>
      <View style={styles.header}>
        <ThemedText type="bodyBold" style={styles.grow}>
          {`${monthName(month)} in review`}
        </ThemedText>
        <HeaderIconButton icon="xmark" accessibilityLabel="Close" onPress={() => router.back()} />
      </View>

      {state.status === 'loading' && (
        <View style={styles.loading}>
          <ActivityIndicator color={AuroraColors.text} accessibilityLabel="Loading your month" />
        </View>
      )}
      {state.status === 'failed' && (
        <EmptyState
          icon="calendar"
          title="Couldn't load your month"
          subtitle="Check your connection and try again."
          ctaLabel="Try again"
          onPressCta={retry}
        />
      )}
      {state.status === 'ready' && <ReviewPager review={state.review} />}
    </View>
  );
}

function ReviewPager({ review }: { review: MonthReview }) {
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const pages = useMemo(() => getMonthPages(review), [review]);
  const scrollRef = useRef<ScrollView>(null);
  const [index, setIndex] = useState(0);

  const goTo = (next: number) => {
    if (next < 0 || next >= pages.length) return;
    setIndex(next);
    scrollRef.current?.scrollTo({ x: next * width, animated: !reducedMotion });
  };

  return (
    <>
      <View style={styles.segments} accessible accessibilityLabel={`Page ${index + 1} of ${pages.length}`}>
        {pages.map((kind, i) => (
          <View key={kind} style={[styles.segment, i <= index && styles.segmentDone]} />
        ))}
      </View>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(event) => setIndex(Math.round(event.nativeEvent.contentOffset.x / width))}
        style={styles.grow}>
        {pages.map((kind, i) => (
          <View
            key={kind}
            style={{ width }}
            accessibilityElementsHidden={i !== index}
            importantForAccessibility={i === index ? 'auto' : 'no-hide-descendants'}>
            {/* Scrolls when large text or many badges don't fit. */}
            <ScrollView contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator={false}>
              {/* Not one big button for screen readers: they read the page and use the arrows below. */}
              <Pressable
                accessible={false}
                style={styles.grow}
                onPress={(event) => goTo(event.nativeEvent.pageX < width * BACK_ZONE ? i - 1 : i + 1)}>
                <MonthReviewPage kind={kind} review={review} />
              </Pressable>
            </ScrollView>
          </View>
        ))}
      </ScrollView>

      {pages.length > 1 && (
        <View style={styles.arrows}>
          {index > 0 && (
            <HeaderIconButton icon="chevron.left" accessibilityLabel="Previous page" onPress={() => goTo(index - 1)} />
          )}
          <View style={styles.grow} />
          {index < pages.length - 1 && (
            <HeaderIconButton icon="chevron.right" accessibilityLabel="Next page" onPress={() => goTo(index + 1)} />
          )}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  grow: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  segments: { flexDirection: 'row', gap: Spacing.xs, paddingHorizontal: Spacing.md, paddingTop: Spacing.sm },
  segment: { flex: 1, height: 3, borderRadius: BorderRadius.full, backgroundColor: AuroraColors.surfaceStrong },
  segmentDone: { backgroundColor: AuroraColors.primary },
  pageContent: { flexGrow: 1 },
  arrows: { flexDirection: 'row', minHeight: 44, paddingHorizontal: Spacing.md },
});
