import { useState, useMemo } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, Image, ScrollView, TextInput, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { supabase } from './supabase';
import * as XLSX from 'xlsx';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';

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

const MENU = [
  { id: 'inicio', label: 'Inicio', icon: 'home' },
  { id: 'facturas', label: 'Facturas', icon: 'file-text' },
  { id: 'clientes', label: 'Clientes', icon: 'users' },
  { id: 'exportar', label: 'Exportar', icon: 'download' },
];

export default function AdminPanel({ history, perfil, onOpenDetail, onReload }) {
  const [seccion, setSeccion] = useState('inicio');
  const [clienteFiltro, setClienteFiltro] = useState('todos'); // 'todos' o nombre de cliente
  const [busqueda, setBusqueda] = useState('');

  // ─── Cálculos de stats ───
  const stats = useMemo(() => {
    const total = history.length;
    const validas = history.filter(h => h.valida).length;
    const noValidas = total - validas;
    const importeTotal = history.reduce((s, h) => s + parseImporte(h.importe), 0);
    const clientes = [...new Set(history.map(h => h.cliente_nombre))];

    const meses = {};
    history.forEach(h => {
      const partes = h.fecha?.split(',')[0]?.split('/');
      if (partes && partes.length === 3) {
        const key = `${partes[1]}/${partes[2]}`;
        meses[key] = (meses[key] || 0) + 1;
      }
    });

    const porCliente = {};
    history.forEach(h => {
      const k = h.cliente_nombre || 'Desconocido';
      if (!porCliente[k]) porCliente[k] = { nombre: k, count: 0, importe: 0, validas: 0 };
      porCliente[k].count++;
      porCliente[k].importe += parseImporte(h.importe);
      if (h.valida) porCliente[k].validas++;
    });

    return { total, validas, noValidas, importeTotal, clientes, meses, porCliente: Object.values(porCliente) };
  }, [history]);

  // ─── Facturas filtradas (por cliente + búsqueda) ───
  const facturasFiltradas = useMemo(() => {
    let f = history;
    if (clienteFiltro !== 'todos') f = f.filter(h => h.cliente_nombre === clienteFiltro);
    if (busqueda.trim()) {
      const q = busqueda.toLowerCase().trim();
      f = f.filter(h =>
        (h.emisor || '').toLowerCase().includes(q) ||
        (h.cliente_nombre || '').toLowerCase().includes(q)
      );
    }
    return f;
  }, [history, clienteFiltro, busqueda]);

  // Ir a un cliente concreto desde la sección Clientes
  const verClienteEnFacturas = (nombre) => {
    setClienteFiltro(nombre);
    setBusqueda('');
    setSeccion('facturas');
  };

  const exportarExcel = async () => {
    const validas = history.filter(h => h.valida);
    if (validas.length === 0) { alert('No hay facturas válidas para exportar'); return; }

    const normalizarFecha = (txt) => {
      if (!txt) return '';
      const nums = String(txt).match(/\d+/g);
      if (!nums || nums.length < 3) return txt;
      let [a, b, c] = nums;
      if (a.length === 4) { const dia = c.padStart(2,'0'), mes = b.padStart(2,'0'); return `${dia}/${mes}/${a}`; }
      const dia = a.padStart(2,'0'), mes = b.padStart(2,'0');
      let anio = c; if (anio.length === 2) anio = '20' + anio;
      return `${dia}/${mes}/${anio}`;
    };

    const filas = validas.map(f => ({
      'Fecha factura': normalizarFecha(f.fecha_doc),
      'Nº factura': f.numero || '',
      'NIF': f.cif_emisor || '',
      'Nombre': f.emisor || '',
      'Total factura': parseImporte(f.importe),
      'Concepto asiento': `Factura ${f.emisor || ''}`.trim(),
    }));

    const ws = XLSX.utils.json_to_sheet(filas);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Facturas');

    const hoy = new Date().toLocaleDateString('es-ES').replace(/\//g, '-');
    const nombreArchivo = `facturas-asentia-${hoy}.xlsx`;

    if (Platform.OS === 'web') {
      XLSX.writeFile(wb, nombreArchivo);
    } else {
      const wbout = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
      const uri = FileSystem.cacheDirectory + nombreArchivo;
      await FileSystem.writeAsStringAsync(uri, wbout, { encoding: FileSystem.EncodingType.Base64 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri);
      else alert('No se puede compartir en este dispositivo');
    }
  };

  return (
    <View style={styles.root}>
      {/* ───── SIDEBAR ───── */}
      <View style={styles.sidebar}>
        <View style={styles.sidebarLogo}>
          <Image source={require('./assets/logo.png')} style={styles.logoImg} resizeMode="contain" />
          <Text style={styles.sidebarTitle}>Asentia</Text>
        </View>

        <View style={styles.menuList}>
          {MENU.map(m => (
            <TouchableOpacity key={m.id} style={[styles.menuItem, seccion === m.id && styles.menuItemActive]} onPress={() => setSeccion(m.id)} activeOpacity={0.7}>
              <Feather name={m.icon} size={18} color={seccion === m.id ? '#fff' : COLORS.sidebarText} />
              <Text style={[styles.menuLabel, seccion === m.id && styles.menuLabelActive]}>{m.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.sidebarFooter}>
          <View style={styles.userRow}>
            <View style={styles.userAvatar}><Text style={styles.userAvatarText}>{(perfil?.nombre || 'A')[0].toUpperCase()}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.userName} numberOfLines={1}>{perfil?.nombre || 'Admin'}</Text>
              <Text style={styles.userRole}>Administrador</Text>
            </View>
          </View>
          <TouchableOpacity style={styles.logoutRow} onPress={() => supabase.auth.signOut()} activeOpacity={0.7}>
            <Feather name="log-out" size={16} color={COLORS.sidebarText} />
            <Text style={styles.logoutLabel}>Cerrar sesión</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ───── CONTENIDO ───── */}
      <ScrollView style={styles.content} contentContainerStyle={styles.contentInner}>
        {/* Topbar */}
        <View style={styles.topbar}>
          <View>
            <Text style={styles.pageTitle}>{MENU.find(m => m.id === seccion)?.label}</Text>
            <Text style={styles.pageSub}>{new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</Text>
          </View>
          <TouchableOpacity style={styles.reloadBtn} onPress={onReload} activeOpacity={0.7}>
            <Feather name="refresh-cw" size={16} color={COLORS.primary} />
            <Text style={styles.reloadText}>Actualizar</Text>
          </TouchableOpacity>
        </View>

        {/* ═══ INICIO ═══ */}
        {seccion === 'inicio' && (
          <View>
            <View style={styles.kpiRow}>
              <KpiCard icon="file-text" label="Facturas totales" value={stats.total} color={COLORS.primary} />
              <KpiCard icon="check-circle" label="Válidas" value={stats.validas} color={COLORS.success} />
              <KpiCard icon="x-circle" label="No válidas" value={stats.noValidas} color={COLORS.danger} />
              <KpiCard icon="users" label="Clientes" value={stats.clientes.length} color={COLORS.indigo} />
            </View>

            <View style={styles.twoCol}>
              <View style={[styles.panel, { flex: 2 }]}>
                <Text style={styles.panelTitle}>Facturas por mes</Text>
                <BarChart meses={stats.meses} />
              </View>
              <View style={[styles.panel, { flex: 1 }]}>
                <Text style={styles.panelTitle}>Resumen</Text>
                <View style={styles.resumenRow}><Text style={styles.resumenLabel}>Importe total</Text><Text style={styles.resumenValue}>{fmtEuro(stats.importeTotal)}</Text></View>
                <View style={styles.resumenRow}><Text style={styles.resumenLabel}>Media por factura</Text><Text style={styles.resumenValue}>{fmtEuro(stats.total ? stats.importeTotal / stats.total : 0)}</Text></View>
                <View style={styles.resumenRow}><Text style={styles.resumenLabel}>% válidas</Text><Text style={styles.resumenValue}>{stats.total ? Math.round(stats.validas / stats.total * 100) : 0}%</Text></View>
              </View>
            </View>

            <View style={styles.panel}>
              <Text style={styles.panelTitle}>Actividad reciente</Text>
              {history.slice(0, 6).map(item => (
                <TouchableOpacity key={item.id} style={styles.actRow} onPress={() => onOpenDetail(item)} activeOpacity={0.7}>
                  {item.uri ? <Image source={{ uri: item.uri }} style={styles.actThumb} /> : <View style={[styles.actThumb, { alignItems: 'center', justifyContent: 'center' }]}><Feather name="file-text" size={16} color={COLORS.textSoft} /></View>}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.actEmisor} numberOfLines={1}>{item.emisor || 'Documento'}</Text>
                    <Text style={styles.actMeta}>{item.cliente_nombre} · {item.fecha}</Text>
                  </View>
                  <Text style={styles.actImporte}>{item.importe || '—'}</Text>
                  <View style={[styles.miniBadge, { backgroundColor: item.valida ? COLORS.successBg : COLORS.dangerBg }]}>
                    <Text style={[styles.miniBadgeText, { color: item.valida ? COLORS.success : COLORS.danger }]}>{item.valida ? 'Válida' : 'No válida'}</Text>
                  </View>
                </TouchableOpacity>
              ))}
              {history.length === 0 && <Text style={styles.emptyMini}>Aún no hay facturas</Text>}
            </View>
          </View>
        )}

        {/* ═══ FACTURAS ═══ */}
        {seccion === 'facturas' && (
          <View>
            {/* Barra de filtros */}
            <View style={styles.filtersBar}>
              {/* Buscador */}
              <View style={styles.searchWrap}>
                <Feather name="search" size={16} color={COLORS.textSoft} />
                <TextInput
                  style={styles.searchInput}
                  value={busqueda}
                  onChangeText={setBusqueda}
                  placeholder="Buscar por emisor o cliente…"
                  placeholderTextColor={COLORS.textSoft}
                />
                {busqueda ? (
                  <TouchableOpacity onPress={() => setBusqueda('')} activeOpacity={0.7}>
                    <Feather name="x" size={16} color={COLORS.textSoft} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* Chips de clientes */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsRow} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
              <TouchableOpacity style={[styles.chip, clienteFiltro === 'todos' && styles.chipActive]} onPress={() => setClienteFiltro('todos')} activeOpacity={0.7}>
                <Text style={[styles.chipText, clienteFiltro === 'todos' && styles.chipTextActive]}>Todos ({history.length})</Text>
              </TouchableOpacity>
              {stats.porCliente.map((c, i) => (
                <TouchableOpacity key={i} style={[styles.chip, clienteFiltro === c.nombre && styles.chipActive]} onPress={() => setClienteFiltro(c.nombre)} activeOpacity={0.7}>
                  <Text style={[styles.chipText, clienteFiltro === c.nombre && styles.chipTextActive]}>{c.nombre} ({c.count})</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {/* Lista */}
            <View style={styles.panel}>
              <Text style={styles.panelTitle}>
                {clienteFiltro === 'todos' ? 'Todas las facturas' : `Facturas de ${clienteFiltro}`} ({facturasFiltradas.length})
              </Text>
              {facturasFiltradas.map(item => (
                <TouchableOpacity key={item.id} style={styles.actRow} onPress={() => onOpenDetail(item)} activeOpacity={0.7}>
                  {item.uri ? <Image source={{ uri: item.uri }} style={styles.actThumb} /> : <View style={[styles.actThumb, { alignItems: 'center', justifyContent: 'center' }]}><Feather name="file-text" size={16} color={COLORS.textSoft} /></View>}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.actEmisor} numberOfLines={1}>{item.emisor || 'Documento'}</Text>
                    <Text style={styles.actMeta}>{item.cliente_nombre} · {TIPOS_LABEL[item.tipo] || item.tipo} · {item.fecha}</Text>
                  </View>
                  <Text style={styles.actImporte}>{item.importe || '—'}</Text>
                  <View style={[styles.miniBadge, { backgroundColor: item.valida ? COLORS.successBg : COLORS.dangerBg }]}>
                    <Text style={[styles.miniBadgeText, { color: item.valida ? COLORS.success : COLORS.danger }]}>{item.valida ? 'Válida' : 'No válida'}</Text>
                  </View>
                </TouchableOpacity>
              ))}
              {facturasFiltradas.length === 0 && <Text style={styles.emptyMini}>No hay facturas que coincidan</Text>}
            </View>
          </View>
        )}

        {/* ═══ CLIENTES ═══ */}
        {seccion === 'clientes' && (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Clientes ({stats.porCliente.length})</Text>
            {stats.porCliente.map((c, i) => (
              <TouchableOpacity key={i} style={styles.actRow} onPress={() => verClienteEnFacturas(c.nombre)} activeOpacity={0.7}>
                <View style={styles.clienteAvatar}><Text style={styles.clienteAvatarText}>{c.nombre[0].toUpperCase()}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.actEmisor}>{c.nombre}</Text>
                  <Text style={styles.actMeta}>{c.count} factura{c.count !== 1 ? 's' : ''} · {c.validas} válida{c.validas !== 1 ? 's' : ''}</Text>
                </View>
                <Text style={styles.actImporte}>{fmtEuro(c.importe)}</Text>
                <Feather name="chevron-right" size={18} color={COLORS.textSoft} style={{ marginLeft: 8 }} />
              </TouchableOpacity>
            ))}
            {stats.porCliente.length === 0 && <Text style={styles.emptyMini}>Aún no hay clientes con facturas</Text>}
          </View>
        )}

        {/* ═══ EXPORTAR ═══ */}
        {seccion === 'exportar' && (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Exportar a contabilidad</Text>
            <View style={styles.exportEmpty}>
              <View style={styles.exportIconWrap}><Feather name="download-cloud" size={32} color={COLORS.primary} /></View>
              <Text style={styles.exportTitle}>Exportar facturas a Excel</Text>
              <Text style={styles.exportDesc}>Descarga las facturas válidas en formato Excel, listo para importar en Cegid. Incluye fecha, número, NIF, nombre del proveedor y total.</Text>
              <TouchableOpacity style={styles.exportBtn} onPress={exportarExcel} activeOpacity={0.85}>
                <Feather name="download" size={18} color="#fff" />
                <Text style={styles.exportBtnText}>Descargar Excel ({history.filter(h => h.valida).length} facturas)</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function KpiCard({ icon, label, value, color }) {
  return (
    <View style={styles.kpiCard}>
      <View style={[styles.kpiIcon, { backgroundColor: color + '15' }]}><Feather name={icon} size={20} color={color} /></View>
      <Text style={styles.kpiValue}>{value}</Text>
      <Text style={styles.kpiLabel}>{label}</Text>
    </View>
  );
}

function BarChart({ meses }) {
  const entries = Object.entries(meses).slice(-6);
  if (entries.length === 0) return <Text style={styles.emptyMini}>Aún no hay datos suficientes</Text>;
  const max = Math.max(...entries.map(([, v]) => v), 1);
  return (
    <View style={styles.chartWrap}>
      {entries.map(([mes, val], i) => (
        <View key={i} style={styles.chartCol}>
          <Text style={styles.chartVal}>{val}</Text>
          <View style={styles.chartBarTrack}>
            <View style={[styles.chartBar, { height: `${(val / max) * 100}%` }]} />
          </View>
          <Text style={styles.chartLabel}>{mes}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: COLORS.bg },

  sidebar: { width: 240, backgroundColor: COLORS.sidebar, paddingVertical: 24, paddingHorizontal: 16, justifyContent: 'space-between' },
  sidebarLogo: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 32, paddingHorizontal: 6 },
  logoImg: { width: 40, height: 40 },
  sidebarTitle: { color: '#fff', fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
  menuList: { flex: 1, gap: 4 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 11 },
  menuItemActive: { backgroundColor: COLORS.primary },
  menuLabel: { color: COLORS.sidebarText, fontSize: 14.5, fontWeight: '600' },
  menuLabelActive: { color: '#fff' },
  sidebarFooter: { gap: 14 },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6 },
  userAvatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  userAvatarText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  userName: { color: '#fff', fontSize: 14, fontWeight: '600' },
  userRole: { color: COLORS.sidebarText, fontSize: 12 },
  logoutRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 11, borderWidth: 1, borderColor: '#1E293B' },
  logoutLabel: { color: COLORS.sidebarText, fontSize: 13.5, fontWeight: '600' },

  content: { flex: 1 },
  contentInner: { padding: 28 },
  topbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  pageTitle: { fontSize: 26, fontWeight: '800', color: COLORS.text, letterSpacing: -0.5 },
  pageSub: { fontSize: 13.5, color: COLORS.textMuted, marginTop: 2, textTransform: 'capitalize' },
  reloadBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#EFF6FF', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 11 },
  reloadText: { color: COLORS.primary, fontSize: 14, fontWeight: '600' },

  kpiRow: { flexDirection: 'row', gap: 16, marginBottom: 16 },
  kpiCard: { flex: 1, backgroundColor: COLORS.card, borderRadius: 18, padding: 20, borderWidth: 1, borderColor: COLORS.border, shadowColor: '#0F172A', shadowOpacity: 0.04, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  kpiIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  kpiValue: { fontSize: 28, fontWeight: '800', color: COLORS.text, letterSpacing: -0.5 },
  kpiLabel: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },

  twoCol: { flexDirection: 'row', gap: 16, marginBottom: 16 },
  panel: { backgroundColor: COLORS.card, borderRadius: 18, padding: 22, borderWidth: 1, borderColor: COLORS.border, marginBottom: 16, shadowColor: '#0F172A', shadowOpacity: 0.03, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  panelTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginBottom: 18, letterSpacing: -0.2 },

  resumenRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  resumenLabel: { fontSize: 13.5, color: COLORS.textMuted },
  resumenValue: { fontSize: 15, fontWeight: '700', color: COLORS.text },

  chartWrap: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-around', height: 180, gap: 8 },
  chartCol: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end' },
  chartVal: { fontSize: 12, fontWeight: '700', color: COLORS.text, marginBottom: 4 },
  chartBarTrack: { width: '70%', flex: 1, justifyContent: 'flex-end', maxWidth: 48 },
  chartBar: { width: '100%', backgroundColor: COLORS.primary, borderRadius: 8, minHeight: 4 },
  chartLabel: { fontSize: 11, color: COLORS.textMuted, marginTop: 8 },

  // Filtros
  filtersBar: { marginBottom: 14 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COLORS.card, borderRadius: 13, paddingHorizontal: 14, borderWidth: 1, borderColor: COLORS.borderStrong },
  searchInput: { flex: 1, paddingVertical: 13, fontSize: 14.5, color: COLORS.text, outlineStyle: 'none' },
  chipsRow: { marginBottom: 16, flexGrow: 0 },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.borderStrong },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: COLORS.textMuted },
  chipTextActive: { color: '#fff' },

  actRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  actThumb: { width: 42, height: 42, borderRadius: 10, backgroundColor: COLORS.bg },
  actEmisor: { fontSize: 14.5, fontWeight: '700', color: COLORS.text },
  actMeta: { fontSize: 12.5, color: COLORS.textMuted, marginTop: 2 },
  actImporte: { fontSize: 14.5, fontWeight: '800', color: COLORS.text, marginRight: 6 },
  miniBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  miniBadgeText: { fontSize: 11, fontWeight: '700' },
  emptyMini: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', paddingVertical: 20 },

  clienteAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: COLORS.indigo + '20', alignItems: 'center', justifyContent: 'center' },
  clienteAvatarText: { color: COLORS.indigo, fontWeight: '800', fontSize: 16 },

  exportEmpty: { alignItems: 'center', paddingVertical: 40 },
  exportIconWrap: { width: 72, height: 72, borderRadius: 22, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  exportTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text, marginBottom: 8 },
  exportDesc: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', lineHeight: 21, maxWidth: 440 },
  exportBtn: { flexDirection: 'row', gap: 9, backgroundColor: COLORS.primary, paddingVertical: 14, paddingHorizontal: 24, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginTop: 22, shadowColor: COLORS.primary, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  exportBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});