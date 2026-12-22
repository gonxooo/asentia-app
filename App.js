import { useState, useRef, useEffect } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, Image, ScrollView, ActivityIndicator, Animated, Platform,Alert  } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@expo/vector-icons';
import { supabase } from './supabase';
import Login from './Login';
import { decode } from 'base64-arraybuffer';
import AdminPanel from './AdminPanel';
import { useWindowDimensions } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';

// ═══════════════════════════════════════════
const USE_PRODUCTION = true; // false = localhost (desarrollo) | true = nube
const PROXY_URL = USE_PRODUCTION
  ? 'https://factura-proxy.staffgonpo.workers.dev'
  : 'http://localhost:8787';
// ═══════════════════════════════════════════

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

const TIPOS_LABEL = {
  factura_completa: 'Factura completa', factura_simplificada: 'Factura simplificada',
  factura_rectificativa: 'Factura rectificativa', factura_recapitulativa: 'Factura recapitulativa',
  factura_proforma: 'Factura proforma', presupuesto: 'Presupuesto', albaran: 'Albarán',
  pedido: 'Pedido', recibo: 'Recibo', ticket_no_fiscal: 'Ticket no fiscal', no_valida: 'No válida',
};

const parseImporte = (txt) => {
  if (!txt) return 0;
  let s = String(txt).replace(/[^\d.,-]/g, '').trim();
  if (!s) return 0;
  if (s.includes('.') && s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = s.replace(',', '.');
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
};
const fmtEuro = (n) => n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

export default function App() {
  const [image, setImage] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [history, setHistory] = useState([]);
  const [view, setView] = useState('home');
  const [detailItem, setDetailItem] = useState(null);
  const [dupWarning, setDupWarning] = useState(false);
  const [session, setSession] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [perfil, setPerfil] = useState(null);
  const [adminView, setAdminView] = useState('todas');
  const { width } = useWindowDimensions();
  const isWideScreen = width >= 900;

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(20)).current;

  const cargarHistorial = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: miPerfil } = await supabase.from('perfiles').select('*').eq('id', user.id).single();
      setPerfil(miPerfil);
      const { data: facturas, error } = await supabase
        .from('facturas')
        .select('*, perfiles:cliente_id(nombre)')
        .order('enviada_en', { ascending: false });
      if (error) throw error;
      const conImagenes = await Promise.all(facturas.map(async (f) => {
        let uri = null;
        if (f.imagen_url) {
          const { data } = await supabase.storage.from('facturas').createSignedUrl(f.imagen_url, 3600);
          uri = data?.signedUrl || null;
        }
      return {
          id: f.id, uri, emisor: f.emisor, importe: f.importe_total, tipo: f.clasificacion,
          numero: f.numero_factura, fecha_doc: f.fecha_documento, imagen_url: f.imagen_url, cif_emisor: f.cif_emisor,
          valida: f.es_valida, cliente_nombre: f.perfiles?.nombre || 'Desconocido',
          fecha: new Date(f.enviada_en).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
        };
      }));
      setHistory(conImagenes);
    } catch (e) { console.error('Error cargando historial:', e); }
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setCheckingSession(false);
      if (data.session) cargarHistorial();
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      if (s) cargarHistorial(); else { setHistory([]); setPerfil(null); }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (result && !loading) {
      fadeAnim.setValue(0); slideAnim.setValue(20);
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }),
        Animated.timing(slideAnim, { toValue: 0, duration: 400, useNativeDriver: true }),
      ]).start();
    }
  }, [result, loading]);

  // Botón atrás del navegador (solo web): en detail vuelve al historial
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (view === 'detail') {
      window.history.pushState({ view: 'detail' }, '');
      const onPopState = () => {
        setView('history');
        setDetailItem(null);
      };
      window.addEventListener('popstate', onPopState);
      return () => window.removeEventListener('popstate', onPopState);
    }
  }, [view]);

 const processAsset = (asset) => { setImage(asset); setSent(false); setDupWarning(false); analyzeInvoice(asset); };
  const pickFromGallery = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.8 });
    if (!res.canceled) processAsset(res.assets[0]);
  };
  const takePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') { alert('Necesitas dar permiso de cámara para hacer fotos'); return; }
    const res = await ImagePicker.launchCameraAsync({ base64: true, quality: 0.8 });
    if (!res.canceled) processAsset(res.assets[0]);
  };
  const pickPDF = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
      if (res.canceled) return;
      const file = res.assets[0];

      // Limitar tamaño (los Workers tienen límite de memoria)
      if (file.size && file.size > 4 * 1024 * 1024) {
        alert('El PDF es demasiado grande (máximo 4 MB). Si es un documento escaneado, prueba a hacerle una foto directamente.');
        return;
      }

      let base64;
      if (Platform.OS === 'web') {
        // En web: obtener el blob real desde la URI y leerlo
        const resp = await fetch(file.uri);
        const blob = await resp.blob();
        base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      } else {
        base64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      }

     console.log('PDF base64 empieza por:', base64 ? base64.substring(0, 20) : 'VACÍO', '| tamaño:', base64 ? base64.length : 0);
      if (!base64 || base64.length < 100) {
        alert('No se pudo leer el contenido del PDF. Prueba con otro archivo.');
        return;
      }

      // Detectar el tipo REAL del archivo por su firma
      let esPDF = base64.startsWith('JVBERi');
      let mimeReal = 'application/pdf';
      if (!esPDF) {
        if (base64.startsWith('/9j/')) mimeReal = 'image/jpeg';
        else if (base64.startsWith('iVBOR')) mimeReal = 'image/png';
        else { alert('El archivo no parece un PDF ni una imagen válida.'); return; }
      }
      const asset = { uri: file.uri, base64, mimeType: mimeReal, esPDF, nombre: file.name };
      setImage(asset); setSent(false); setDupWarning(false);
      analyzeInvoice(asset);
    } catch (e) {
      console.error('Error al elegir PDF:', e);
      alert('No se pudo leer el PDF: ' + (e.message || 'error desconocido'));
    }
  };

  const analyzeInvoice = async (asset) => {
    setLoading(true); setResult(null);
    try {
      const response = await fetch(PROXY_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-6', max_tokens: 1000,
        messages: [{ role: 'user', content: [
            asset.esPDF
              ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: asset.base64 } }
              : { type: 'image', source: { type: 'base64', media_type: asset.mimeType || 'image/jpeg', data: asset.base64 } },
            { type: 'text', text: `Eres un experto en fiscalidad española (RD 1619/2012 y normativa de la Agencia Tributaria). Analiza este documento.

═══ PASO 1: COMPRUEBA LA CALIDAD DE LA IMAGEN ═══
Antes de clasificar, evalúa si la imagen es legible. Si tiene CUALQUIERA de estos problemas que impidan leer los datos con seguridad, NO la clasifiques y marca "calidad_ok": false:
- Borrosa o desenfocada
- Demasiado oscura o con poca luz
- Reflejos o brillos que tapan texto
- Cortada (falta una parte del documento, no se ve completo)
- Muy inclinada o torcida
- Texto ilegible por cualquier motivo

Si la calidad es buena y se leen los datos, marca "calidad_ok": true y continúa.

═══ PASO 2: CLASIFICA EL DOCUMENTO ═══

VÁLIDOS (deducibles):
- "factura_completa": Factura ordinaria con NIF de emisor Y destinatario, base imponible, IVA desglosado.
- "factura_simplificada": Antiguo "ticket". CIF del emisor, importe e IVA. Válida para justificar gasto. Si incluye NIF y domicilio del destinatario, deduce IVA completo.
- "factura_rectificativa": Indica "rectificativa" y referencia a factura anterior.
- "factura_recapitulativa": Agrupa varias operaciones de un periodo.

NO VÁLIDOS (no deducibles):
- "factura_proforma": Contiene "PROFORMA"/"PRO-FORMA". Borrador previo SIN validez fiscal. Nº suele estar "[Pendiente]". NUNCA deducible.
- "presupuesto": "Presupuesto", "Cotización" u "Oferta".
- "albaran": Nota de entrega. No es factura.
- "pedido": Confirmación de pedido.
- "recibo": Justificante de pago sin desglose fiscal.
- "ticket_no_fiscal": Ticket SIN CIF del emisor o SIN IVA.
- "no_valida": Plantilla vacía, importes a cero, u otro caso.

REGLAS:
1. "PROFORMA" en cualquier parte → factura_proforma, NO válida.
2. Nº "Pendiente"/"Borrador" → NO válida.
3. El TÍTULO es la pista principal.
4. Factura simplificada (restaurante/comercio con CIF e IVA) SÍ válida aunque no tenga destinatario.
5. Albarán NO deducible aunque tenga precios.
Responde SOLO con JSON sin markdown ni backticks:
{"calidad_ok":true/false,"problema_calidad":"descripción breve del problema y qué mejorar, o null","clasificacion":"tipo_exacto o null si calidad mala","es_valida":true/false,"deduce_iva":true/false,"emisor":"nombre o null","cif_emisor":"cif o null","numero_factura":"num o null","fecha":"fecha o null","importe_total":"importe o null","desglose_iva":[{"base":"base imponible","tipo":"porcentaje de IVA (ej: 21)","cuota":"cuota de IVA"}],"cuenta_contable":"número de cuenta del PGC (ej: 628)","cuenta_nombre":"nombre de la cuenta (ej: Suministros)","aviso":"matices o null","motivo_invalida":"razón si no válida o null"}

Para "desglose_iva": incluye una entrada por cada tipo de IVA distinto que aparezca en la factura (una factura puede tener 21%, 10% y/o 4% a la vez). Si solo hay un tipo, pon una sola entrada. Si no puedes leer el desglose, pon un array vacío [].

Para "cuenta_contable" y "cuenta_nombre": según el tipo de gasto de la factura, asigna la cuenta del Plan General Contable español que corresponda. Cuentas más comunes: 600 (Compras mercaderías), 601 (Materias primas), 621 (Arrendamientos), 622 (Reparaciones), 623 (Servicios profesionales), 624 (Transportes), 625 (Seguros), 626 (Servicios bancarios), 627 (Publicidad), 628 (Suministros: luz/agua/gas/teléfono/internet), 629 (Otros servicios: material oficina, etc.). Elige la más adecuada. Si no puedes determinarla, pon "629" como genérica. Si la factura NO es válida/deducible, pon null en ambos campos.` }
          ]}]
        })
      });
      if (!response.ok) { if (response.status === 429) throw new Error('rate'); throw new Error('server'); }
      const data = await response.json();
      const text = data.content?.map(b => b.text || '').join('') || '';
      const parsed = JSON.parse(text.replace(/```json|```/g, '').trim());
      if (parsed.calidad_ok && parsed.emisor) {
        let dup = false;
        if (parsed.numero_factura) dup = history.some(h => h.numero === parsed.numero_factura && h.emisor === parsed.emisor);
        else if (parsed.importe_total && parsed.fecha) dup = history.some(h => h.emisor === parsed.emisor && h.importe === parsed.importe_total && h.fecha_doc === parsed.fecha);
        setDupWarning(dup);
      }
      setResult(parsed);
    } catch (e) {
      let msg;
      if (e.message === 'rate') msg = 'Has hecho muchas consultas seguidas. Espera unos segundos y vuelve a intentarlo.';
      else if (e.message === 'server') msg = 'El servidor no responde ahora mismo. Inténtalo de nuevo en un momento.';
      else if (e.message?.includes('JSON')) msg = 'No se pudo leer bien el documento. Prueba con una foto más clara.';
      else msg = 'Hubo un problema de conexión. Revisa tu internet e inténtalo de nuevo.';
      setResult({ error: msg });
    }
    setLoading(false);
  };

  const sendEmail = async () => {
    setSending(true);
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error('No se ha podido verificar tu sesión. Cierra sesión y vuelve a entrar.');
      const { data: perfilData, error: perfilError } = await supabase.from('perfiles').select('gestoria_id, gestorias(email_destino)').eq('id', user.id).single();
      if (perfilError || !perfilData) throw new Error('Tu usuario no está vinculado a ninguna gestoría.');
      const emailDestino = perfilData.gestorias?.email_destino || null;
      const fileName = `${perfilData.gestoria_id}/${Date.now()}.jpg`;
      const imageBytes = decode(image.base64);
      const { error: uploadError } = await supabase.storage.from('facturas').upload(fileName, imageBytes, { contentType: 'image/jpeg' });
      if (uploadError) throw uploadError;
      const response = await fetch(PROXY_URL + '/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: image.base64, mimeType: image.mimeType || 'image/jpeg', datos: result, destinatario: emailDestino }),
      });
      if (!response.ok) throw new Error('email');
      const { error: dbError } = await supabase.from('facturas').insert({
        gestoria_id: perfilData.gestoria_id, cliente_id: user.id,
        emisor: result.emisor, cif_emisor: result.cif_emisor, numero_factura: result.numero_factura,
        fecha_documento: result.fecha, importe_total: result.importe_total,
        clasificacion: result.clasificacion, es_valida: result.es_valida, imagen_url: fileName,
      });
      if (dbError) throw dbError;
      setSent(true);
      cargarHistorial();
    } catch (e) {
      console.error('ERROR AL GUARDAR:', e);
      alert('Error: ' + (e.message || JSON.stringify(e)));
    }
    setSending(false);
  };

  const reset = () => { setImage(null); setResult(null); setSent(false); setDupWarning(false); };
  const openDetail = (item) => { setDetailItem(item); setView('detail'); };
  const downloadImage = async (item) => {
    try {
      if (Platform.OS === 'web') { window.open(item.uri, '_blank'); }
      else {
        const fileUri = FileSystem.cacheDirectory + `factura-${item.id}.jpg`;
        const { uri } = await FileSystem.downloadAsync(item.uri, fileUri);
        if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri);
        else alert('No se puede compartir en este dispositivo');
      }
    } catch (e) { alert('No se pudo descargar la imagen'); }
  };
  const borrarFactura = async (item) => {
    // Confirmación
    const confirmar = Platform.OS === 'web'
      ? window.confirm(`¿Seguro que quieres borrar esta factura de "${item.emisor || 'documento'}"? Esta acción no se puede deshacer.`)
      : await new Promise((resolve) => {
          Alert.alert('Borrar factura', `¿Seguro que quieres borrar esta factura de "${item.emisor || 'documento'}"? Esta acción no se puede deshacer.`,
            [{ text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) }, { text: 'Borrar', style: 'destructive', onPress: () => resolve(true) }]);
        });
    if (!confirmar) return;

    try {
      // Borrar la imagen del Storage (si existe)
      if (item.imagen_url) {
        await supabase.storage.from('facturas').remove([item.imagen_url]);
      }
      // Borrar el registro de la base de datos
      const { error } = await supabase.from('facturas').delete().eq('id', item.id);
      if (error) throw error;

      // Volver al historial y recargar
      setView('history');
      setDetailItem(null);
      cargarHistorial();
    } catch (e) {
      console.error('Error al borrar:', e);
      alert('No se pudo borrar la factura: ' + (e.message || 'error desconocido'));
    }
  };

  const isValid = result?.es_valida;
  const badQuality = result && !result.error && result.calidad_ok === false;

  const inHistory = view === 'history' || view === 'detail';

  // Stats
  const totalFacturas = history.length;
  const totalImporte = history.reduce((s, h) => s + parseImporte(h.importe), 0);
  const numClientes = new Set(history.map(h => h.cliente_nombre)).size;
  const numValidas = history.filter(h => h.valida).length;
  const isAdmin = perfil?.rol === 'admin';
  if (checkingSession) {
    return (<View style={[styles.root, { justifyContent: 'center', alignItems: 'center' }]}><ActivityIndicator size="large" color={COLORS.primary} /></View>);
  }
  if (!session) return <Login />;
  // Admin en pantalla grande → panel de escritorio
  if (isAdmin && isWideScreen && view !== 'detail') {
    return <AdminPanel history={history} perfil={perfil} onOpenDetail={openDetail} onReload={cargarHistorial} />;
  }

  return (
    <View style={styles.root}>
      {/* HEADER */}
      <View style={styles.header}>
        <View style={styles.logoRow}>
          <Image source={require('./assets/logo.png')} style={styles.logoImg} resizeMode="contain" />
          <View style={{ flex: 1 }}>
            <Text style={styles.logoTitle}>Asentia</Text>
            <Text style={styles.logoSub}>Validación inteligente de facturas</Text>
          </View>
          <TouchableOpacity style={[styles.iconBtn, inHistory && styles.iconBtnActive]} onPress={() => setView(inHistory ? 'home' : 'history')} activeOpacity={0.7}>
            <Feather name={inHistory ? 'home' : 'clock'} size={18} color={inHistory ? COLORS.primary : COLORS.textMuted} />
            {!inHistory && history.length > 0 && (<View style={styles.badge}><Text style={styles.badgeText}>{history.length}</Text></View>)}
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={() => supabase.auth.signOut()} activeOpacity={0.7}>
            <Feather name="log-out" size={18} color={COLORS.textMuted} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

        {/* DETALLE */}
        {view === 'detail' && detailItem && (
          <View>
            <TouchableOpacity onPress={() => setView('history')} activeOpacity={0.7} style={styles.backRow}>
              <Feather name="chevron-left" size={20} color={COLORS.primary} />
              <Text style={styles.backLink}>Volver</Text>
            </TouchableOpacity>
            <View style={styles.detailImgWrap}><Image source={{ uri: detailItem.uri }} style={styles.detailImg} /></View>
            <View style={styles.dataCard}>
              {detailItem.emisor && <DataRow label="Emisor" value={detailItem.emisor} />}
              <DataRow label="Tipo" value={TIPOS_LABEL[detailItem.tipo] || detailItem.tipo} />
              {detailItem.importe && <DataRow label="Total" value={detailItem.importe} highlight />}
              <DataRow label="Enviado" value={detailItem.fecha} last />
            </View>
          {isAdmin && (
              <TouchableOpacity style={styles.btnDelete} onPress={() => borrarFactura(detailItem)} activeOpacity={0.85}>
                <Feather name="trash-2" size={18} color={COLORS.danger} />
                <Text style={styles.btnDeleteText}>Borrar factura</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* HISTORIAL */}
        {view === 'history' && (
          <View>
            {/* Stats */}
            <View style={styles.statsRow}>
              {isAdmin ? (<>
                <StatCard icon="file-text" label="Facturas" value={totalFacturas} color={COLORS.primary} />
                <StatCard icon="users" label="Clientes" value={numClientes} color={COLORS.indigo} />
                <StatCard icon="bar-chart-2" label="Total" value={fmtEuro(totalImporte)} color={COLORS.success} small />
              </>) : (<>
                <StatCard icon="file-text" label="Facturas" value={totalFacturas} color={COLORS.primary} />
                <StatCard icon="check-circle" label="Válidas" value={numValidas} color={COLORS.success} />
                <StatCard icon="bar-chart-2" label="Total" value={fmtEuro(totalImporte)} color={COLORS.indigo} small />
              </>)}
            </View>

            <Text style={styles.sectionTitle}>{isAdmin ? 'Facturas de la gestoría' : 'Mis documentos'}</Text>

            {isAdmin && (
              <View style={styles.segmented}>
                <TouchableOpacity style={[styles.segment, adminView === 'todas' && styles.segmentActive]} onPress={() => setAdminView('todas')} activeOpacity={0.7}>
                  <Text style={[styles.segmentText, adminView === 'todas' && styles.segmentTextActive]}>Todas</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.segment, adminView === 'agrupadas' && styles.segmentActive]} onPress={() => setAdminView('agrupadas')} activeOpacity={0.7}>
                  <Text style={[styles.segmentText, adminView === 'agrupadas' && styles.segmentTextActive]}>Por cliente</Text>
                </TouchableOpacity>
              </View>
            )}

            {history.length === 0 ? (
              <View style={styles.emptyState}>
                <View style={styles.emptyIconWrap}><Feather name="inbox" size={28} color={COLORS.textSoft} /></View>
                <Text style={styles.emptyText}>{isAdmin ? 'Aún no hay facturas de clientes' : 'Aún no has enviado documentos'}</Text>
              </View>
            ) : (isAdmin && adminView === 'agrupadas') ? (
              Object.entries(history.reduce((g, it) => { const k = it.cliente_nombre || 'Desconocido'; (g[k] = g[k] || []).push(it); return g; }, {}))
                .map(([cliente, items]) => (
                  <View key={cliente} style={{ marginBottom: 22 }}>
                    <View style={styles.grupoHeader}>
                      <Feather name="user" size={14} color={COLORS.primary} />
                      <Text style={styles.grupoTitulo}>{cliente}</Text>
                      <Text style={styles.grupoCount}>{items.length}</Text>
                    </View>
                    {items.map(item => <FacturaItem key={item.id} item={item} onPress={() => openDetail(item)} />)}
                  </View>
                ))
            ) : (
              history.map(item => <FacturaItem key={item.id} item={item} onPress={() => openDetail(item)} showCliente={isAdmin} />)
            )}
          </View>
        )}

        {/* HOME */}
        {view === 'home' && (
          <>
            {!image && !loading && (
              <View style={styles.uploadZone}>
                <LinearGradient colors={['#EFF6FF', '#F8FAFC']} style={styles.uploadIconCircle}>
                  <Feather name="upload-cloud" size={36} color={COLORS.primary} />
                </LinearGradient>
                <Text style={styles.uploadTitle}>Sube un documento</Text>
                <Text style={styles.uploadDesc}>Comprobamos si tu factura es válida y deducible según la normativa española</Text>
                <TouchableOpacity style={styles.btnPrimary} onPress={takePhoto} activeOpacity={0.85}>
                  <Feather name="camera" size={18} color="#fff" /><Text style={styles.btnPrimaryText}>Hacer foto</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.btnSecondary} onPress={pickFromGallery} activeOpacity={0.85}>
                  <Feather name="image" size={18} color={COLORS.text} /><Text style={styles.btnSecondaryText}>Elegir de galería</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.btnSecondary} onPress={pickPDF} activeOpacity={0.85}>
                  <Feather name="file-text" size={18} color={COLORS.text} /><Text style={styles.btnSecondaryText}>Elegir un PDF</Text>
                </TouchableOpacity>
              </View>
            )}

            {image && (
              <View style={styles.previewCard}>
                <Image source={{ uri: image.uri }} style={styles.previewImg} />
                {loading && (
                  <View style={styles.analyzingOverlay}>
                    <ActivityIndicator size="large" color="#fff" />
                    <Text style={styles.analyzingText}>Analizando documento…</Text>
                  </View>
                )}
              </View>
            )}

            {badQuality && !loading && (
              <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
                <View style={styles.qualityCard}>
                  <View style={styles.qualityIconWrap}><Feather name="alert-circle" size={30} color={COLORS.warning} /></View>
                  <Text style={styles.qualityTitle}>No se ve bien el documento</Text>
                  <Text style={styles.qualityDesc}>{result.problema_calidad || 'La imagen no es lo bastante clara para leerla con seguridad.'}</Text>
                  <View style={styles.tipsBox}>
                    <Text style={styles.tipsTitle}>Consejos para una buena foto</Text>
                    {['Busca un sitio con buena luz', 'Apoya el documento en una superficie plana', 'Que se vea entero, sin cortar bordes', 'Mantén el móvil firme y recto'].map((t, i) => (
                      <View key={i} style={styles.tipRow}><Feather name="check" size={13} color={COLORS.success} /><Text style={styles.tip}>{t}</Text></View>
                    ))}
                  </View>
                  <TouchableOpacity style={styles.btnPrimary} onPress={takePhoto} activeOpacity={0.85}>
                    <Feather name="camera" size={18} color="#fff" /><Text style={styles.btnPrimaryText}>Repetir foto</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.btnSecondary} onPress={pickFromGallery} activeOpacity={0.85}>
                    <Feather name="image" size={18} color={COLORS.text} /><Text style={styles.btnSecondaryText}>Elegir otra</Text>
                  </TouchableOpacity>
                </View>
              </Animated.View>
            )}

            {result && !result.error && !badQuality && !loading && (
              <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
                <View style={[styles.statusBanner, { backgroundColor: isValid ? COLORS.successBg : COLORS.dangerBg }]}>
                  <View style={[styles.statusIcon, { backgroundColor: isValid ? COLORS.success : COLORS.danger }]}>
                    <Feather name={isValid ? 'check' : 'x'} size={22} color="#fff" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.statusTitle, { color: isValid ? COLORS.success : COLORS.danger }]}>{isValid ? 'Documento válido' : 'No válido'}</Text>
                    <Text style={styles.statusType}>{TIPOS_LABEL[result.clasificacion] || result.clasificacion}</Text>
                  </View>
                </View>

                <View style={styles.dataCard}>
                  {result.emisor && <DataRow label="Emisor" value={result.emisor} />}
                  {result.cif_emisor && <DataRow label="CIF" value={result.cif_emisor} />}
                  {result.numero_factura && <DataRow label="Nº factura" value={result.numero_factura} />}
                  {result.fecha && <DataRow label="Fecha" value={result.fecha} />}
                  {Array.isArray(result.desglose_iva) && result.desglose_iva.length > 0 && result.desglose_iva.map((iva, i) => (
                    <DataRow key={i} label={`IVA ${iva.tipo ? iva.tipo + '%' : ''} (base ${iva.base || '—'})`} value={iva.cuota || '—'} />
                  ))}
                  {result.importe_total && <DataRow label="Total" value={result.importe_total} highlight />}
                  {result.cuenta_contable && <DataRow label="Cuenta contable" value={`${result.cuenta_contable}${result.cuenta_nombre ? ' · ' + result.cuenta_nombre : ''}`} last />}
                </View>

                {dupWarning && isValid && !sent && (
                  <Notice color={COLORS.warning} bg={COLORS.warningBg} icon="copy" text={`Ya enviaste un documento de "${result.emisor}" por ${result.importe_total}. Revisa que no sea un duplicado.`} />
                )}
                {isValid && result.deduce_iva === false && (
                  <Notice color={COLORS.warning} bg={COLORS.warningBg} icon="info" text="Justifica el gasto pero no permite deducir el IVA completo (falta el destinatario)." />
                )}
                {result.aviso && <Notice color={COLORS.warning} bg={COLORS.warningBg} icon="alert-triangle" text={result.aviso} />}
                {result.motivo_invalida && <Notice color={COLORS.danger} bg={COLORS.dangerBg} icon="x-circle" text={result.motivo_invalida} />}

                {isValid && !sent && (
                  <TouchableOpacity style={styles.btnPrimary} onPress={sendEmail} disabled={sending} activeOpacity={0.85}>
                    {sending ? <ActivityIndicator color="#fff" /> : (<><Feather name="send" size={18} color="#fff" /><Text style={styles.btnPrimaryText}>Enviar al asesor</Text></>)}
                  </TouchableOpacity>
                )}
                {sent && (
                  <View style={styles.sentBanner}>
                    <Feather name="check-circle" size={18} color={COLORS.success} />
                    <Text style={styles.sentBannerText}>Enviado correctamente</Text>
                  </View>
                )}
                <TouchableOpacity style={styles.btnGhost} onPress={reset} activeOpacity={0.7}>
                  <Text style={styles.btnGhostText}>Analizar otro documento</Text>
                </TouchableOpacity>
              </Animated.View>
            )}

            {result?.error && !loading && (
              <Animated.View style={{ opacity: fadeAnim }}>
                <View style={styles.errorCard}>
                  <View style={styles.qualityIconWrap}><Feather name="wifi-off" size={28} color={COLORS.danger} /></View>
                  <Text style={styles.errorText}>{result.error}</Text>
                </View>
                <TouchableOpacity style={styles.btnPrimary} onPress={reset} activeOpacity={0.85}>
                  <Feather name="refresh-cw" size={18} color="#fff" /><Text style={styles.btnPrimaryText}>Volver a intentar</Text>
                </TouchableOpacity>
              </Animated.View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function FacturaItem({ item, onPress, showCliente }) {
  return (
    <TouchableOpacity style={styles.historyItem} onPress={onPress} activeOpacity={0.7}>
      {item.uri ? <Image source={{ uri: item.uri }} style={styles.historyThumb} /> : <View style={[styles.historyThumb, styles.thumbPlaceholder]}><Feather name="file-text" size={18} color={COLORS.textSoft} /></View>}
      <View style={{ flex: 1 }}>
        <Text style={styles.historyEmisor} numberOfLines={1}>{item.emisor || 'Documento'}</Text>
        {showCliente
          ? <View style={styles.clienteRow}><Feather name="user" size={11} color={COLORS.primary} /><Text style={styles.clienteBadge}>{item.cliente_nombre}</Text></View>
          : <Text style={styles.historyMeta}>{TIPOS_LABEL[item.tipo] || item.tipo}</Text>}
        <Text style={styles.historyDate}>{item.fecha}</Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {item.importe && <Text style={styles.historyImporte}>{item.importe}</Text>}
        <View style={[styles.miniBadge, { backgroundColor: item.valida ? COLORS.successBg : COLORS.dangerBg }]}>
          <Text style={[styles.miniBadgeText, { color: item.valida ? COLORS.success : COLORS.danger }]}>{item.valida ? 'Válida' : 'No válida'}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

function StatCard({ icon, label, value, color, small }) {
  return (
    <View style={styles.statCard}>
      <View style={[styles.statIcon, { backgroundColor: color + '15' }]}><Feather name={icon} size={16} color={color} /></View>
      <Text style={[styles.statValue, small && { fontSize: 15 }]} numberOfLines={1}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function Notice({ color, bg, icon, text }) {
  return (
    <View style={[styles.noticeBox, { backgroundColor: bg }]}>
      <Feather name={icon} size={16} color={color} style={{ marginTop: 1 }} />
      <Text style={[styles.noticeText, { color }]}>{text}</Text>
    </View>
  );
}

function DataRow({ label, value, highlight, last }) {
  return (
    <View style={[styles.dataRow, last && { borderBottomWidth: 0 }]}>
      <Text style={styles.dataLabel}>{label}</Text>
      <Text style={[styles.dataValue, highlight && styles.dataValueHighlight]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: { backgroundColor: COLORS.card, paddingTop: 54, paddingBottom: 16, paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoWrap: { position: 'relative' },
  logoImg: { width: 44, height: 44 },
  logoBadgeText: { color: '#fff', fontSize: 24, fontWeight: '800' },
  logoCheck: { position: 'absolute', bottom: -3, right: -3, width: 18, height: 18, borderRadius: 9, backgroundColor: COLORS.success, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  logoTitle: { fontSize: 20, fontWeight: '800', color: COLORS.text, letterSpacing: -0.3 },
  logoSub: { fontSize: 11.5, color: COLORS.textMuted, marginTop: 1 },
  iconBtn: { width: 40, height: 40, borderRadius: 11, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  iconBtnActive: { backgroundColor: '#EFF6FF' },
  badge: { position: 'absolute', top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: '#fff' },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },

  scroll: { flex: 1 },
  scrollContent: { padding: 18, paddingBottom: 40, width: '100%', maxWidth: 520, alignSelf: 'center' },

  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 22 },
  statCard: { flex: 1, backgroundColor: COLORS.card, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: COLORS.border, shadowColor: '#0F172A', shadowOpacity: 0.04, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  statIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  statValue: { fontSize: 19, fontWeight: '800', color: COLORS.text, letterSpacing: -0.5 },
  statLabel: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },

  sectionTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginBottom: 14, letterSpacing: -0.3 },
  backRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  backLink: { fontSize: 15, fontWeight: '600', color: COLORS.primary },

  segmented: { flexDirection: 'row', backgroundColor: COLORS.bg, borderRadius: 12, padding: 4, marginBottom: 16, borderWidth: 1, borderColor: COLORS.border },
  segment: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  segmentActive: { backgroundColor: COLORS.card, shadowColor: '#0F172A', shadowOpacity: 0.06, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  segmentText: { fontSize: 14, fontWeight: '600', color: COLORS.textMuted },
  segmentTextActive: { color: COLORS.primary },

  emptyState: { alignItems: 'center', paddingTop: 50 },
  emptyIconWrap: { width: 64, height: 64, borderRadius: 20, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyText: { fontSize: 15, color: COLORS.textMuted },

  grupoHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  grupoTitulo: { fontSize: 15, fontWeight: '700', color: COLORS.text, flex: 1 },
  grupoCount: { fontSize: 12, fontWeight: '700', color: COLORS.primary, backgroundColor: '#EFF6FF', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' },

  historyItem: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: COLORS.card, padding: 12, borderRadius: 16, marginBottom: 10, borderWidth: 1, borderColor: COLORS.border, shadowColor: '#0F172A', shadowOpacity: 0.03, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  historyThumb: { width: 50, height: 50, borderRadius: 11, backgroundColor: COLORS.bg },
  thumbPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  historyEmisor: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  historyMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 3 },
  historyDate: { fontSize: 11, color: COLORS.textSoft, marginTop: 3 },
  clienteRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  clienteBadge: { fontSize: 12, color: COLORS.primary, fontWeight: '600' },
  historyImporte: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  miniBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7, marginTop: 5 },
  miniBadgeText: { fontSize: 10.5, fontWeight: '700' },

  detailImgWrap: { borderRadius: 18, overflow: 'hidden', marginBottom: 16, backgroundColor: '#000', borderWidth: 1, borderColor: COLORS.border },
  detailImg: { width: '100%', height: 360, resizeMode: 'contain', backgroundColor: '#000' },

  uploadZone: { alignItems: 'center', paddingTop: 36 },
  uploadIconCircle: { width: 92, height: 92, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 24 },
  uploadTitle: { fontSize: 23, fontWeight: '800', color: COLORS.text, marginBottom: 8, letterSpacing: -0.4 },
  uploadDesc: { fontSize: 14.5, color: COLORS.textMuted, textAlign: 'center', lineHeight: 21, marginBottom: 30, paddingHorizontal: 16 },

  btnPrimary: { flexDirection: 'row', gap: 9, backgroundColor: COLORS.primary, paddingVertical: 16, borderRadius: 15, alignItems: 'center', justifyContent: 'center', width: '100%', marginBottom: 11, shadowColor: COLORS.primary, shadowOpacity: 0.3, shadowRadius: 14, shadowOffset: { width: 0, height: 5 } },
  btnPrimaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  btnSecondary: { flexDirection: 'row', gap: 9, backgroundColor: COLORS.card, paddingVertical: 16, borderRadius: 15, alignItems: 'center', justifyContent: 'center', width: '100%', borderWidth: 1.5, borderColor: COLORS.borderStrong },
  btnSecondaryText: { color: COLORS.text, fontSize: 16, fontWeight: '600' },
  btnGhost: { paddingVertical: 14, alignItems: 'center', marginTop: 2 },
  btnGhostText: { color: COLORS.textMuted, fontSize: 15, fontWeight: '600' },
  btnDelete: { flexDirection: 'row', gap: 9, backgroundColor: COLORS.dangerBg, paddingVertical: 15, borderRadius: 15, alignItems: 'center', justifyContent: 'center', width: '100%', marginTop: 10, borderWidth: 1, borderColor: '#FECACA' },
  btnDeleteText: { color: COLORS.danger, fontSize: 15, fontWeight: '700' },

  previewCard: { borderRadius: 18, overflow: 'hidden', marginBottom: 20, backgroundColor: '#000', position: 'relative' },
  previewImg: { width: '100%', height: 240, resizeMode: 'cover' },
  analyzingOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(15,23,42,0.72)', alignItems: 'center', justifyContent: 'center', gap: 14 },
  analyzingText: { color: '#fff', fontSize: 16, fontWeight: '600' },

  qualityCard: { backgroundColor: COLORS.card, borderRadius: 20, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: COLORS.border, shadowColor: '#0F172A', shadowOpacity: 0.05, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  qualityIconWrap: { width: 60, height: 60, borderRadius: 18, backgroundColor: COLORS.warningBg, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  qualityTitle: { fontSize: 19, fontWeight: '800', color: COLORS.text, marginBottom: 8, textAlign: 'center' },
  qualityDesc: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', lineHeight: 20, marginBottom: 20 },
  tipsBox: { backgroundColor: COLORS.bg, borderRadius: 14, padding: 16, width: '100%', marginBottom: 20 },
  tipsTitle: { fontSize: 13, fontWeight: '700', color: COLORS.text, marginBottom: 10 },
  tipRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 7 },
  tip: { fontSize: 13, color: COLORS.textMuted, flex: 1 },

  statusBanner: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderRadius: 18, marginBottom: 14 },
  statusIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  statusTitle: { fontSize: 18, fontWeight: '800' },
  statusType: { fontSize: 12.5, color: COLORS.textMuted, marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.5, fontWeight: '600' },

  dataCard: { backgroundColor: COLORS.card, borderRadius: 18, paddingHorizontal: 4, borderWidth: 1, borderColor: COLORS.border, marginBottom: 14, shadowColor: '#0F172A', shadowOpacity: 0.03, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  dataRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  dataLabel: { fontSize: 14, color: COLORS.textMuted },
  dataValue: { fontSize: 14, color: COLORS.text, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  dataValueHighlight: { fontSize: 18, color: COLORS.primary, fontWeight: '800' },

  noticeBox: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: 14, marginBottom: 14 },
  noticeText: { fontSize: 13, lineHeight: 19, fontWeight: '500', flex: 1 },

  sentBanner: { flexDirection: 'row', gap: 9, backgroundColor: COLORS.successBg, padding: 16, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  sentBannerText: { color: COLORS.success, fontSize: 15, fontWeight: '700' },

  errorCard: { backgroundColor: COLORS.dangerBg, borderRadius: 20, padding: 24, alignItems: 'center', marginBottom: 14 },
  errorText: { fontSize: 14, color: COLORS.danger, textAlign: 'center', lineHeight: 20, fontWeight: '500' },
});