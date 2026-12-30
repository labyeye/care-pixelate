// Two jobs: the authenticator code after a password sign-in (route param `pendingToken`), and signing in with a
// WhatsApp code sent to the phone number, which also lifts the lock after too many wrong passwords.
import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { authAPI } from '../services/api';
import Header from '../components/Header';
import Button from '../components/Button';

export default function OTPScreen({ navigation, route }: any) {
  const { colors } = useTheme();
  const { finishLogin } = useAuth();
  const pendingToken: string | undefined = route.params?.pendingToken;
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [pick, setPick] = useState<{ token: string; people: any[] } | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const run = async (fn: () => Promise<void>) => {
    setError('');
    setLoading(true);
    try {
      await fn();
    } catch (e: any) {
      setError(e?.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const asksCode = !!pendingToken || sent;
  const submit = () =>
    run(async () => {
      if (pendingToken) {
        await finishLogin((await authAPI.verify2FA(pendingToken, code)).data);
      } else if (!sent) {
        await authAPI.loginSendOtp(phone);
        setSent(true);
      } else {
        const r = (await authAPI.loginVerifyOtp(phone, code)).data;
        if (r.requiresSelection)
          setPick({ token: r.selectionToken, people: r.choices });
        else await finishLogin(r);
      }
    });

  const inputStyle = [
    styles.input,
    {
      borderColor: colors.border,
      color: colors.text,
      backgroundColor: colors.surface,
    },
  ];

  return (
    <KeyboardAvoidingView
      style={[styles.wrap, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Header
        title={pendingToken ? 'Two-factor sign-in' : 'Sign in with OTP'}
        onBack={() => navigation.goBack()}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[styles.heading, { color: colors.text }]}>
          {pick
            ? 'Who is signing in?'
            : asksCode
              ? 'Enter the 6-digit code'
              : 'Your phone number'}
        </Text>
        <Text style={[styles.sub, { color: colors.mutedText }]}>
          {pick
            ? 'More than one account uses this number.'
            : pendingToken
              ? 'Open your authenticator app to see it.'
              : sent
                ? 'If this number is registered, the code is on its WhatsApp.'
                : "We'll send a code to your WhatsApp."}
        </Text>
        {!!error && (
          <Text style={[styles.error, { color: colors.destructive }]}>
            {error}
          </Text>
        )}

        {pick ? (
          pick.people.map(p => (
            <TouchableOpacity
              key={p.userId}
              disabled={loading}
              accessibilityRole="button"
              onPress={() =>
                run(async () =>
                  finishLogin(
                    (await authAPI.loginSelect(pick.token, p.userId)).data,
                  ),
                )
              }
              style={[
                styles.person,
                { borderColor: colors.border, backgroundColor: colors.surface },
              ]}
            >
              <Text style={[styles.personName, { color: colors.text }]}>
                {p.name}
              </Text>
              <Text style={{ color: colors.mutedText }}>
                {[
                  p.clinic,
                  p.role === 'patient'
                    ? p.patientId
                    : String(p.role).replace(/_/g, ' '),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </TouchableOpacity>
          ))
        ) : (
          <>
            {asksCode ? (
              <TextInput
                key="code"
                value={code}
                onChangeText={v => setCode(v.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                autoFocus
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                placeholder="000000"
                placeholderTextColor={colors.mutedText}
                accessibilityLabel="6-digit code"
                style={[...inputStyle, styles.code]}
              />
            ) : (
              <TextInput
                key="phone"
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                autoFocus
                placeholder="98765 43210"
                placeholderTextColor={colors.mutedText}
                accessibilityLabel="Phone number"
                style={inputStyle}
              />
            )}
            <Button
              title={asksCode ? 'Verify' : 'Send code'}
              onPress={submit}
              loading={loading}
              disabled={
                asksCode
                  ? code.length < 6
                  : phone.replace(/\D/g, '').length < 10
              }
            />
            {sent && (
              <TouchableOpacity
                onPress={() => {
                  setSent(false);
                  setCode('');
                  setError('');
                }}
                style={styles.link}
              >
                <Text style={{ color: colors.primary, fontWeight: '800' }}>
                  Change number or resend
                </Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { padding: 24 },
  heading: { fontSize: 22, fontWeight: '900' },
  sub: { fontSize: 14, marginTop: 4, marginBottom: 20 },
  error: { fontSize: 13, fontWeight: '700', marginBottom: 12 },
  input: {
    borderWidth: 2,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 50,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 16,
  },
  code: { fontSize: 22, letterSpacing: 10, textAlign: 'center' },
  person: { borderWidth: 2, borderRadius: 8, padding: 14, marginBottom: 10 },
  personName: { fontSize: 16, fontWeight: '800' },
  link: { alignItems: 'center', marginTop: 16 },
});
