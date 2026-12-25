import { StyleSheet, View } from 'react-native';

import type { StorePrice } from '@/components/store-provider';
import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { MONTHLY_PLAN, PREMIUM_PLANS, YEARLY_PLAN, yearlySaving, type PremiumPlan } from '@/constants/store-products';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import * as Haptics from '@/services/haptics';

interface PlanPickerProps {
  selected: PremiumPlan;
  onSelect: (plan: PremiumPlan) => void;
  prices: Record<string, StorePrice>;
}

export function PlanPicker({ selected, onSelect, prices }: PlanPickerProps) {
  const saving = yearlySaving(prices[MONTHLY_PLAN.productId]?.amount, prices[YEARLY_PLAN.productId]?.amount);
  return (
    <View style={styles.plans} accessibilityRole="radiogroup">
      {PREMIUM_PLANS.map((plan) => {
        const isSelected = plan === selected;
        const price = prices[plan.productId]?.displayPrice;
        const badge = plan === YEARLY_PLAN && saving ? `Save ${saving}%` : null;
        return (
          <Pressable
            key={plan.productId}
            onPress={() => {
              if (isSelected) return;
              Haptics.selectionAsync();
              onSelect(plan);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={`${plan.label}, ${price ? `${price} a ${plan.period}` : 'price is loading'}${badge ? `, ${badge}` : ''}`}
            style={[styles.plan, isSelected && styles.planSelected]}>
            <View style={[styles.dot, isSelected && styles.dotSelected]} />
            <ThemedText type="bodyBold">{plan.label}</ThemedText>
            {badge && <ThemedText type="caption" style={styles.badge}>{badge}</ThemedText>}
            <View style={styles.price}>
              <ThemedText type="bodyBold">{price ?? '…'}</ThemedText>
              <ThemedText type="bodySmall" variant="secondary">a {plan.period}</ThemedText>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  plans: { gap: Spacing.sm - 2 },
  plan: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 52,
    paddingHorizontal: Spacing.md - 4,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.large,
    borderWidth: 1.5,
    borderColor: AuroraColors.border,
  },
  planSelected: { borderColor: AuroraColors.primary, backgroundColor: AuroraColors.primarySoft },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: AuroraColors.textFaint },
  dotSelected: { borderWidth: 6, borderColor: AuroraColors.primary },
  badge: { color: AuroraColors.accentAmber, fontWeight: '600' },
  price: { flexDirection: 'row', alignItems: 'baseline', gap: 5, marginLeft: 'auto' },
});
