import { useState } from 'react';
import { StyleSheet, Text, View, TextInput, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform,Image } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { supabase } from './supabase';

const COLORS = {
  bg: '#F6F8FB', card: '#FFFFFF',
  primary: '#1E40AF', primaryLight: '#3B5BDB', primaryDark: '#1A348F',
  text: '#0B1220', textMuted: '#5B6B82', textSoft: '#94A3B8',
  border: '#EBF0F6', borderStrong: '#DCE3EC',
  success: '#059669', successBg: '#ECFDF5',
  danger: '#DC2626', dangerBg: '#FEF2F2',
  warning: '#D97706', warningBg: '#FFFBEB',
  indigo: '#4F46E5', sidebar: '#0B1220', sidebarText: '#8B9AB0',
};

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPass, setShowPass] = useState(false);

  const handleLogin = async () => {
    if (!email || !password) { setError('Introduce tu email y contraseña'); return; }
    setLoading(true); setError('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setError('Email o contraseña incorrectos');
    setLoading(false);
  };

  return (
    <View style={styles.root}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.center}>
        <View style={styles.cardWrap}>
          {/* Marca */}
          <View style={styles.brand}>
            <Image source={require('./assets/logo.png')} style={styles.logoImg} resizeMode="contain" />
            <Text style={styles.title}>Asentia</Text>
            <Text style={styles.subtitle}>Validación inteligente de facturas</Text>
          </View>

          {/* Tarjeta */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Iniciar sesión</Text>
            <Text style={styles.cardSub}>Accede con tu cuenta para continuar</Text>

            <Text style={styles.label}>Email</Text>
            <View style={styles.inputWrap}>
              <Feather name="mail" size={17} color={COLORS.textSoft} />
              <TextInput
                style={styles.input} value={email} onChangeText={setEmail}
                placeholder="tu@email.com" placeholderTextColor={COLORS.textSoft}
                keyboardType="email-address" autoCapitalize="none" autoComplete="email"
              />
            </View>

            <Text style={styles.label}>Contraseña</Text>
            <View style={styles.inputWrap}>
              <Feather name="lock" size={17} color={COLORS.textSoft} />
              <TextInput
                style={styles.input} value={password} onChangeText={setPassword}
                placeholder="••••••••" placeholderTextColor={COLORS.textSoft}
                secureTextEntry={!showPass}
              />
              <TouchableOpacity onPress={() => setShowPass(!showPass)} activeOpacity={0.7}>
                <Feather name={showPass ? 'eye-off' : 'eye'} size={17} color={COLORS.textSoft} />
              </TouchableOpacity>
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <Feather name="alert-circle" size={15} color={COLORS.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <TouchableOpacity style={styles.btn} onPress={handleLogin} disabled={loading} activeOpacity={0.85}>
              {loading ? <ActivityIndicator color="#fff" /> : (<><Text style={styles.btnText}>Entrar</Text><Feather name="arrow-right" size={18} color="#fff" /></>)}
            </TouchableOpacity>
          </View>

          <Text style={styles.footer}>¿No tienes acceso? Contacta con tu gestoría.</Text>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  cardWrap: { width: '100%', maxWidth: 400 },

  brand: { alignItems: 'center', marginBottom: 28 },
  logoImg: { width: 110, height: 110, marginBottom: 14 },
  logoBadge: { width: 64, height: 64, borderRadius: 19, alignItems: 'center', justifyContent: 'center', shadowColor: COLORS.primary, shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } },
  logoBadgeText: { color: '#fff', fontSize: 34, fontWeight: '800' },
  logoCheck: { position: 'absolute', bottom: -4, right: -4, width: 24, height: 24, borderRadius: 12, backgroundColor: COLORS.success, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: COLORS.bg },
  title: { fontSize: 30, fontWeight: '800', color: COLORS.text, letterSpacing: -0.6 },
  subtitle: { fontSize: 14, color: COLORS.textMuted, marginTop: 4 },

  card: { backgroundColor: COLORS.card, borderRadius: 22, padding: 26, borderWidth: 1, borderColor: COLORS.border, shadowColor: '#0F172A', shadowOpacity: 0.06, shadowRadius: 24, shadowOffset: { width: 0, height: 8 } },
  cardTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text, letterSpacing: -0.3 },
  cardSub: { fontSize: 13.5, color: COLORS.textMuted, marginTop: 4, marginBottom: 22 },

  label: { fontSize: 13, fontWeight: '600', color: COLORS.text, marginBottom: 7, marginTop: 14 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COLORS.bg, borderRadius: 13, paddingHorizontal: 14, borderWidth: 1.5, borderColor: COLORS.borderStrong },
  input: { flex: 1, paddingVertical: 14, fontSize: 15, color: COLORS.text, outlineStyle: 'none' },

  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: COLORS.dangerBg, borderRadius: 11, padding: 12, marginTop: 16 },
  errorText: { color: COLORS.danger, fontSize: 13, fontWeight: '500', flex: 1 },

  btn: { flexDirection: 'row', gap: 9, backgroundColor: COLORS.primary, paddingVertical: 16, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 24, shadowColor: COLORS.primary, shadowOpacity: 0.3, shadowRadius: 14, shadowOffset: { width: 0, height: 5 } },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },

  footer: { fontSize: 13, color: COLORS.textMuted, textAlign: 'center', marginTop: 24 },
});