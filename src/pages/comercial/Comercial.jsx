import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  CreditCard,
  User,
  Target,
  Filter,
  RefreshCw,
  Check,
  X,
  Wallet,
  Settings2,
  CalendarDays,
  CalendarPlus,
  ShoppingBag,
  Search,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import {
  formatearPesos,
  hoyLocalISO,
  mesActualKey,
  nombreMes,
  sumarMeses,
  vencimientoDe,
  sumarDias,
} from '../../lib/ingresos';
import { numeroWhatsapp } from '../../lib/seguimiento';
import FormularioPago from '../../components/FormularioPago';
import { Agendar } from '../Vitrina';

// Pantalla del perfil Comercial: KPIs de venta, personas por gestionar y comisiones.
// El admin ve lo mismo eligiendo a la persona, más la sección para pagar comisiones.

const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0] || '';
const fechaCorta = (iso) =>
  iso
    ? new Date(iso + 'T12:00:00').toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }).replace('.', '')
    : '';
const neto = (monto) => Math.round((Number(monto) || 0) / 1.19);

function haceCuanto(ts) {
  if (!ts) return '';
  const dias = Math.floor((Date.now() - new Date(ts).getTime()) / 86400000);
  if (dias <= 0) return 'hoy';
  if (dias === 1) return 'ayer';
  return `hace ${dias} días`;
}

const MENSAJES = {
  renovar: (u, x) =>
    `¡Hola ${primerNombre(u.nombre)}! 👋 Te escribo de CED&S. Tu plan ${x.plan || ''} vence el ${fechaCorta(
      x.vence
    )}. ¿Te ayudo a renovarlo para que no pierdas tus clases? 💪`,
  vencido: (u, x) =>
    `¡Hola ${primerNombre(u.nombre)}! 👋 Te escribimos de CED&S, te echamos de menos 💙 Tu plan venció el ${fechaCorta(
      x.vence
    )}. ¿Quieres que te ayude a renovarlo y volver a entrenar?`,
  sin_venir: (u) =>
    `¡Hola ${primerNombre(u.nombre)}! 👋 Te escribo de CED&S. Hace unos días que no te vemos por el gimnasio, ¿todo bien? Si necesitas ayuda para agendar tus clases, aquí estoy 💪`,
  exalumno: (u) =>
    `¡Hola ${primerNombre(u.nombre)}! 👋 Te escribo de CED&S. Hace tiempo que no te vemos y te extrañamos 💙 ¿Cómo has estado? Si quieres volver, te ayudo a retomar con un plan que te acomode.`,
  nuevo: (u) =>
    `¡Hola ${primerNombre(u.nombre)}! 👋 Bienvenid@ a CED&S. Vi que te registraste en nuestra app, ¿te cuento sobre nuestros planes para que empieces a entrenar? 💪`,
  no_vino: (s) =>
    `¡Hola ${primerNombre(s.nombre)}! 👋 Te escribo de CED&S. Te esperábamos para tu clase de prueba${
      s.fecha ? ` del ${fechaCorta(s.fecha)}` : ''
    }, ¿pasó algo? Si quieres te ayudo a reagendarla para otro día 💪`,
  post_prueba: (s) =>
    `¡Hola ${primerNombre(s.nombre)}! 👋 Te escribo de CED&S. ¿Cómo te sentiste en tu clase de prueba? 💪 Si te gustó, te cuento los planes para que sigas entrenando con nosotros.`,
  prueba: (s) =>
    `¡Hola ${primerNombre(s.nombre)}! 👋 Te escribo de CED&S por tu clase de prueba${
      s.fecha ? ` del ${fechaCorta(s.fecha)}${s.hora ? ` a las ${s.hora}` : ''}` : ''
    }. ¿Te confirmo tu hora? Cualquier duda me escribes 💪`,
};

const LISTAS = [
  { v: 'renovar', t: 'Por renovar', d: 'Vencen en 7 días' },
  { v: 'vencido', t: 'Vencidos', d: 'Hace 30 días o menos' },
  { v: 'pruebas', t: 'Pruebas', d: 'Por venir' },
  { v: 'post_prueba', t: 'Ya probaron', d: 'Ofrécele un plan' },
  { v: 'nuevo', t: 'Nuevos', d: 'Registrados sin plan' },
  { v: 'sin_venir', t: 'No vienen', d: 'Plan vigente, +10 días' },
  { v: 'exalumno', t: 'Exalumnos', d: 'Vencidos hace +30 días' },
];

const ultimos8 = (t) => String(t || '').replace(/\D/g, '').slice(-8);
// Ficha de alumno que corresponde a una clase de prueba (por el link de registro, correo o teléfono)
function fichaDePrueba(s, usuarios) {
  return (
    usuarios.find((u) => String(u.origen_prueba_id || '') === String(s.id)) ||
    usuarios.find(
      (u) =>
        (u.rol === 'usuario' || u.rol === 'comercial') &&
        ((s.correo && (u.correo || '').toLowerCase() === s.correo.toLowerCase()) ||
          (ultimos8(s.telefono).length === 8 && ultimos8(u.telefono) === ultimos8(s.telefono)))
    ) ||
    null
  );
}

const NOMBRES_DIA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const pad2 = (n) => String(n).padStart(2, '0');
const isoDe = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// Ocupación por día y hora: promedio de las últimas 4 semanas y cupos de la próxima clase.
// Junta los horarios fijos (se repiten cada semana) y los de fecha única (como el HIIT).
function ocupacionDeClases({ horarios, reservas, horarioEstaCancelado, pruebasEn, hoy }) {
  const porClase = {};
  for (const r of reservas || []) {
    const k = r.horario_id + '_' + r.fecha;
    porClase[k] = (porClase[k] || 0) + 1;
  }
  const ocupados = (h, f) => (porClase[h.id + '_' + f] || 0) + (pruebasEn ? pruebasEn(h.id, f) : 0);
  const base = new Date(hoy + 'T12:00:00');
  const hace28 = isoDe(new Date(base.getTime() - 28 * 86400000));
  const grupos = {};
  const agregar = (h, f) => {
    if (horarioEstaCancelado?.(h.id, f)) return;
    const k = `${h.tipo === 'hiit' ? 'hiit' : 'normal'}_${h.dia}_${String(h.hora).slice(0, 5)}`;
    const g = (grupos[k] = grupos[k] || { h, suma: 0, veces: 0, cupoSuma: 0, proxima: null });
    if (f < hoy) {
      if (f < hace28) return;
      g.suma += ocupados(h, f);
      g.cupoSuma += h.cupo_max;
      g.veces += 1;
    } else if (!g.proxima || f < g.proxima.fecha) {
      g.proxima = { fecha: f, libres: Math.max(0, h.cupo_max - ocupados(h, f)) };
    }
  };
  for (const h of horarios || []) {
    if (!h.cupo_max) continue;
    if (h.fecha_unica) {
      agregar(h, h.fecha_unica);
      continue;
    }
    const diaNum = NOMBRES_DIA.indexOf(h.dia);
    if (diaNum < 0) continue;
    for (let i = -28; i <= 7; i++) {
      const d = new Date(base);
      d.setDate(d.getDate() + i);
      if (d.getDay() === diaNum) agregar(h, isoDe(d));
    }
  }
  return Object.values(grupos)
    .filter((g) => g.veces > 0 || g.proxima)
    .map((g) => ({
      h: g.h,
      promedio: g.veces ? g.suma / g.veces : 0,
      pct: g.cupoSuma ? g.suma / g.cupoSuma : 0,
      proxima: g.proxima,
      veces: g.veces,
    }));
}

function Tarjeta({ children, className = '' }) {
  return <div className={`bg-white/[0.04] border border-white/10 rounded-2xl p-4 ${className}`}>{children}</div>;
}

export default function Comercial() {
  const navigate = useNavigate();
  const {
    usuarioActual,
    usuarios,
    planes,
    diasRenovacion,
    reservas,
    pagos,
    solicitudesPrueba,
    registrarGestion,
    crearFichaDesdePrueba,
    horarios,
    horarioEstaCancelado,
    pruebasEn,
    rolEfectivo,
  } = useAuth();
  const esAdminReal = usuarioActual?.rol === 'head_coach';
  // El admin "viéndose como Comercial" ve exactamente lo que ve la comercial (sin botones de admin)
  const comoComercial = esAdminReal && rolEfectivo === 'comercial';
  const esAdmin = esAdminReal && !comoComercial;
  const comerciales = usuarios.filter((u) => u.rol === 'comercial');
  // Si aún no hay nadie comercial, el admin que se "ve como Comercial" ve la pantalla vacía como ejemplo
  const [vendedorId, setVendedorId] = useState(() =>
    esAdminReal ? comerciales[0]?.id || (comoComercial ? usuarioActual?.id : '') : usuarioActual?.id
  );
  useEffect(() => {
    if (esAdminReal && !vendedorId && comerciales[0]) setVendedorId(comerciales[0].id);
    else if (comoComercial && !vendedorId) setVendedorId(usuarioActual?.id);
  }, [comerciales.length, comoComercial]);
  const vendedor = usuarios.find((u) => u.id === vendedorId) || (esAdminReal ? null : usuarioActual);

  const [mes, setMes] = useState(mesActualKey());
  const desde = `${mes}-01`;
  const hasta = sumarDias(`${sumarMeses(mes, 1)}-01`, -1);
  const hoy = hoyLocalISO();

  const [config, setConfig] = useState({ comision_nueva_pct: 10, comision_renovacion_pct: 5, meta_ventas_nuevas: 10 });
  const [kpis, setKpis] = useState(null);
  const [gestiones, setGestiones] = useState([]);
  const [pagada, setPagada] = useState(null);
  const [cambiosPagos, setCambiosPagos] = useState({}); // ventas que el admin quitó
  const [lista, setLista] = useState('renovar');
  const [pagando, setPagando] = useState(null); // alumno al que se le registra el pago
  const [aviso, setAviso] = useState(null);
  const [agenda, setAgenda] = useState(null); // datos para agendar una clase de prueba (null = cerrado)
  const [cargandoAgenda, setCargandoAgenda] = useState(false);
  const [vendiendo, setVendiendo] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [detalle, setDetalle] = useState(null); // 'pruebas' | 'renovacion': lista con nombres // buscador de cuentas ya creadas // id de la prueba a la que se le está creando la ficha
  const [vistaClases, setVistaClases] = useState('vacias'); // vacias | llenas
  const [tipoClases, setTipoClases] = useState('normal'); // normal | hiit

  useEffect(() => {
    supabase
      .from('configuracion_app')
      .select('comision_nueva_pct, comision_renovacion_pct, meta_ventas_nuevas')
      .eq('id', 'global')
      .maybeSingle()
      .then(({ data }) => data && setConfig(data));
    supabase
      .from('gestiones_comerciales')
      .select('*')
      .gte('creado_en', sumarDias(hoy, -90))
      .order('creado_en', { ascending: false })
      .then(({ data }) => setGestiones(data || []));
  }, []);

  useEffect(() => {
    setKpis(null);
    supabase.rpc('kpis_comerciales', { p_desde: desde, p_hasta: hasta }).then(({ data }) => setKpis(data || {}));
  }, [desde, hasta]);

  useEffect(() => {
    setPagada(null);
    if (!vendedorId) return;
    supabase
      .from('comisiones_pagadas')
      .select('*')
      .eq('vendedor_id', vendedorId)
      .eq('mes', mes)
      .maybeSingle()
      .then(({ data }) => setPagada(data || false));
  }, [vendedorId, mes]);

  // ---- Ventas de la persona en el mes ----
  const ventas = (pagos || [])
    .map((p) => ({ ...p, ...(cambiosPagos[p.id] || {}) }))
    .filter(
      (p) =>
        p.vendedor_id === vendedorId &&
        p.comision_monto != null &&
        p.fecha >= desde &&
        p.fecha <= hasta
    )
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  const nuevas = ventas.filter((p) => p.comision_tipo === 'nueva');
  const renovaciones = ventas.filter((p) => p.comision_tipo === 'renovacion');
  const comisionTotal = ventas.reduce((s, p) => s + (Number(p.comision_monto) || 0), 0);
  const meta = Number(config.meta_ventas_nuevas) || 0;
  const nombreDe = (id) => usuarios.find((u) => String(u.id) === String(id))?.nombre || 'Alumno';

  // ---- Última visita y última gestión ----
  const ultimaVisita = useMemo(() => {
    const m = {};
    for (const r of reservas || []) {
      if (r.fecha > hoy) continue;
      if (!m[r.usuario_id] || r.fecha > m[r.usuario_id]) m[r.usuario_id] = r.fecha;
    }
    return m;
  }, [reservas, hoy]);
  const ultimaGestion = useMemo(() => {
    const m = {};
    for (const g of gestiones) {
      const k = g.usuario_id ? 'u' + g.usuario_id : 's' + g.solicitud_id;
      if (!m[k]) m[k] = g;
    }
    return m;
  }, [gestiones]);
  const contactosMes = gestiones.filter(
    (g) => g.vendedor_id === vendedorId && g.creado_en.slice(0, 7) === mes
  ).length;

  // ---- Personas por gestionar (situación de hoy) ----
  const listas = useMemo(() => {
    const r = { renovar: [], vencido: [], sin_venir: [], exalumno: [], nuevo: [], pruebas: [], post_prueba: [] };
    for (const u of usuarios) {
      if (u.rol !== 'usuario' || u.estado === 'inactivo') continue;
      const plan = u.plan_id ? planes[u.plan_id] : null;
      if (!u.plan_id && !u.fecha_ultima_renovacion) {
        r.nuevo.push({ u, detalle: 'Se registró y aún no tiene plan' });
        continue;
      }
      const v = vencimientoDe(u, planes, diasRenovacion);
      if (!v) continue;
      const x = { plan: plan?.nombre, vence: v.vence };
      const visita = ultimaVisita[u.id];
      if (v.dias >= 0 && v.dias <= 7)
        r.renovar.push({ u, x, orden: v.dias, detalle: v.dias === 0 ? 'Vence hoy' : `Vence en ${v.dias} día${v.dias === 1 ? '' : 's'} · ${plan?.nombre || ''}` });
      else if (v.dias < 0 && v.dias >= -30)
        r.vencido.push({ u, x, orden: -v.dias, detalle: `Venció hace ${-v.dias} día${v.dias === -1 ? '' : 's'} · ${plan?.nombre || ''}` });
      else if (v.dias < -30 && v.dias >= -365)
        r.exalumno.push({ u, x, orden: -v.dias, detalle: `Venció el ${fechaCorta(v.vence)}` });
      if (v.dias > 7) {
        const sinVenir = visita ? Math.floor((new Date(hoy) - new Date(visita)) / 86400000) : null;
        if (sinVenir === null || sinVenir >= 10)
          r.sin_venir.push({ u, x, orden: -(sinVenir ?? 999), detalle: sinVenir === null ? 'No ha venido este período' : `No viene hace ${sinVenir} días` });
      }
    }
    for (const s of solicitudesPrueba || []) {
      // Ya hicieron su prueba (últimos 45 días) y todavía no tienen plan: hay que ofrecerles uno
      const yaFue = s.estado === 'asistio' || (s.fecha && s.fecha < hoy && ['pendiente', 'contactado', 'agendada'].includes(s.estado));
      if (yaFue) {
        const ref = s.fecha || String(s.creado_en || s.created_at || '').slice(0, 10);
        if (ref && ref < sumarDias(hoy, -45)) continue;
        const ficha = fichaDePrueba(s, usuarios);
        if (ficha?.plan_id) continue;
        r.post_prueba.push({
          s,
          ficha,
          orden: -(ref ? new Date(ref).getTime() : 0),
          detalle: `${s.estado === 'asistio' ? 'Vino a su prueba' : 'Tenía prueba'}${s.fecha ? ' el ' + fechaCorta(s.fecha) : ''}${
            ficha ? ' · ya tiene ficha' : ''
          }`,
        });
        continue;
      }
      if (!['pendiente', 'contactado', 'agendada'].includes(s.estado)) continue;
      if (s.fecha && s.fecha < hoy) continue;
      r.pruebas.push({
        s,
        orden: s.estado === 'pendiente' ? 0 : 1,
        detalle: s.fecha ? `Prueba el ${fechaCorta(s.fecha)}${s.hora ? ' · ' + s.hora : ''}` : 'Pidió clase de prueba',
      });
    }
    for (const k of Object.keys(r)) r[k].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
    return r;
  }, [usuarios, planes, diasRenovacion, ultimaVisita, solicitudesPrueba, hoy]);

  async function abrirAgenda() {
    setCargandoAgenda(true);
    const { data, error } = await supabase.rpc('vitrina_publica');
    setCargandoAgenda(false);
    if (error || !data) {
      setAviso({ ok: false, t: 'No se pudieron cargar los horarios. Intenta de nuevo.' });
      setTimeout(() => setAviso(null), 3000);
      return;
    }
    const servicios = (data.vitrina?.servicios || []).filter((x) => x.activo !== false);
    if (!servicios.length) {
      setAviso({ ok: false, t: 'No hay clases de prueba activas en la página.' });
      setTimeout(() => setAviso(null), 3000);
      return;
    }
    setAgenda({ datos: data, servicios, inicial: servicios.find((x) => x.tipo === 'clase') || servicios[0] });
  }

  async function pruebaAgendada(res) {
    setAgenda(null);
    // Queda registrada como gestión suya: si después compra, la venta es de ella
    const g = await registrarGestion({ solicitudId: res.id, tipo: 'agendo_prueba', nota: 'Agendada desde la app' });
    if (g?.ok) setGestiones((prev) => [g.gestion, ...prev]);
    setAviso({ ok: true, t: `Prueba agendada ✅ ${res.detalle || ''}` });
    setTimeout(() => setAviso(null), 3500);
  }

  // Venderle un plan a quien hizo su prueba: si no tiene ficha se crea, y se abre el pago
  async function venderAPrueba(f) {
    const existente = f.ficha || fichaDePrueba(f.s, usuarios);
    if (existente) {
      setPagando(existente);
      return;
    }
    setVendiendo(f.s.id);
    const res = await crearFichaDesdePrueba(f.s);
    setVendiendo(null);
    if (!res.ok) {
      setAviso({ ok: false, t: res.mensaje });
      setTimeout(() => setAviso(null), 3500);
      return;
    }
    setPagando(res.usuario);
  }

  async function contactar({ u, s, x }, tipoLista) {
    const res = await registrarGestion({ usuarioId: u?.id || null, solicitudId: s?.id || null, tipo: 'whatsapp', nota: tipoLista });
    if (res?.ok) setGestiones((prev) => [res.gestion, ...prev]);
  }

  // ---- Acciones del admin ----
  async function quitarVenta(p) {
    const { error } = await supabase
      .from('pagos')
      .update({ vendedor_id: null, vendedor_manual: true })
      .eq('id', p.id);
    if (error) return setAviso({ ok: false, t: 'No se pudo quitar: ' + error.message });
    setCambiosPagos((prev) => ({ ...prev, [p.id]: { vendedor_id: null, comision_monto: null } }));
  }
  async function marcarPagada() {
    const { data, error } = await supabase
      .from('comisiones_pagadas')
      .insert({ vendedor_id: vendedorId, mes, monto: comisionTotal, pagado_por: usuarioActual?.nombre || null })
      .select()
      .single();
    if (error) return setAviso({ ok: false, t: 'No se pudo guardar: ' + error.message });
    setPagada(data);
  }
  async function desmarcarPagada() {
    if (!pagada) return;
    const { error } = await supabase.from('comisiones_pagadas').delete().eq('id', pagada.id);
    if (!error) setPagada(false);
  }
  async function guardarConfig(cambios) {
    const nuevo = { ...config, ...cambios };
    setConfig(nuevo);
    const { error } = await supabase
      .from('configuracion_app')
      .update({
        comision_nueva_pct: Number(nuevo.comision_nueva_pct) || 0,
        comision_renovacion_pct: Number(nuevo.comision_renovacion_pct) || 0,
        meta_ventas_nuevas: Number(nuevo.meta_ventas_nuevas) || 0,
      })
      .eq('id', 'global');
    setAviso(error ? { ok: false, t: 'No se pudo guardar: ' + error.message } : { ok: true, t: 'Guardado.' });
    setTimeout(() => setAviso(null), 2000);
  }

  if (esAdmin && comerciales.length === 0) {
    return (
      <div className="min-h-screen bg-ink px-5 pt-6 pb-28">
        <p className="font-display text-3xl text-white">Comercial</p>
        <Tarjeta className="mt-4">
          <p className="text-white/70 text-sm">
            Todavía nadie tiene el perfil Comercial. Para dárselo a alguien: Usuarios → menú de la persona → "Cambiar
            rol" → Comercial.
          </p>
        </Tarjeta>
      </div>
    );
  }

  const ocupacion = ocupacionDeClases({ horarios, reservas, horarioEstaCancelado, pruebasEn, hoy }).filter((o) =>
    tipoClases === 'hiit' ? o.h.tipo === 'hiit' : o.h.tipo !== 'hiit'
  );
  const clasesOrdenadas = [...ocupacion]
    .sort((a, b) => (vistaClases === 'vacias' ? a.pct - b.pct : b.pct - a.pct))
    .slice(0, 6);
  const promedioGeneral = ocupacion.length
    ? ocupacion.reduce((s, o) => s + o.pct, 0) / ocupacion.length
    : null;

  const conversion = kpis?.pruebas ? Math.round(((kpis.pruebas_compraron || 0) / kpis.pruebas) * 100) : null;
  const tasaRenov = kpis?.vencian ? Math.round(((kpis.renovaron || 0) / kpis.vencian) * 100) : null;
  const filas = listas[lista] || [];

  return (
    <div className="min-h-screen bg-ink px-5 pt-6 pb-28">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="font-display text-3xl text-white leading-tight">
            {esAdmin ? 'Comercial' : `Hola, ${primerNombre((comoComercial ? vendedor : usuarioActual)?.nombre)}`}
          </p>
          <p className="text-white/40 text-xs mt-1">Ventas, personas por gestionar y comisiones</p>
        </div>
      </div>
      {comoComercial && (
        <p className="mt-3 text-xs text-amber-200 bg-amber-300/10 border border-amber-300/30 rounded-xl px-3 py-2">
          {comerciales.length
            ? `Estás viendo la app como la ve ${primerNombre(vendedor?.nombre)}.`
            : 'Así se verá la app para la persona comercial (aún no hay nadie con ese perfil, por eso está sin ventas).'}{' '}
          Para volver: menú → Verme como → Admin.
        </p>
      )}

      {!esAdmin && (
        <button
          onClick={abrirAgenda}
          disabled={cargandoAgenda}
          className="mt-3 w-full flex items-center justify-center gap-2 bg-cyan-brand text-ink font-semibold rounded-xl py-3 text-sm disabled:opacity-50"
        >
          <CalendarPlus size={18} /> {cargandoAgenda ? 'Cargando horarios…' : 'Agendar clase de prueba'}
        </button>
      )}

      {!esAdmin && (
        <BuscadorCuentas
          texto={busqueda}
          setTexto={setBusqueda}
          usuarios={usuarios}
          planes={planes}
          hoy={hoy}
          onPago={(u) => setPagando(u)}
          onFicha={(u) => navigate(`/usuarios/${u.id}`)}
        />
      )}

      {esAdminReal && comerciales.length > 1 && (
        <select
          value={vendedorId}
          onChange={(e) => setVendedorId(e.target.value)}
          className="mt-3 w-full bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-white text-sm"
        >
          {comerciales.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      )}
      {esAdmin && comerciales.length === 1 && (
        <p className="text-white/60 text-sm mt-2">Viendo a {vendedor?.nombre}</p>
      )}

      {/* Mes */}
      <div className="flex items-center justify-between mt-4 mb-3">
        <button onClick={() => setMes(sumarMeses(mes, -1))} className="p-2 rounded-lg bg-white/[0.06] text-white/70" aria-label="Mes anterior">
          <ChevronLeft size={18} />
        </button>
        <p className="text-white font-semibold">{nombreMes(mes)}</p>
        <button
          onClick={() => setMes(sumarMeses(mes, 1))}
          disabled={mes >= mesActualKey()}
          className="p-2 rounded-lg bg-white/[0.06] text-white/70 disabled:opacity-30"
          aria-label="Mes siguiente"
        >
          <ChevronRight size={18} />
        </button>
      </div>

      {/* Comisión del mes */}
      <div className="relative overflow-hidden rounded-3xl border border-cyan-brand/30 bg-gradient-to-br from-[#06343d] via-[#0b1b1f] to-ink p-5">
        <p className="text-cyan-brand text-[11px] font-semibold tracking-[0.2em] uppercase">Comisión del mes</p>
        <p className="font-display text-5xl text-white mt-1">{formatearPesos(comisionTotal)}</p>
        <p className="text-white/45 text-xs mt-1">
          {config.comision_nueva_pct}% ventas nuevas · {config.comision_renovacion_pct}% renovaciones · sobre el monto sin IVA
        </p>
        <div className="grid grid-cols-2 gap-2 mt-4">
          <div className="bg-black/25 rounded-2xl px-3 py-2.5">
            <p className="font-display text-3xl text-white leading-none">{nuevas.length}</p>
            <p className="text-white/50 text-[11px] mt-1">Ventas nuevas · {formatearPesos(nuevas.reduce((s, p) => s + neto(p.monto), 0))} neto</p>
          </div>
          <div className="bg-black/25 rounded-2xl px-3 py-2.5">
            <p className="font-display text-3xl text-white leading-none">{renovaciones.length}</p>
            <p className="text-white/50 text-[11px] mt-1">Renovaciones · {formatearPesos(renovaciones.reduce((s, p) => s + neto(p.monto), 0))} neto</p>
          </div>
        </div>
        {pagada && (
          <p className="text-cyan-brand text-xs mt-3 flex items-center gap-1.5">
            <Check size={14} /> Comisión pagada el {fechaCorta(pagada.pagado_en.slice(0, 10))} ({formatearPesos(pagada.monto)})
          </p>
        )}
      </div>

      {/* Meta, embudo y renovación */}
      <div className="grid grid-cols-1 gap-3 mt-3">
        {meta > 0 && (
          <Tarjeta>
            <p className="text-white/50 text-xs flex items-center gap-1.5"><Target size={14} className="text-cyan-brand" /> Meta de ventas nuevas</p>
            <div className="flex items-end justify-between mt-1">
              <p className="font-display text-3xl text-white">{nuevas.length}<span className="text-white/35 text-xl"> / {meta}</span></p>
              <p className="text-white/50 text-xs">{nuevas.length >= meta ? '¡Meta cumplida! 🎉' : `Faltan ${meta - nuevas.length}`}</p>
            </div>
            <div className="h-2 rounded-full bg-white/10 mt-2 overflow-hidden">
              <div className="h-full bg-cyan-brand rounded-full" style={{ width: `${Math.min(100, (nuevas.length / meta) * 100)}%` }} />
            </div>
          </Tarjeta>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Tarjeta className="cursor-pointer active:scale-[0.98] transition-transform">
            <div role="button" onClick={() => kpis && setDetalle('pruebas')}>
            <p className="text-white/50 text-xs flex items-center gap-1.5"><Filter size={14} className="text-cyan-brand" /> Clases de prueba</p>
            {kpis ? (
              <>
                <p className="font-display text-3xl text-white mt-1">{conversion === null ? '—' : `${conversion}%`}</p>
                <p className="text-white/45 text-[11px]">compraron</p>
                <p className="text-white/70 text-xs mt-2 leading-relaxed">
                  {kpis.pruebas || 0} agendadas<br />→ {kpis.pruebas_vinieron || 0} vinieron<br />→ {kpis.pruebas_compraron || 0} compraron
                </p>
                <p className="text-cyan-brand text-xs font-semibold mt-2">Ver quiénes →</p>
              </>
            ) : (
              <p className="text-white/30 text-sm mt-2">…</p>
            )}
            </div>
          </Tarjeta>
          <Tarjeta className="cursor-pointer active:scale-[0.98] transition-transform">
            <div role="button" onClick={() => kpis && setDetalle('renovacion')}>
            <p className="text-white/50 text-xs flex items-center gap-1.5"><RefreshCw size={14} className="text-cyan-brand" /> Renovación</p>
            {kpis ? (
              <>
                <p className="font-display text-3xl text-white mt-1">{tasaRenov === null ? '—' : `${tasaRenov}%`}</p>
                <p className="text-white/45 text-[11px]">del gimnasio</p>
                <p className="text-white/70 text-xs mt-2 leading-relaxed">
                  {kpis.renovaron || 0} de {kpis.vencian || 0} que vencían este mes renovaron
                </p>
                <p className="text-cyan-brand text-xs font-semibold mt-2">Ver quiénes →</p>
              </>
            ) : (
              <p className="text-white/30 text-sm mt-2">…</p>
            )}
            </div>
          </Tarjeta>
        </div>
        <p className="text-white/35 text-[11px] -mt-1">
          {contactosMes} contacto{contactosMes === 1 ? '' : 's'} por WhatsApp registrado{contactosMes === 1 ? '' : 's'} este mes
        </p>
      </div>

      {/* Personas por gestionar */}
      {mes === mesActualKey() && (
        <>
          <p className="text-white font-semibold mt-6 mb-2">Personas por gestionar</p>
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-5 px-5">
            {LISTAS.map((l) => (
              <button
                key={l.v}
                onClick={() => setLista(l.v)}
                className={`shrink-0 rounded-xl border px-3 py-2 text-left ${
                  lista === l.v ? 'border-cyan-brand bg-cyan-brand/10' : 'border-white/10 bg-white/[0.03]'
                }`}
              >
                <p className="text-white text-sm font-semibold">
                  {l.t} <span className="text-cyan-brand">{listas[l.v].length}</span>
                </p>
                <p className="text-white/40 text-[10px]">{l.d}</p>
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {filas.length === 0 && <p className="text-white/40 text-sm">No hay nadie en esta lista 🙌</p>}
            {filas.map((f) => {
              const persona = f.u || f.s;
              const g = ultimaGestion[f.u ? 'u' + f.u.id : 's' + f.s.id];
              const tel = numeroWhatsapp(persona.telefono);
              const texto = f.u
                ? MENSAJES[lista](f.u, f.x || {})
                : lista === 'post_prueba'
                ? MENSAJES.post_prueba(f.s)
                : MENSAJES.prueba(f.s);
              return (
                <div key={(f.u ? 'u' : 's') + persona.id} className="bg-white/[0.04] border border-white/10 rounded-2xl px-3.5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-white text-sm font-medium truncate">{persona.nombre}</p>
                      <p className="text-white/45 text-xs">{f.detalle}</p>
                      {g && (
                        <p className="text-cyan-brand/80 text-[11px] mt-0.5">
                          Contactado {haceCuanto(g.creado_en)}
                          {g.vendedor_id !== vendedorId ? ` por ${primerNombre(nombreDe(g.vendedor_id))}` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2 mt-2.5">
                    {tel ? (
                      <a
                        href={`https://wa.me/${tel}?text=${encodeURIComponent(texto)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => contactar(f, lista)}
                        className="flex-1 flex items-center justify-center gap-1.5 bg-[#25D366] text-white font-semibold rounded-lg py-2 text-xs"
                      >
                        <MessageCircle size={14} /> WhatsApp
                      </a>
                    ) : (
                      <span className="flex-1 text-center text-white/30 text-xs py-2">Sin teléfono</span>
                    )}
                    {f.u && (
                      <>
                        <button
                          onClick={() => setPagando(f.u)}
                          className="flex items-center justify-center gap-1.5 bg-cyan-brand/15 text-cyan-brand font-semibold rounded-lg px-3 py-2 text-xs"
                        >
                          <CreditCard size={14} /> Pago
                        </button>
                        <button
                          onClick={() => navigate(`/usuarios/${f.u.id}`)}
                          className="flex items-center justify-center bg-white/10 text-white rounded-lg px-3 py-2"
                          aria-label="Ver ficha"
                        >
                          <User size={14} />
                        </button>
                      </>
                    )}
                    {f.s && lista === 'post_prueba' && (
                      <button
                        onClick={() => venderAPrueba(f)}
                        disabled={vendiendo === f.s.id}
                        className="flex items-center justify-center gap-1.5 bg-cyan-brand text-ink font-semibold rounded-lg px-3 py-2 text-xs disabled:opacity-50"
                      >
                        <ShoppingBag size={14} /> {vendiendo === f.s.id ? 'Creando…' : 'Vender plan'}
                      </button>
                    )}
                    {f.s && lista !== 'post_prueba' && (
                      <button
                        onClick={() => navigate('/pruebas')}
                        className="flex items-center justify-center gap-1.5 bg-white/10 text-white rounded-lg px-3 py-2 text-xs"
                      >
                        Ver prueba
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-white/35 text-[11px] mt-2">
            {lista === 'post_prueba' && (
              <>
                «Vender plan» crea su ficha (si no tiene) y abre el pago. Cuando la persona se registre en la app con el
                mismo correo, su cuenta queda unida a esa ficha.{' '}
              </>
            )}
            Al apretar WhatsApp queda registrado el contacto. Si esa persona paga en los próximos 30 días, la venta queda a
            tu nombre aunque el pago lo registre otra persona.
          </p>
        </>
      )}

      {/* Ocupación de clases: dónde hay cupos para vender */}
      <p className="text-white font-semibold mt-6 mb-1 flex items-center gap-2">
        <CalendarDays size={16} className="text-cyan-brand" /> Ocupación de clases
      </p>
      <p className="text-white/40 text-xs mb-2">
        Promedio de las últimas 4 semanas
        {promedioGeneral !== null ? ` · las clases van al ${Math.round(promedioGeneral * 100)}% en promedio` : ''}
      </p>
      <div className="flex gap-2 mb-2">
        <div className="flex flex-1 bg-black/20 border border-white/10 rounded-lg p-1">
          {[
            ['vacias', 'Más vacías'],
            ['llenas', 'Más llenas'],
          ].map(([v, t]) => (
            <button
              key={v}
              onClick={() => setVistaClases(v)}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium ${
                vistaClases === v ? 'bg-cyan-brand text-ink' : 'text-white/50'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="flex bg-black/20 border border-white/10 rounded-lg p-1">
          {[
            ['normal', 'Clases'],
            ['hiit', 'HIIT'],
          ].map(([v, t]) => (
            <button
              key={v}
              onClick={() => setTipoClases(v)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                tipoClases === v ? 'bg-white/15 text-white' : 'text-white/50'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        {clasesOrdenadas.length === 0 && <p className="text-white/40 text-sm">No hay clases de este tipo.</p>}
        {clasesOrdenadas.map((o) => {
          const pct = Math.round(o.pct * 100);
          const color = o.pct >= 0.85 ? 'bg-orange-400' : o.pct >= 0.5 ? 'bg-cyan-brand' : 'bg-pink-400';
          return (
            <div key={o.h.id} className="bg-white/[0.04] border border-white/10 rounded-2xl px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-white text-sm font-medium">
                  {o.h.dia} {String(o.h.hora).slice(0, 5)}
                </p>
                <p className="text-white/70 text-xs">
                  {o.promedio.toFixed(1).replace('.', ',')} de {o.h.cupo_max} · <b>{pct}%</b>
                </p>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 mt-2 overflow-hidden">
                <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
              {o.proxima && (
                <p className={`text-[11px] mt-1.5 ${o.proxima.libres > 0 ? 'text-cyan-brand/90' : 'text-orange-300'}`}>
                  Próxima: {fechaCorta(o.proxima.fecha)} ·{' '}
                  {o.proxima.libres > 0
                    ? `${o.proxima.libres} cupo${o.proxima.libres === 1 ? '' : 's'} libre${o.proxima.libres === 1 ? '' : 's'}`
                    : 'llena'}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-white/35 text-[11px] mt-2">
        Las más vacías son las mejores para ofrecer clases de prueba y planes nuevos. Las más llenas conviene no
        ofrecerlas a gente nueva.
      </p>

      {/* Detalle de ventas */}
      <p className="text-white font-semibold mt-6 mb-2 flex items-center gap-2">
        <Wallet size={16} className="text-cyan-brand" /> Ventas de {nombreMes(mes, { conAnio: false }).toLowerCase()}
      </p>
      <div className="flex flex-col divide-y divide-white/[0.06] border border-white/10 rounded-2xl overflow-hidden">
        {ventas.length === 0 && <p className="text-white/40 text-sm px-3.5 py-3">Aún no hay ventas este mes.</p>}
        {ventas.map((p) => (
          <div key={p.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <div className="flex-1 min-w-0">
              <p className="text-white text-sm truncate">{nombreDe(p.usuario_id)}</p>
              <p className="text-white/40 text-[11px]">
                {fechaCorta(p.fecha)} · {p.comision_tipo === 'nueva' ? 'Venta nueva' : 'Renovación'} · {formatearPesos(p.monto)} ({formatearPesos(neto(p.monto))} neto) · {p.comision_pct}%
              </p>
            </div>
            <p className="text-cyan-brand text-sm font-semibold">{formatearPesos(p.comision_monto)}</p>
            {esAdmin && !pagada && (
              <button onClick={() => quitarVenta(p)} className="p-1 text-white/30" aria-label="Quitar de sus ventas" title="Quitar de sus ventas">
                <X size={15} />
              </button>
            )}
          </div>
        ))}
        {ventas.length > 0 && (
          <div className="flex items-center justify-between px-3.5 py-2.5 bg-white/[0.03]">
            <p className="text-white/70 text-sm">Total comisión</p>
            <p className="text-white font-semibold">{formatearPesos(comisionTotal)}</p>
          </div>
        )}
      </div>

      {/* Solo admin: pagar comisión y ajustes */}
      {esAdmin && (
        <>
          <Tarjeta className="mt-3">
            {pagada ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-cyan-brand text-sm flex items-center gap-1.5">
                  <Check size={15} /> Pagado {formatearPesos(pagada.monto)} el {fechaCorta(pagada.pagado_en.slice(0, 10))}
                  {pagada.pagado_por ? ` por ${primerNombre(pagada.pagado_por)}` : ''}
                </p>
                <button onClick={desmarcarPagada} className="text-white/40 text-xs underline">Deshacer</button>
              </div>
            ) : (
              <button
                onClick={marcarPagada}
                disabled={!comisionTotal}
                className="w-full bg-cyan-brand text-ink font-semibold rounded-xl py-3 text-sm disabled:opacity-40"
              >
                Marcar comisión de {nombreMes(mes, { conAnio: false }).toLowerCase()} como pagada ({formatearPesos(comisionTotal)})
              </button>
            )}
          </Tarjeta>
          <Tarjeta className="mt-3">
            <p className="text-white/60 text-xs flex items-center gap-1.5 mb-2"><Settings2 size={14} /> Ajustes de comisión</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                ['comision_nueva_pct', '% venta nueva'],
                ['comision_renovacion_pct', '% renovación'],
                ['meta_ventas_nuevas', 'Meta nuevas/mes'],
              ].map(([k, t]) => (
                <label key={k} className="text-white/45 text-[11px]">
                  {t}
                  <input
                    type="number"
                    inputMode="decimal"
                    defaultValue={config[k]}
                    key={config[k]}
                    onBlur={(e) => Number(e.target.value) !== Number(config[k]) && guardarConfig({ [k]: e.target.value })}
                    className="mt-1 w-full bg-black/30 border border-white/10 rounded-lg px-2 py-1.5 text-white text-sm"
                  />
                </label>
              ))}
            </div>
            <p className="text-white/30 text-[11px] mt-2">
              El % nuevo se aplica a las ventas que se registren desde ahora. Para asignar una venta a mano, al registrar el
              pago elige "¿Quién hizo la venta?".
            </p>
          </Tarjeta>
        </>
      )}
      {aviso && (
        <div className="fixed left-4 right-4 bottom-24 z-[70] flex justify-center pointer-events-none">
          <p
            className={`max-w-md text-sm font-medium rounded-xl px-4 py-2.5 shadow-lg ${
              aviso.ok ? 'bg-cyan-brand text-ink' : 'bg-red-500 text-white'
            }`}
          >
            {aviso.t}
          </p>
        </div>
      )}

      {detalle && kpis && (
        <DetalleKpi
          tipo={detalle}
          kpis={kpis}
          hoy={hoy}
          mesNombre={nombreMes(mes)}
          usuarios={usuarios}
          solicitudesPrueba={solicitudesPrueba}
          vendiendo={vendiendo}
          onCerrar={() => setDetalle(null)}
          onContactar={(f, l) => contactar(f, l)}
          onVender={(s) => {
            setDetalle(null);
            venderAPrueba({ s });
          }}
          onPago={(u) => {
            setDetalle(null);
            setPagando(u);
          }}
          onFicha={(u) => navigate(`/usuarios/${u.id}`)}
        />
      )}

      {agenda && (
        <Agendar
          staff
          servicioInicial={agenda.inicial}
          servicios={agenda.servicios}
          datos={agenda.datos}
          gim={agenda.datos.gimnasio || {}}
          referido={null}
          onCerrar={() => setAgenda(null)}
          onAgendado={pruebaAgendada}
        />
      )}

      {pagando && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-end sm:items-center justify-center">
          <div className="bg-[#111] w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/10 p-5">
            <div className="flex items-center justify-between mb-3">
              <p className="text-white font-semibold">Registrar pago · {primerNombre(pagando.nombre)}</p>
              <button onClick={() => setPagando(null)} className="p-1 text-white/50" aria-label="Cerrar">
                <X size={20} />
              </button>
            </div>
            <FormularioPago
              usuarioFijo={pagando}
              soloRenovacion
              permitirCambioPlan
              onCancelar={() => setPagando(null)}
              onListo={() => {
                setPagando(null);
                setAviso({ ok: true, t: 'Pago registrado ✅' });
                setTimeout(() => setAviso(null), 2500);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// Buscar cualquier cuenta ya creada (alumnos, exalumnos, registrados sin plan) para venderle o ver su ficha
function BuscadorCuentas({ texto, setTexto, usuarios, planes, hoy, onPago, onFicha }) {
  const t = texto
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const norm = (x) =>
    String(x || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const digitosT = t.replace(/\D/g, '');
  const resultados = t
    ? usuarios
        .filter((u) => u.rol === 'usuario' || u.rol === 'comercial')
        .filter(
          (u) =>
            norm(u.nombre).includes(t) ||
            norm(u.correo).includes(t) ||
            (digitosT.length >= 4 && String(u.telefono || '').replace(/\D/g, '').includes(digitosT))
        )
        .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''))
        .slice(0, 12)
    : [];
  return (
    <div className="mt-3">
      <div className="flex items-center gap-2 bg-white/[0.04] border border-white/10 rounded-xl px-3">
        <Search size={16} className="text-white/40 shrink-0" />
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Buscar alumno por nombre, correo o teléfono"
          className="flex-1 bg-transparent py-2.5 text-white text-sm outline-none placeholder:text-white/35"
        />
        {texto && (
          <button onClick={() => setTexto('')} className="text-white/40" aria-label="Limpiar">
            <X size={16} />
          </button>
        )}
      </div>
      {t && (
        <div className="mt-2 flex flex-col gap-2">
          {resultados.length === 0 && <p className="text-white/40 text-sm px-1">No encontré a nadie con ese nombre.</p>}
          {resultados.map((u) => {
            const plan = u.plan_id ? planes[u.plan_id] : null;
            const vence = u.fecha_vencimiento;
            const estado = !plan
              ? 'Sin plan'
              : vence && vence < hoy
              ? `${plan.nombre} · venció el ${fechaCorta(vence)}`
              : `${plan.nombre}${vence ? ' · vence el ' + fechaCorta(vence) : ''}`;
            return (
              <div key={u.id} className="bg-white/[0.04] border border-white/10 rounded-2xl px-3.5 py-3 flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-white text-sm font-medium truncate">{u.nombre}</p>
                  <p className={`text-xs truncate ${!plan || (vence && vence < hoy) ? 'text-orange-300/80' : 'text-white/45'}`}>
                    {estado}
                    {u.estado === 'pendiente' ? ' · pendiente' : ''}
                  </p>
                </div>
                <button
                  onClick={() => onPago(u)}
                  className="flex items-center gap-1.5 bg-cyan-brand/15 text-cyan-brand font-semibold rounded-lg px-3 py-2 text-xs"
                >
                  <CreditCard size={14} /> {plan ? 'Pago' : 'Vender'}
                </button>
                <button onClick={() => onFicha(u)} className="bg-white/10 text-white rounded-lg px-3 py-2" aria-label="Ver ficha">
                  <User size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Lista con nombres detrás de los porcentajes: quiénes vinieron / no vinieron a su prueba, y quiénes renovaron o no
function DetalleKpi({ tipo, kpis, hoy, mesNombre, usuarios, solicitudesPrueba, vendiendo, onCerrar, onContactar, onVender, onPago, onFicha }) {
  const grupos =
    tipo === 'pruebas'
      ? (() => {
          const g = { no_vino: [], vino: [], compro: [], proxima: [] };
          for (const x of kpis.lista_pruebas || []) {
            const s = (solicitudesPrueba || []).find((y) => y.id === x.id) || x;
            const fila = { ...x, s };
            if (x.compro) g.compro.push(fila);
            else if (x.estado === 'asistio') g.vino.push(fila);
            else if (x.estado === 'no_asistio' || (x.fecha && x.fecha < hoy)) g.no_vino.push(fila);
            else g.proxima.push(fila);
          }
          return [
            { k: 'no_vino', t: 'No vinieron o sin marcar', d: 'Pregúntales qué pasó y reagenda', filas: g.no_vino },
            { k: 'vino', t: 'Vinieron y aún no compran', d: 'Ofréceles un plan', filas: g.vino },
            { k: 'proxima', t: 'Por venir', d: '', filas: g.proxima },
            { k: 'compro', t: 'Compraron', d: '', filas: g.compro },
          ];
        })()
      : (() => {
          const lista = kpis.lista_vencian || [];
          return [
            { k: 'no_renovo', t: 'No han renovado', d: 'Escríbeles para que vuelvan', filas: lista.filter((x) => !x.renovo) },
            { k: 'renovo', t: 'Renovaron', d: '', filas: lista.filter((x) => x.renovo) },
          ];
        })();

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 flex items-end sm:items-center justify-center">
      <div className="bg-[#111] w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/10">
        <div className="sticky top-0 bg-[#111] z-10 flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/[0.06]">
          <div>
            <p className="text-white font-semibold">{tipo === 'pruebas' ? 'Clases de prueba' : 'Renovaciones'}</p>
            <p className="text-white/40 text-xs">{mesNombre}</p>
          </div>
          <button onClick={onCerrar} className="p-1 text-white/50" aria-label="Cerrar">
            <X size={20} />
          </button>
        </div>
        <div className="p-5 flex flex-col gap-5">
          {grupos.map((gr) =>
            gr.filas.length === 0 ? null : (
              <div key={gr.k}>
                <p className="text-white text-sm font-semibold">
                  {gr.t} <span className="text-cyan-brand">{gr.filas.length}</span>
                </p>
                {gr.d && <p className="text-white/40 text-[11px] mb-2">{gr.d}</p>}
                <div className="flex flex-col gap-2 mt-1">
                  {gr.filas.map((x) => {
                    const u = tipo === 'renovacion' ? usuarios.find((y) => String(y.id) === String(x.usuario_id)) : null;
                    const nombre = x.nombre || u?.nombre || 'Sin nombre';
                    const tel = numeroWhatsapp(x.telefono || u?.telefono);
                    const texto =
                      tipo === 'renovacion'
                        ? MENSAJES.vencido({ nombre }, { vence: x.vence })
                        : gr.k === 'no_vino'
                        ? MENSAJES.no_vino(x)
                        : gr.k === 'vino'
                        ? MENSAJES.post_prueba(x)
                        : MENSAJES.prueba(x);
                    const sub =
                      tipo === 'renovacion'
                        ? `Vencía el ${fechaCorta(x.vence)}`
                        : `${x.fecha ? fechaCorta(x.fecha) : 'Sin fecha'}${x.hora ? ' · ' + x.hora : ''}${
                            x.estado === 'no_asistio' ? ' · marcada No vino' : gr.k === 'no_vino' ? ' · sin marcar' : ''
                          }`;
                    const mostrarAcciones = !(gr.k === 'compro' || gr.k === 'renovo');
                    return (
                      <div key={x.id || x.usuario_id} className="bg-white/[0.04] border border-white/10 rounded-2xl px-3.5 py-3">
                        <p className="text-white text-sm font-medium truncate">{nombre}</p>
                        <p className="text-white/45 text-xs">{sub}</p>
                        {mostrarAcciones && (
                          <div className="flex gap-2 mt-2.5">
                            {tel ? (
                              <a
                                href={`https://wa.me/${tel}?text=${encodeURIComponent(texto)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => onContactar(tipo === 'renovacion' ? { u } : { s: x.s }, tipo === 'renovacion' ? 'vencido' : gr.k)}
                                className="flex-1 flex items-center justify-center gap-1.5 bg-[#25D366] text-white font-semibold rounded-lg py-2 text-xs"
                              >
                                <MessageCircle size={14} /> WhatsApp
                              </a>
                            ) : (
                              <span className="flex-1 text-center text-white/30 text-xs py-2">Sin teléfono</span>
                            )}
                            {tipo === 'pruebas' && gr.k !== 'proxima' && (
                              <button
                                onClick={() => onVender(x.s)}
                                disabled={vendiendo === x.id}
                                className="flex items-center gap-1.5 bg-cyan-brand text-ink font-semibold rounded-lg px-3 py-2 text-xs disabled:opacity-50"
                              >
                                <ShoppingBag size={14} /> Vender plan
                              </button>
                            )}
                            {u && (
                              <>
                                <button
                                  onClick={() => onPago(u)}
                                  className="flex items-center gap-1.5 bg-cyan-brand/15 text-cyan-brand font-semibold rounded-lg px-3 py-2 text-xs"
                                >
                                  <CreditCard size={14} /> Pago
                                </button>
                                <button onClick={() => onFicha(u)} className="bg-white/10 text-white rounded-lg px-3 py-2" aria-label="Ver ficha">
                                  <User size={14} />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )
          )}
          {grupos.every((g) => g.filas.length === 0) && <p className="text-white/40 text-sm">No hay nadie este mes.</p>}
        </div>
      </div>
    </div>
  );
}
