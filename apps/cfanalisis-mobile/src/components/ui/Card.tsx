import { StyleSheet, View, type ViewProps } from 'react-native';
import { colors, radius } from '@/theme/tokens';

interface Props extends ViewProps {
  tone?: 'default' | 'strong' | 'accent' | 'warning' | 'error';
  padded?: boolean;
}

export function Card({ tone = 'default', padded = true, style, ...rest }: Props) {
  return <View {...rest} style={[styles.base, styles[tone], padded && styles.padded, style]} />;
}

const styles = StyleSheet.create({
  base: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceSolid },
  padded: { padding: 14 },
  default: {},
  strong: { backgroundColor: colors.surfaceStrong },
  accent: { backgroundColor: 'rgba(247,181,0,0.06)', borderColor: colors.accentBorder },
  warning: { backgroundColor: colors.warningSoft, borderColor: 'rgba(247,181,0,0.35)' },
  error: { backgroundColor: colors.errorSoft, borderColor: 'rgba(255,77,94,0.35)' },
});
