import { Redirect, Stack } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/lib/auth-context';
import { ProveedorPro } from '@/pro/contexto';
import { ChangePasswordModal } from '@/components/account/ChangePasswordModal';
import { colors } from '@/theme/tokens';

export default function AppLayout() {
  const { user, loading } = useAuth();
  if (loading) return <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.accent} /></View>;
  if (!user) return <Redirect href="/sign-in" />;
  return (
    <ProveedorPro>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="plans" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="payment-status" options={{ animation: 'fade' }} />
        <Stack.Screen name="legal" options={{ animation: 'slide_from_right' }} />
      </Stack>
      <ChangePasswordModal />
    </ProveedorPro>
  );
}
