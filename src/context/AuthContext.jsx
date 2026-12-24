import { createContext, useContext, useState, useEffect, useRef } from 'react';
import { supabase, crearClienteTemporal } from '../lib/supabase';
import { validarCorreo } from '../lib/validarCorreo';

// Desde esta fecha una clase solo cuenta como realizada si se finalizó
// (coach con asistencia + comentario, o registrada por el admin).
const FINALIZACION_DESDE = '2026-10-07';
import {
  reservaBloqueada,
  esCancelacionTardia,
  horaAFecha,
} from '../lib/horarioUtils';
import { fechaVenceDe, esPagoDePlan } from '../lib/ingresos';

function isoLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(d.getDate()).padStart(2, '0')}`;
}

function fechaLarga(fechaISO) {
  return new Date(fechaISO + 'T00:00:00').toLocaleDateString('es-CL', {
    day: 'numeric',
    month: 'long',
  });
}

// Supabase entrega como máximo 1000 filas por consulta. Esto trae todas,
// pidiendo de a 1000 (varias páginas a la vez para que sea rápido).
async function traerTodo(crearConsulta, tam = 1000) {
  const primera = await crearConsulta().range(0, tam - 1);
  if (primera.error || !primera.data || primera.data.length < tam)
    return primera;
  let datos = [...primera.data];
  let desde = tam;
  for (;;) {
    const paginas = await Promise.all(
      [0, 1, 2, 3].map((i) =>
        crearConsulta().range(desde + i * tam, desde + (i + 1) * tam - 1)
      )
    );
    let fin = false;
    for (const r of paginas) {
      if (r.error || !r.data) return { data: datos };
      datos = datos.concat(r.data);
      if (r.data.length < tam) {
        fin = true;
        break;
      }
    }
    if (fin) return { data: datos };
    desde += 4 * tam;
  }
}

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [usuarioActual, setUsuarioActual] = useState(null);
  const [error, setError] = useState('');
  const [usuarios, setUsuarios] = useState([]);
  const [horarios, setHorarios] = useState([]);
  const [planes, setPlanes] = useState({});
  const [reservas, setReservas] = useState([]);
  const [cargando, setCargando] = useState(true);
  // true solo mientras se revisa si había una sesión guardada al abrir la app
  const [iniciando, setIniciando] = useState(true);
  const [logoUrl, setLogoUrl] = useState(null);
  const [vistaComo, setVistaComo] = useState(null);
  const [horasAnticipacion, setHorasAnticipacion] = useState(4); // plazo para cancelar sin perder la clase
  const [horasReserva, setHorasReserva] = useState(4); // plazo para tomar una clase
  const [diasRenovacion, setDiasRenovacion] = useState(30);
  // Tarjetas de "Indicadores clave" (Finanzas) que el admin decidió esconder
  const [kpisOcultos, setKpisOcultos] = useState([]);
  // Configuración del módulo HIIT (editable por el admin)
  const [hiitConfig, setHiitConfig] = useState({ tarifa: 11000, descripcion: '', cupo: 8, pruebaActiva: true });
  // Datos del gimnasio que ve el alumno (dirección, WhatsApp, horario, reglamento)
  const [infoGimnasio, setInfoGimnasio] = useState({});
  const [noticias, setNoticias] = useState([]);
  const [fotosGym, setFotosGym] = useState([]);
  const [rutinas, setRutinas] = useState([]);
  const [usuarioRutinas, setUsuarioRutinas] = useState([]);
  const [horariosCancelados, setHorariosCancelados] = useState([]);
  const [congelaciones, setCongelaciones] = useState([]);
  const [notificaciones, setNotificaciones] = useState([]);
  const [listaEspera, setListaEspera] = useState([]);
  const [notasCoach, setNotasCoach] = useState([]);
  const [solicitudesFueraPlazo, setSolicitudesFueraPlazo] = useState([]);
  const [pagos, setPagos] = useState([]);
  const [registrosPeso, setRegistrosPeso] = useState([]);
  const [clasesFinalizadas, setClasesFinalizadas] = useState([]);
  const [observaciones, setObservaciones] = useState([]);
  const [ausenciasCoach, setAusenciasCoach] = useState([]);
  const [reemplazos, setReemplazos] = useState([]);
  const [gastos, setGastos] = useState([]);
  const [tarifasCoach, setTarifasCoach] = useState({});
  const [evaluaciones, setEvaluaciones] = useState([]);
  const [solicitudesPrueba, setSolicitudesPrueba] = useState([]);
  // Personas de prueba (cedys.cl/conoce) por clase: ocupan cupo igual que una reserva
  const [pruebasCupo, setPruebasCupo] = useState({});
  const [planesSeguimiento, setPlanesSeguimiento] = useState([]);
  const [mediciones, setMediciones] = useState([]);
  // Días de rutina que el alumno completó (con la clase de ese día, si tenía)
  const [diasRutinaHechos, setDiasRutinaHechos] = useState([]);

  useEffect(() => {
    iniciar();
  }, []);

  // Cierra la sesión SOLO en este dispositivo (antes se cerraba en todos,
  // y el otro teléfono/PC quedaba "entrado" pero sin permisos reales).
  const cierreIntencional = useRef(false);
  async function cerrarSesionLocal() {
    cierreIntencional.current = true;
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } finally {
      setTimeout(() => (cierreIntencional.current = false), 1500);
    }
  }

  // Si la sesión se pierde sola (venció o se cerró desde otro lado),
  // se vuelve a la pantalla de entrada con un aviso, en vez de seguir
  // mostrando la app y fallar al guardar.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((evento) => {
      if (evento !== 'SIGNED_OUT') return;
      if (!cierreIntencional.current) {
        setError('Tu sesión se cerró. Vuelve a entrar para seguir.');
      }
      setUsuarioActual(null);
      setVistaComo(null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!usuarioActual) return;

    const canal = supabase
      .channel('cambios-app')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservas' },
        (payload) => {
          if (
            payload.eventType === 'INSERT' &&
            payload.new.estado === 'confirmada'
          ) {
            setReservas((prev) =>
              prev.some((r) => r.id === payload.new.id)
                ? prev
                : [...prev, payload.new]
            );
          } else if (payload.eventType === 'UPDATE') {
            setReservas((prev) => {
              if (payload.new.estado !== 'confirmada')
                return prev.filter((r) => r.id !== payload.new.id);
              return prev.map((r) =>
                r.id === payload.new.id ? payload.new : r
              );
            });
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ausencias_coach' },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setAusenciasCoach((prev) =>
              prev.filter((a) => a.id !== payload.old.id)
            );
          } else {
            setAusenciasCoach((prev) => [
              payload.new,
              ...prev.filter((a) => a.id !== payload.new.id),
            ]);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reemplazos_clase' },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setReemplazos((prev) =>
              prev.filter((r) => r.id !== payload.old.id)
            );
          } else {
            setReemplazos((prev) => [
              payload.new,
              ...prev.filter((r) => r.id !== payload.new.id),
            ]);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'clases_finalizadas' },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setClasesFinalizadas((prev) =>
              prev.filter((c) => c.id !== payload.old.id)
            );
          } else {
            setClasesFinalizadas((prev) => [
              payload.new,
              ...prev.filter((c) => c.id !== payload.new.id),
            ]);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'registros_peso' },
        (payload) => {
          setRegistrosPeso((prev) =>
            prev.some((r) => r.id === payload.new.id)
              ? prev
              : [payload.new, ...prev]
          );
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pagos' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setPagos((prev) =>
              prev.some((p) => p.id === payload.new.id)
                ? prev
                : [payload.new, ...prev]
            );
          } else if (payload.eventType === 'UPDATE') {
            setPagos((prev) =>
              prev.map((p) => (p.id === payload.new.id ? payload.new : p))
            );
          } else if (payload.eventType === 'DELETE') {
            setPagos((prev) => prev.filter((p) => p.id !== payload.old.id));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'solicitudes_prueba' },
        (payload) => {
          setSolicitudesPrueba((prev) =>
            prev.some((x) => x.id === payload.new.id)
              ? prev
              : [payload.new, ...prev]
          );
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'solicitudes_fuera_plazo' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setSolicitudesFueraPlazo((prev) =>
              prev.some((s) => s.id === payload.new.id)
                ? prev
                : [payload.new, ...prev]
            );
          } else if (payload.eventType === 'UPDATE') {
            setSolicitudesFueraPlazo((prev) =>
              prev.map((s) => (s.id === payload.new.id ? payload.new : s))
            );
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'horarios_cancelados' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setHorariosCancelados((prev) =>
              prev.some((hc) => hc.id === payload.new.id)
                ? prev
                : [...prev, payload.new]
            );
          } else if (payload.eventType === 'DELETE') {
            setHorariosCancelados((prev) =>
              prev.filter((hc) => hc.id !== payload.old.id)
            );
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notificaciones' },
        (payload) => {
          if (payload.new.usuario_id === usuarioActual.id) {
            setNotificaciones((prev) =>
              prev.some((n) => n.id === payload.new.id)
                ? prev
                : [payload.new, ...prev]
            );
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'usuarios' },
        (payload) => {
          // Registros nuevos, aprobaciones y cambios de ficha llegan al instante
          if (payload.eventType === 'DELETE') {
            setUsuarios((prev) => prev.filter((u) => u.id !== payload.old.id));
            return;
          }
          const fila = payload.new;
          setUsuarios((prev) =>
            prev.some((u) => u.id === fila.id)
              ? prev.map((u) => (u.id === fila.id ? { ...u, ...fila } : u))
              : [...prev, fila]
          );
          if (fila.id === usuarioActual.id) {
            setUsuarioActual((prev) => (prev ? { ...prev, ...fila } : prev));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'horarios' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setHorarios((prev) =>
              prev.some((h) => h.id === payload.new.id)
                ? prev
                : [...prev, payload.new]
            );
          } else if (payload.eventType === 'UPDATE') {
            setHorarios((prev) =>
              prev.map((h) => (h.id === payload.new.id ? payload.new : h))
            );
          } else if (payload.eventType === 'DELETE') {
            setHorarios((prev) => prev.filter((h) => h.id !== payload.old.id));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(canal);
    };
  }, [usuarioActual?.id]);

  // Al volver a la app (por ejemplo, después de tenerla en segundo plano en el
  // celular) se ponen al día los datos, porque mientras estaba pausada no
  // llegaban los avisos en vivo.
  const ocultaDesde = useRef(null);
  const actualizando = useRef(false);
  useEffect(() => {
    if (!usuarioActual) return;
    async function alCambiarVisibilidad() {
      if (document.visibilityState === 'hidden') {
        ocultaDesde.current = Date.now();
        return;
      }
      const estuvoOculta = ocultaDesde.current
        ? Date.now() - ocultaDesde.current
        : 0;
      ocultaDesde.current = null;
      if (estuvoOculta < 30000 || actualizando.current) return;
      actualizando.current = true;
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session) await cargarDatosInterno(data.session.user.id);
      } catch (e) {
        console.error('No se pudo actualizar al volver:', e);
      } finally {
        actualizando.current = false;
      }
    }
    document.addEventListener('visibilitychange', alCambiarVisibilidad);
    return () =>
      document.removeEventListener('visibilitychange', alCambiarVisibilidad);
  }, [usuarioActual?.id]);

  async function iniciar() {
    // Si al entrar la persona desmarcó "Mantener sesión iniciada", la sesión
    // se cierra cuando vuelve a abrir la app (después de haberla cerrado).
    try {
      if (
        window.location.pathname !== '/nueva-contrasena' &&
        localStorage.getItem('cedys_no_mantener') === '1' &&
        !sessionStorage.getItem('cedys_sesion_viva')
      ) {
        await cerrarSesionLocal();
        localStorage.removeItem('cedys_no_mantener');
      }
    } catch (e) {
      // sin almacenamiento disponible: se mantiene la sesión
    }
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        await cargarDatos(sessionData.session.user.id);
      } else {
        setCargando(false);
      }
    } finally {
      setIniciando(false);
    }
  }

  // Carga los datos de la app. Para que sea rápido:
  // 1) primero se busca solo la ficha de quien entra (para saber su rol),
  // 2) después todo lo demás en paralelo y solo lo necesario
  //    (por ejemplo, las reservas recientes y no todo el historial del gimnasio).
  async function cargarDatos(authUserId) {
    setCargando(true);
    try {
      return await cargarDatosInterno(authUserId);
    } finally {
      setCargando(false);
    }
  }

  async function cargarDatosInterno(authUserId) {
    let yo = null;
    if (authUserId) {
      const buscarFicha = () =>
        supabase.from('usuarios').select('*').eq('auth_user_id', authUserId).maybeSingle();
      let resYo = await buscarFicha();
      // Alumno que venía de AgendaPro: su ficha ya existe (con plan y pagos).
      // La primera vez que entra se conecta con su cuenta usando su correo confirmado.
      if (!resYo.data) {
        const { data: vinculada } = await supabase.rpc('vincular_mi_ficha');
        if (vinculada) resYo = await buscarFicha();
      }
      yo = resYo.data || null;
    }

    // Configuración general (logo, políticas, datos del gimnasio)
    const resConfigApp = await supabase
      .from('configuracion_app')
      .select('*')
      .eq('id', 'global')
      .maybeSingle();
    if (resConfigApp.data) {
      setLogoUrl(resConfigApp.data.logo_url);
      setHorasAnticipacion(resConfigApp.data.horas_anticipacion ?? 4);
      setHorasReserva(resConfigApp.data.horas_reserva ?? resConfigApp.data.horas_anticipacion ?? 4);
      setDiasRenovacion(resConfigApp.data.dias_renovacion ?? 30);
      setKpisOcultos(resConfigApp.data.kpis_ocultos || []);
      setHiitConfig({
        tarifa: Number(resConfigApp.data.hiit_tarifa_coach ?? 11000),
        descripcion: resConfigApp.data.hiit_descripcion || '',
        cupo: Number(resConfigApp.data.hiit_cupo ?? 8),
        pruebaActiva: resConfigApp.data.hiit_prueba_activa !== false,
      });
      setInfoGimnasio({
        nombre: resConfigApp.data.gimnasio_nombre || 'CED&S',
        direccion: resConfigApp.data.direccion || '',
        whatsapp: resConfigApp.data.whatsapp || '',
        instagram: resConfigApp.data.instagram || '',
        horario_atencion: resConfigApp.data.horario_atencion || '',
        reglamento: resConfigApp.data.reglamento || '',
        recordatorio_horas: resConfigApp.data.recordatorio_horas ?? 3,
        pago_online_activo: !!resConfigApp.data.pago_online_activo,
      });
    }

    // Si no tiene ficha o no está activo, no se carga nada más (el login le explica por qué).
    if (!yo || yo.estado !== 'activo') return yo;

    // La comercial ve a los alumnos como el equipo (pero no finanzas ni configuración)
    const esStaff = yo.rol === 'coach' || yo.rol === 'head_coach' || yo.rol === 'comercial';
    const esAdmin = yo.rol === 'head_coach';
    const hoy = new Date();
    const haceDias = (n) => {
      const d = new Date(hoy);
      d.setDate(d.getDate() - n);
      return isoLocal(d);
    };
    const hoyISO = isoLocal(hoy);
    // Staff: un año de historia para reportes y pagos. Alumno: las clases de hoy en adelante
    // de todos (para ver cupos y quién va) + todo su propio historial.
    const desdeReservas = esStaff ? haceDias(400) : haceDias(1);
    const sinError = (p) =>
      p.then(
        (r) => r,
        () => ({ data: null })
      );

    const consultaReservas = () => {
      const q = supabase
        .from('reservas')
        .select('*')
        .eq('estado', 'confirmada')
        .order('id');
      return esStaff
        ? q.gte('fecha', desdeReservas)
        : q.or(`fecha.gte.${desdeReservas},usuario_id.eq.${yo.id}`);
    };

    const [
      resUsuarios,
      resPublico,
      resHorarios,
      resPlanes,
      resReservas,
      resNoticias,
      resFotos,
      resRutinas,
      resUsuarioRutinas,
      resHorariosCancelados,
      resCongelaciones,
      resNotificaciones,
      resListaEspera,
      resNotasCoach,
      resSolicitudes,
      resPagos,
      resRegistrosPeso,
      resFinalizadas,
      resObs,
      resAus,
      resReemp,
      resGastos,
      resTarifas,
      resEvaluaciones,
      resPruebas,
      resPlanesSeg,
      resMediciones,
      resDiasRutina,
    ] = await Promise.all(
      [
        esStaff
          ? traerTodo(() => supabase.from('usuarios').select('*').order('id'))
          : Promise.resolve({ data: [yo] }),
        esStaff
          ? Promise.resolve({ data: [] })
          : traerTodo(() =>
              supabase.from('usuarios_publico').select('*').order('id')
            ),
        supabase.from('horarios').select('*'),
        supabase.from('planes').select('*'),
        traerTodo(consultaReservas),
        supabase
          .from('noticias')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(40),
        supabase
          .from('fotos_gym')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase.from('rutinas').select('*'),
        supabase
          .from('usuario_rutina')
          .select('*')
          .order('fecha_asignacion', { ascending: false }),
        traerTodo(() =>
          supabase
            .from('horarios_cancelados')
            .select('*')
            .gte('fecha', haceDias(400))
            .order('id')
        ),
        supabase.from('congelaciones').select('*'),
        supabase
          .from('notificaciones')
          .select('*')
          .eq('usuario_id', yo.id)
          .order('creado_en', { ascending: false })
          .limit(60),
        supabase
          .from('lista_espera')
          .select('*')
          .gte('fecha', hoyISO)
          .order('creado_en', { ascending: true }),
        esStaff
          ? supabase
              .from('notas_coach')
              .select('*')
              .order('creado_en', { ascending: false })
              .limit(300)
          : Promise.resolve({ data: [] }),
        supabase
          .from('solicitudes_fuera_plazo')
          .select('*')
          .gte('creado_en', haceDias(30))
          .order('creado_en', { ascending: false }),
        esAdmin || yo.rol === 'comercial'
          ? // La comercial solo recibe sus propias ventas (lo filtra la base de datos)
            traerTodo(() =>
              supabase
                .from('pagos')
                .select('*')
                .gte('fecha', haceDias(550))
                .order('fecha', { ascending: false })
                .order('id')
            )
          : supabase
              .from('pagos')
              .select('*')
              .eq('usuario_id', yo.id)
              .order('fecha', { ascending: false }),
        esStaff
          ? traerTodo(() =>
              supabase
                .from('registros_peso')
                .select('*')
                .order('creado_en', { ascending: false })
                .order('id')
            )
          : traerTodo(() =>
              supabase
                .from('registros_peso')
                .select('*')
                .eq('usuario_id', yo.id)
                .order('creado_en', { ascending: false })
                .order('id')
            ),
        traerTodo(() =>
          supabase
            .from('clases_finalizadas')
            .select('*')
            .gte('fecha', haceDias(400))
            .order('finalizada_en', { ascending: false })
            .order('id')
        ),
        esStaff
          ? traerTodo(() =>
              supabase
                .from('observaciones_alumno')
                .select('*')
                .order('usuario_id')
            )
          : Promise.resolve({ data: [] }),
        supabase
          .from('ausencias_coach')
          .select('*')
          .gte('fecha', haceDias(60))
          .order('creado_en', { ascending: false }),
        traerTodo(() =>
          supabase
            .from('reemplazos_clase')
            .select('*')
            .gte('fecha', haceDias(400))
            .order('id')
        ),
        esAdmin
          ? supabase
              .from('gastos')
              .select('*')
              .order('fecha', { ascending: false })
          : Promise.resolve({ data: [] }),
        esAdmin
          ? supabase.from('tarifas_coach').select('*')
          : Promise.resolve({ data: [] }),
        esStaff
          ? traerTodo(() =>
              supabase
                .from('evaluaciones_clase')
                .select('*')
                .gte('fecha', haceDias(400))
                .order('id')
            )
          : supabase
              .from('evaluaciones_clase')
              .select('*')
              .eq('usuario_id', yo.id),
        esStaff
          ? supabase
              .from('solicitudes_prueba')
              .select('*')
              .order('creado_en', { ascending: false })
              .limit(200)
          : Promise.resolve({ data: [] }),
        esStaff
          ? traerTodo(() =>
              supabase
                .from('planes_seguimiento')
                .select('*')
                .order('usuario_id')
            )
          : supabase
              .from('planes_seguimiento')
              .select('*')
              .eq('usuario_id', yo.id),
        esStaff
          ? traerTodo(() => supabase.from('mediciones').select('*').order('id'))
          : supabase.from('mediciones').select('*').eq('usuario_id', yo.id),
        esStaff
          ? traerTodo(() =>
              supabase
                .from('rutina_dias_hechos')
                .select('*')
                .gte('fecha', haceDias(400))
                .order('fecha', { ascending: false })
                .order('id')
            )
          : supabase
              .from('rutina_dias_hechos')
              .select('*')
              .eq('usuario_id', yo.id)
              .order('fecha', { ascending: false }),
      ].map(sinError)
    );

    if (resNoticias.data) setNoticias(resNoticias.data);
    if (resFotos.data) setFotosGym(resFotos.data);
    if (resRutinas.data) setRutinas(resRutinas.data);
    if (resUsuarioRutinas.data) setUsuarioRutinas(resUsuarioRutinas.data);
    if (resHorariosCancelados.data)
      setHorariosCancelados(resHorariosCancelados.data);
    if (resCongelaciones.data) setCongelaciones(resCongelaciones.data);
    if (resNotificaciones.data) setNotificaciones(resNotificaciones.data);
    if (resListaEspera.data) setListaEspera(resListaEspera.data);
    if (resNotasCoach.data) setNotasCoach(resNotasCoach.data);
    if (resSolicitudes.data) setSolicitudesFueraPlazo(resSolicitudes.data);
    if (resPagos.data) setPagos(resPagos.data);
    if (resRegistrosPeso.data) setRegistrosPeso(resRegistrosPeso.data);
    if (resFinalizadas.data) setClasesFinalizadas(resFinalizadas.data);
    if (resObs.data) setObservaciones(resObs.data);
    if (resAus.data) setAusenciasCoach(resAus.data);
    if (resReemp.data) setReemplazos(resReemp.data);
    if (resGastos.data) setGastos(resGastos.data);
    if (resTarifas.data) {
      setTarifasCoach(
        Object.fromEntries(
          resTarifas.data.map((t) => [t.coach_id, Number(t.valor_clase) || 0])
        )
      );
    }
    if (resEvaluaciones.data) setEvaluaciones(resEvaluaciones.data);
    if (resPruebas.data) setSolicitudesPrueba(resPruebas.data);
    if (resPlanesSeg.data) setPlanesSeguimiento(resPlanesSeg.data);
    if (resMediciones.data) setMediciones(resMediciones.data);
    if (resDiasRutina?.data) setDiasRutinaHechos(resDiasRutina.data);

    // El alumno ve su ficha completa; del resto solo nombre/rol/foto (vista usuarios_publico),
    // para ver quién va a cada clase.
    let lista = resUsuarios.data || [yo];
    if (!lista.some((u) => u.id === yo.id)) lista = [yo, ...lista];
    if (resPublico.data) {
      const ids = new Set(lista.map((u) => u.id));
      lista = [...lista, ...resPublico.data.filter((u) => !ids.has(u.id))];
    }
    setUsuarios(lista);
    if (resHorarios.data) setHorarios(resHorarios.data);
    if (resReservas.data) setReservas(resReservas.data);
    if (resPlanes.data) {
      const planesObj = {};
      resPlanes.data.forEach((p) => {
        planesObj[p.id] = p;
      });
      setPlanes(planesObj);
    }

    setUsuarioActual(yo);
    return yo;
  }

  async function actualizarLogo(dataUrl) {
    await supabase
      .from('configuracion_app')
      .update({ logo_url: dataUrl })
      .eq('id', 'global');
    setLogoUrl(dataUrl);
  }

  async function actualizarPoliticas(datos) {
    await supabase.from('configuracion_app').update(datos).eq('id', 'global');
    if (datos.horas_anticipacion !== undefined)
      setHorasAnticipacion(datos.horas_anticipacion);
    if (datos.horas_reserva !== undefined) setHorasReserva(datos.horas_reserva);
    if (datos.dias_renovacion !== undefined)
      setDiasRenovacion(datos.dias_renovacion);
  }

  async function guardarKpisOcultos(lista) {
    setKpisOcultos(lista);
    const { error } = await supabase
      .from('configuracion_app')
      .update({ kpis_ocultos: lista })
      .eq('id', 'global');
    if (error)
      return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    return { ok: true };
  }

  async function actualizarInfoGimnasio(datos) {
    const { error } = await supabase
      .from('configuracion_app')
      .update(datos)
      .eq('id', 'global');
    if (error)
      return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    setInfoGimnasio((prev) => ({
      ...prev,
      ...datos,
      nombre: datos.gimnasio_nombre ?? prev.nombre,
    }));
    return { ok: true, mensaje: 'Datos del gimnasio guardados.' };
  }

  // El alumno cambia su contraseña estando dentro de la app.
  async function cambiarContrasena(actual, nueva) {
    if (!nueva || nueva.length < 6)
      return {
        ok: false,
        mensaje: 'La nueva contraseña debe tener al menos 6 caracteres.',
      };
    // Se verifica la contraseña actual volviendo a iniciar sesión.
    const { error: errorActual } = await supabase.auth.signInWithPassword({
      email: usuarioActual.correo,
      password: actual,
    });
    if (errorActual)
      return { ok: false, mensaje: 'La contraseña actual no es correcta.' };
    const { error } = await supabase.auth.updateUser({ password: nueva });
    if (error) {
      if (
        (error.message || '').toLowerCase().includes('different from the old')
      )
        return {
          ok: false,
          mensaje: 'La nueva contraseña debe ser distinta a la actual.',
        };
      return { ok: false, mensaje: 'No se pudo cambiar: ' + error.message };
    }
    return { ok: true, mensaje: 'Contraseña actualizada.' };
  }

  async function login(correo, password, mantener = true) {
    try {
      if (mantener) localStorage.removeItem('cedys_no_mantener');
      else {
        localStorage.setItem('cedys_no_mantener', '1');
        sessionStorage.setItem('cedys_sesion_viva', '1');
      }
    } catch (e) {
      // sin almacenamiento disponible
    }
    const { data, error: errorAuth } = await supabase.auth.signInWithPassword({
      email: correo.trim(),
      password,
    });

    if (errorAuth) {
      const texto = (errorAuth.message || '').toLowerCase();
      if (texto.includes('not confirmed')) {
        setError(
          'Tu correo todavía no está confirmado. Revisa tu bandeja (y spam) o pide al gimnasio que confirme tu cuenta.'
        );
      } else if (
        texto.includes('invalid login') ||
        texto.includes('invalid credentials')
      ) {
        setError(
          'Correo o contraseña incorrectos. Si no la recuerdas, usa "Olvidé mi contraseña".'
        );
      } else if (texto.includes('rate limit') || texto.includes('too many')) {
        setError(
          'Demasiados intentos. Espera unos minutos y vuelve a intentar.'
        );
      } else {
        setError('No se pudo iniciar sesión: ' + errorAuth.message);
      }
      return false;
    }

    const encontrado = await cargarDatos(data.user.id);

    if (!encontrado) {
      setError('No encontramos tu perfil. Contacta al administrador.');
      await cerrarSesionLocal();
      return false;
    }
    if (encontrado.estado === 'pendiente') {
      setError('Tu cuenta está pendiente de aprobación por el administrador.');
      await cerrarSesionLocal();
      return false;
    }
    if (encontrado.estado === 'inactivo') {
      setError(
        'Tu cuenta está desactivada. Contacta al gimnasio para más información.'
      );
      await cerrarSesionLocal();
      return false;
    }

    setError('');
    return true;
  }

  async function logout() {
    await cerrarSesionLocal();
    setUsuarioActual(null);
    setVistaComo(null);
  }

  async function solicitarRecuperacion(correo) {
    // El link del correo lleva a la pantalla para escribir la contraseña nueva.
    const { error } = await supabase.auth.resetPasswordForEmail(
      correo.trim().toLowerCase(),
      {
        redirectTo: `${window.location.origin}/nueva-contrasena`,
      }
    );
    if (error)
      return {
        ok: false,
        mensaje: 'No pudimos procesar la solicitud: ' + error.message,
      };
    return {
      ok: true,
      mensaje:
        'Si ese correo existe, te enviamos un correo con un código de 6 dígitos (y un link). Revisa también la carpeta de spam.',
    };
  }

  // Recuperar contraseña con el código de 6 dígitos del correo (no depende del link).
  async function restablecerConCodigo(correo, codigo, nueva) {
    const email = (correo || '').trim().toLowerCase();
    const token = String(codigo || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(token))
      return {
        ok: false,
        mensaje: 'El código tiene 6 números. Revisa el correo.',
      };
    if (!nueva || nueva.length < 6)
      return {
        ok: false,
        mensaje: 'La contraseña nueva debe tener al menos 6 caracteres.',
      };
    const { error } = await supabase.auth.verifyOtp({
      email,
      token,
      type: 'recovery',
    });
    if (error) {
      return {
        ok: false,
        mensaje: (error.message || '').toLowerCase().includes('expired')
          ? 'El código venció. Pide uno nuevo.'
          : 'El código no es correcto o ya se usó. Pide uno nuevo.',
      };
    }
    const { error: errClave } = await supabase.auth.updateUser({
      password: nueva,
    });
    await cerrarSesionLocal();
    if (errClave) {
      if (
        (errClave.message || '')
          .toLowerCase()
          .includes('different from the old')
      )
        return {
          ok: false,
          mensaje: 'La contraseña nueva debe ser distinta a la anterior.',
        };
      return {
        ok: false,
        mensaje: 'No se pudo cambiar la contraseña: ' + errClave.message,
      };
    }
    return {
      ok: true,
      mensaje: '¡Listo! Ya puedes entrar con tu nueva contraseña.',
    };
  }

  // Herramientas del admin para el acceso de un alumno (función admin-usuarios en Supabase)
  async function adminAcceso(accion, usuarioId, extra = {}) {
    const { data, error } = await supabase.functions.invoke('admin-usuarios', {
      body: { accion, usuario_id: usuarioId, ...extra },
    });
    if (error || !data?.ok) {
      let detalle = data?.error || '';
      try {
        if (!detalle && error?.context?.json)
          detalle = (await error.context.json())?.error || '';
      } catch (e) {
        // sin detalle
      }
      return {
        ok: false,
        mensaje:
          detalle ||
          'No se pudo conectar con la función "admin-usuarios". Revisa que esté creada en Supabase (Edge Functions).',
      };
    }
    return data;
  }

  // El admin también es coach y usuario en la vida real. Esto le permite
  // "verse a sí mismo" como coach o usuario sin cambiar su rol real en la base de datos.
  // Los coaches también entrenan, así que pueden alternar entre vista Coach y Usuario.
  const rolEfectivo =
    usuarioActual?.rol === 'head_coach'
      ? vistaComo || 'head_coach'
      : usuarioActual?.rol === 'coach'
      ? vistaComo === 'usuario'
        ? 'usuario'
        : 'coach'
      : usuarioActual?.rol === 'comercial'
      ? vistaComo === 'usuario'
        ? 'usuario'
        : 'comercial'
      : usuarioActual?.rol;

  function cambiarVista(nuevaVista) {
    setVistaComo(nuevaVista);
  }

  function sesionesRestantes(usuario) {
    if (!usuario) return null;
    const plan = usuario.plan_id ? planes[usuario.plan_id] : null;
    const total =
      usuario.plan_sesiones_personalizado || plan?.cantidad_sesiones || null;
    if (total === null) return null;
    const extra = usuario.sesiones_extra || 0;
    return total + extra - usuario.sesiones_usadas;
  }

  // Suma o resta sesiones usadas directo en la base de datos. Así no importa si el teléfono
  // tenía un número viejo guardado (antes eso hacía que el contador se desordenara).
  async function moverSesiones(usuarioId, delta, respaldo) {
    const { data, error } = await supabase.rpc('mover_sesiones', {
      p_usuario: usuarioId,
      p_delta: delta,
    });
    if (error) {
      console.error('mover_sesiones falló:', error);
      return { nuevo: respaldo, error };
    }
    return { nuevo: typeof data === 'number' ? data : respaldo, error: null };
  }

  function syncUsuario(usuarioActualizado) {
    setUsuarios((prev) =>
      prev.map((u) => (u.id === usuarioActualizado.id ? usuarioActualizado : u))
    );
    if (usuarioActual?.id === usuarioActualizado.id)
      setUsuarioActual(usuarioActualizado);
  }

  // Revisa si el alumno puede tomar una clase en esa fecha (plan, vencimiento,
  // congelamiento, clase cancelada). Devuelve el motivo si NO puede, o null.
  function motivoNoPuedeReservar(usuario, horarioId, fecha) {
    if (!usuario) return 'Debes iniciar sesión.';
    if (usuario.estado !== 'activo')
      return 'Tu cuenta está desactivada. Contacta al gimnasio para más información.';
    if (horarioEstaCancelado(horarioId, fecha))
      return 'Esta clase fue cancelada.';
    // El staff (coach/admin) puede tomar clases sin plan. La comercial también es alumna: usa su plan.
    if (usuario.rol === 'usuario' || usuario.rol === 'comercial') {
      if (!usuario.plan_id)
        return 'No tienes un plan asignado. Habla con el gimnasio para activarlo.';
      const vence = fechaVenceDe(usuario, planes, diasRenovacion);
      if (vence && fecha >= vence)
        return `Tu plan vence el ${fechaLarga(
          vence
        )}. Renuévalo para reservar clases desde esa fecha.`;
      const congelado = congelaciones.find(
        (c) =>
          c.usuario_id === usuario.id &&
          c.estado === 'aprobada' &&
          c.fecha_inicio <= fecha &&
          c.fecha_fin >= fecha
      );
      if (congelado)
        return `Tu membresía está congelada hasta el ${fechaLarga(
          congelado.fecha_fin
        )}.`;
    }
    return null;
  }

  async function reservarClase(horarioId, fecha) {
    const horario = horarios.find((h) => h.id === horarioId);
    if (!horario) return { ok: false, mensaje: 'Horario no encontrado.' };

    const motivo = motivoNoPuedeReservar(usuarioActual, horarioId, fecha);
    if (motivo) return { ok: false, mensaje: motivo };

    if (reservaBloqueada(fecha, horario.hora, horasReserva)) {
      return {
        ok: false,
        mensaje: `Ya no puedes reservar este horario (falta menos de ${horasReserva} horas para que empiece).`,
      };
    }

    const inscritosActuales =
      reservas.filter(
        (r) =>
          r.horario_id === horarioId &&
          r.fecha === fecha &&
          r.estado === 'confirmada'
      ).length + pruebasEn(horarioId, fecha);

    if (inscritosActuales >= horario.cupo_max) {
      return { ok: false, mensaje: 'No quedan cupos en este horario.' };
    }

    const yaReservada = reservas.some(
      (r) =>
        r.horario_id === horarioId &&
        r.fecha === fecha &&
        r.usuario_id === usuarioActual.id &&
        r.estado === 'confirmada'
    );
    if (yaReservada)
      return { ok: false, mensaje: 'Ya tienes una reserva en este horario.' };

    const restantes = sesionesRestantes(usuarioActual);
    if (restantes !== null && restantes <= 0) {
      return {
        ok: false,
        mensaje: 'No te quedan sesiones disponibles en tu plan.',
      };
    }

    const { data: nuevaReserva, error: errorReserva } = await supabase
      .from('reservas')
      .insert({
        horario_id: horarioId,
        usuario_id: usuarioActual.id,
        fecha,
        estado: 'confirmada',
      })
      .select()
      .single();

    if (errorReserva) {
      if (String(errorReserva.message).includes('CUPO_LLENO')) {
        cargarPruebasCupo();
        return { ok: false, mensaje: 'No quedan cupos en este horario.' };
      }
      return {
        ok: false,
        mensaje: 'Error al reservar: ' + errorReserva.message,
      };
    }

    const { nuevo: nuevasSesiones, error: errorUsuario } = await moverSesiones(
      usuarioActual.id,
      1,
      (usuarioActual.sesiones_usadas || 0) + 1
    );

    if (errorUsuario)
      return {
        ok: false,
        mensaje: 'Error al actualizar sesiones: ' + errorUsuario.message,
      };

    setReservas((prev) =>
      prev.some((r) => r.id === nuevaReserva.id)
        ? prev
        : [...prev, nuevaReserva]
    );
    syncUsuario({ ...usuarioActual, sesiones_usadas: nuevasSesiones });
    avisarCoachReserva(
      horario,
      fecha,
      `${usuarioActual.nombre} reservó tu clase de las ${
        horario.hora
      } del ${fechaLarga(fecha)} (${inscritosActuales + 1}/${
        horario.cupo_max
      }).`
    );

    return { ok: true, mensaje: 'Reserva confirmada.' };
  }

  // Reserva el mismo horario fijo en varias fechas (reserva recurrente).
  // Se salta las fechas donde no se puede y devuelve el detalle de cada una.
  async function reservarVarias(horarioId, fechas) {
    const horario = horarios.find((h) => h.id === horarioId);
    if (!horario)
      return { ok: false, mensaje: 'Horario no encontrado.', detalle: [] };

    let usadas = usuarioActual.sesiones_usadas || 0;
    const restantesInicial = sesionesRestantes(usuarioActual);
    let disponibles = restantesInicial;
    const detalle = [];
    const nuevas = [];

    for (const fecha of fechas) {
      const motivo = motivoNoPuedeReservar(usuarioActual, horarioId, fecha);
      if (motivo) {
        detalle.push({ fecha, ok: false, motivo });
        continue;
      }
      if (reservaBloqueada(fecha, horario.hora, horasReserva)) {
        detalle.push({ fecha, ok: false, motivo: 'Ya cerraron las reservas' });
        continue;
      }
      const ya = reservas.some(
        (r) =>
          r.horario_id === horarioId &&
          r.fecha === fecha &&
          r.usuario_id === usuarioActual.id &&
          r.estado === 'confirmada'
      );
      if (ya) {
        detalle.push({ fecha, ok: true, motivo: 'Ya la tenías' });
        continue;
      }
      const inscritos =
        reservas.filter(
          (r) =>
            r.horario_id === horarioId &&
            r.fecha === fecha &&
            r.estado === 'confirmada'
        ).length + pruebasEn(horarioId, fecha);
      if (inscritos >= horario.cupo_max) {
        detalle.push({ fecha, ok: false, motivo: 'Clase llena' });
        continue;
      }
      if (disponibles !== null && disponibles <= 0) {
        detalle.push({ fecha, ok: false, motivo: 'Sin sesiones disponibles' });
        continue;
      }
      const { data, error } = await supabase
        .from('reservas')
        .insert({
          horario_id: horarioId,
          usuario_id: usuarioActual.id,
          fecha,
          estado: 'confirmada',
        })
        .select()
        .single();
      if (error) {
        detalle.push({
          fecha,
          ok: false,
          motivo: String(error.message).includes('CUPO_LLENO')
            ? 'Clase llena'
            : 'Error al reservar',
        });
        continue;
      }
      nuevas.push(data);
      usadas += 1;
      if (disponibles !== null) disponibles -= 1;
      detalle.push({ fecha, ok: true, motivo: 'Reservada' });
    }

    if (nuevas.length > 0) {
      usadas = (await moverSesiones(usuarioActual.id, nuevas.length, usadas)).nuevo;
      setReservas((prev) => [
        ...prev,
        ...nuevas.filter((n) => !prev.some((r) => r.id === n.id)),
      ]);
      syncUsuario({ ...usuarioActual, sesiones_usadas: usadas });
    }
    if (nuevas.length > 0) {
      avisarCoachReserva(
        horario,
        nuevas[0].fecha,
        `${usuarioActual.nombre} reservó ${nuevas.length} clase${
          nuevas.length !== 1 ? 's' : ''
        } de las ${horario.hora} (desde el ${fechaLarga(nuevas[0].fecha)}).`
      );
    }
    return { ok: nuevas.length > 0, reservadas: nuevas.length, detalle };
  }

  // --- Solicitudes de hora fuera de plazo ---
  // El alumno pide entrar a una clase del mismo día que ya cerró reservas;
  // el admin la aprueba (se crea la reserva) o la rechaza.

  function solicitudFueraPlazoDe(horarioId, fecha) {
    if (!usuarioActual) return null;
    return (
      solicitudesFueraPlazo.find(
        (s) =>
          s.horario_id === horarioId &&
          s.fecha === fecha &&
          s.usuario_id === usuarioActual.id
      ) || null
    );
  }

  async function solicitarFueraDePlazo(horarioId, fecha) {
    const motivo = motivoNoPuedeReservar(usuarioActual, horarioId, fecha);
    if (motivo) return { ok: false, mensaje: motivo };
    const horario = horarios.find((h) => h.id === horarioId);
    if (!horario) return { ok: false, mensaje: 'Horario no encontrado.' };

    const yaReservada = reservas.some(
      (r) =>
        r.horario_id === horarioId &&
        r.fecha === fecha &&
        r.usuario_id === usuarioActual.id &&
        r.estado === 'confirmada'
    );
    if (yaReservada)
      return { ok: false, mensaje: 'Ya tienes una reserva en este horario.' };

    const previa = solicitudFueraPlazoDe(horarioId, fecha);
    if (previa && previa.estado === 'pendiente') {
      return {
        ok: false,
        mensaje:
          'Ya enviaste una solicitud para esta clase. Está a espera de aprobación.',
      };
    }

    const restantes = sesionesRestantes(usuarioActual);
    if (restantes !== null && restantes <= 0) {
      return {
        ok: false,
        mensaje: 'No te quedan sesiones disponibles en tu plan.',
      };
    }

    const { data, error } = await supabase
      .from('solicitudes_fuera_plazo')
      .insert({
        horario_id: horarioId,
        usuario_id: usuarioActual.id,
        fecha,
        estado: 'pendiente',
      })
      .select()
      .single();

    if (error)
      return {
        ok: false,
        mensaje: 'No se pudo enviar la solicitud: ' + error.message,
      };

    setSolicitudesFueraPlazo((prev) =>
      prev.some((s) => s.id === data.id) ? prev : [data, ...prev]
    );

    const admins = usuarios.filter((u) => u.rol === 'head_coach');
    for (const admin of admins) {
      await crearNotificacion(
        admin.id,
        `${usuarioActual.nombre} solicita hora fuera de plazo para la clase de las ${horario.hora} (${fecha}). Revísala en Usuarios.`
      );
    }

    return {
      ok: true,
      mensaje: 'Solicitud enviada. A espera de aprobación del administrador.',
    };
  }

  async function aprobarSolicitudFueraPlazo(solicitudId) {
    const sol = solicitudesFueraPlazo.find((s) => s.id === solicitudId);
    if (!sol) return { ok: false, mensaje: 'Solicitud no encontrada.' };

    const horario = horarios.find((h) => h.id === sol.horario_id);
    const alumno = usuarios.find((u) => u.id === sol.usuario_id);

    const yaReservada = reservas.some(
      (r) =>
        r.horario_id === sol.horario_id &&
        r.fecha === sol.fecha &&
        r.usuario_id === sol.usuario_id &&
        r.estado === 'confirmada'
    );

    if (!yaReservada) {
      const { data: nuevaReserva, error: errorReserva } = await supabase
        .from('reservas')
        .insert({
          horario_id: sol.horario_id,
          usuario_id: sol.usuario_id,
          fecha: sol.fecha,
          estado: 'confirmada',
        })
        .select()
        .single();
      if (errorReserva)
        return {
          ok: false,
          mensaje: 'No se pudo crear la reserva: ' + errorReserva.message,
        };
      setReservas((prev) =>
        prev.some((r) => r.id === nuevaReserva.id)
          ? prev
          : [...prev, nuevaReserva]
      );

      if (alumno) {
        const { nuevo: nuevasSesiones } = await moverSesiones(
          alumno.id,
          1,
          (alumno.sesiones_usadas || 0) + 1
        );
        setUsuarios((prev) =>
          prev.map((u) =>
            u.id === alumno.id ? { ...u, sesiones_usadas: nuevasSesiones } : u
          )
        );
        if (usuarioActual?.id === alumno.id) {
          setUsuarioActual((prev) => ({
            ...prev,
            sesiones_usadas: nuevasSesiones,
          }));
        }
      }
    }

    const { error } = await supabase
      .from('solicitudes_fuera_plazo')
      .update({ estado: 'aprobada' })
      .eq('id', solicitudId);
    if (error)
      return {
        ok: false,
        mensaje: 'No se pudo actualizar la solicitud: ' + error.message,
      };
    setSolicitudesFueraPlazo((prev) =>
      prev.map((s) => (s.id === solicitudId ? { ...s, estado: 'aprobada' } : s))
    );

    if (alumno) {
      await crearNotificacion(
        alumno.id,
        `¡Tu solicitud fue aprobada! Quedaste inscrito en la clase de las ${
          horario?.hora || ''
        } (${sol.fecha}).`
      );
    }
    return { ok: true, mensaje: 'Solicitud aprobada.' };
  }

  async function rechazarSolicitudFueraPlazo(solicitudId) {
    const sol = solicitudesFueraPlazo.find((s) => s.id === solicitudId);
    if (!sol) return { ok: false, mensaje: 'Solicitud no encontrada.' };
    const horario = horarios.find((h) => h.id === sol.horario_id);

    const { error } = await supabase
      .from('solicitudes_fuera_plazo')
      .update({ estado: 'rechazada' })
      .eq('id', solicitudId);
    if (error)
      return {
        ok: false,
        mensaje: 'No se pudo actualizar la solicitud: ' + error.message,
      };
    setSolicitudesFueraPlazo((prev) =>
      prev.map((s) =>
        s.id === solicitudId ? { ...s, estado: 'rechazada' } : s
      )
    );

    await crearNotificacion(
      sol.usuario_id,
      `Tu solicitud para la clase de las ${horario?.hora || ''} (${
        sol.fecha
      }) no fue aprobada.`
    );
    return { ok: true, mensaje: 'Solicitud rechazada.' };
  }

  async function cancelarReserva(reservaId) {
    const reserva = reservas.find((r) => r.id === reservaId);
    if (!reserva) return;

    const horario = horarios.find((h) => h.id === reserva.horario_id);
    if (horario?.tipo === 'hiit') {
      const r = await cancelarHiit(reservaId);
      return { tardia: !!r.tardia, mensaje: r.mensaje, ok: r.ok };
    }
    const tardia = horario
      ? esCancelacionTardia(reserva.fecha, horario.hora, horasAnticipacion)
      : false;

    await supabase
      .from('reservas')
      .update({
        estado: 'cancelada',
        cancelado_en: new Date().toISOString(),
        penalizada: tardia,
      })
      .eq('id', reservaId);

    setReservas((prev) => prev.filter((r) => r.id !== reservaId));

    if (usuarioActual && !tardia) {
      const { nuevo: nuevasSesiones } = await moverSesiones(
        usuarioActual.id,
        -1,
        Math.max(0, (usuarioActual.sesiones_usadas || 0) - 1)
      );
      syncUsuario({ ...usuarioActual, sesiones_usadas: nuevasSesiones });
    }

    if (horario) {
      await avisarPrimeroEnListaEspera(horario.id, reserva.fecha);
      avisarCoachReserva(
        horario,
        reserva.fecha,
        `${usuarioActual?.nombre || 'Un alumno'} canceló su reserva de las ${
          horario.hora
        } del ${fechaLarga(reserva.fecha)}.`
      );
    }

    return { tardia };
  }

  // Cancela la reserva de un alumno específico desde la vista de admin (Clases).
  // No penaliza al alumno (fue el gimnasio quien lo sacó) y le avisa por notificación.
  // El admin/coach inscribe a un alumno en una clase (sin que el alumno reserve).
  // Se salta el límite de horas de anticipación; descuenta la clase del alumno.
  async function reservarParaAlumno(horarioId, fecha, usuarioId, opciones = {}) {
    const horario = horarios.find((h) => h.id === horarioId);
    const alumno = usuarios.find((u) => u.id === usuarioId);
    if (!horario || !alumno)
      return { ok: false, mensaje: 'No se encontró la clase o el alumno.' };
    if (horarioEstaCancelado(horarioId, fecha))
      return { ok: false, mensaje: 'Esta clase está cancelada ese día.' };

    const inscritos = reservas.filter(
      (r) =>
        r.horario_id === horarioId &&
        r.fecha === fecha &&
        r.estado === 'confirmada'
    );
    if (inscritos.some((r) => r.usuario_id === usuarioId))
      return { ok: false, mensaje: `${alumno.nombre} ya está en esta clase.` };
    if (inscritos.length >= horario.cupo_max && !opciones.sobrecupo)
      return { ok: false, lleno: true, mensaje: 'La clase está llena.' };

    const { data: nuevaReserva, error } = await supabase
      .from('reservas')
      .insert({
        horario_id: horarioId,
        usuario_id: usuarioId,
        fecha,
        estado: 'confirmada',
      })
      .select()
      .single();
    if (error)
      return { ok: false, mensaje: 'No se pudo inscribir: ' + error.message };

    const restantesAntes = sesionesRestantes(alumno);
    const { nuevo: nuevasSesiones } = await moverSesiones(
      usuarioId,
      1,
      (alumno.sesiones_usadas || 0) + 1
    );
    setUsuarios((prev) =>
      prev.map((u) =>
        u.id === usuarioId ? { ...u, sesiones_usadas: nuevasSesiones } : u
      )
    );
    setReservas((prev) =>
      prev.some((r) => r.id === nuevaReserva.id) ? prev : [...prev, nuevaReserva]
    );
    registrarActividad(
      'Alumno inscrito por el gimnasio',
      `${alumno.nombre} · ${horario.hora} ${fecha}`
    );
    await crearNotificacion(
      usuarioId,
      `El gimnasio te inscribió en la clase de las ${horario.hora} del ${fechaLarga(
        fecha
      )}.`
    );
    avisarCoachReserva(
      horario,
      fecha,
      `${alumno.nombre} fue inscrito/a en tu clase de las ${
        horario.hora
      } del ${fechaLarga(fecha)} (${inscritos.length + 1}/${horario.cupo_max}).`
    );
    const aviso =
      restantesAntes !== null && restantesAntes <= 0
        ? ' Ojo: ya no le quedaban clases en su plan.'
        : '';
    return { ok: true, mensaje: `${alumno.nombre} quedó inscrito/a.${aviso}` };
  }

  async function cancelarReservaAdmin(reservaId) {
    const reserva = reservas.find((r) => r.id === reservaId);
    if (!reserva) return { ok: false, mensaje: 'Reserva no encontrada.' };

    const horario = horarios.find((h) => h.id === reserva.horario_id);
    if (horario?.tipo === 'hiit') {
      const r = await cancelarHiit(reservaId);
      if (r.ok) {
        crearNotificacion(reserva.usuario_id, `El gimnasio canceló tu reserva HIIT de las ${horario.hora} del ${fechaLarga(reserva.fecha)}. Se te devolvió la clase.`);
      }
      return r;
    }

    await supabase
      .from('reservas')
      .update({
        estado: 'cancelada',
        cancelado_en: new Date().toISOString(),
        penalizada: false,
      })
      .eq('id', reservaId);

    setReservas((prev) => prev.filter((r) => r.id !== reservaId));

    const usuarioAfectado = usuarios.find((u) => u.id === reserva.usuario_id);
    if (usuarioAfectado) {
      const { nuevo: nuevasSesiones } = await moverSesiones(
        usuarioAfectado.id,
        -1,
        Math.max(0, (usuarioAfectado.sesiones_usadas || 0) - 1)
      );
      setUsuarios((prev) =>
        prev.map((u) =>
          u.id === usuarioAfectado.id
            ? { ...u, sesiones_usadas: nuevasSesiones }
            : u
        )
      );
      if (usuarioActual?.id === usuarioAfectado.id) {
        setUsuarioActual((prev) => ({
          ...prev,
          sesiones_usadas: nuevasSesiones,
        }));
      }
      await crearNotificacion(
        usuarioAfectado.id,
        `Fuiste retirado/a de la clase de las ${horario?.hora || ''} del ${
          reserva.fecha
        }. No se descontó la sesión.`
      );
    }

    if (horario) {
      await avisarPrimeroEnListaEspera(horario.id, reserva.fecha);
    }

    return { ok: true };
  }

  // --- Lista de espera ---

  function estaEnListaEspera(horarioId, fecha) {
    return listaEspera.some(
      (l) =>
        l.horario_id === horarioId &&
        l.fecha === fecha &&
        l.usuario_id === usuarioActual.id
    );
  }

  function listaEsperaDe(horarioId, fecha) {
    return listaEspera.filter(
      (l) => l.horario_id === horarioId && l.fecha === fecha
    );
  }

  async function anotarseListaEspera(horarioId, fecha) {
    const { data, error } = await supabase
      .from('lista_espera')
      .insert({ horario_id: horarioId, fecha, usuario_id: usuarioActual.id })
      .select()
      .single();
    if (error)
      return { ok: false, mensaje: 'No se pudo anotar en la lista de espera.' };
    setListaEspera((prev) => [...prev, data]);
    return {
      ok: true,
      mensaje:
        'Quedaste en la lista de espera. Te avisaremos si se libera un cupo.',
    };
  }

  async function quitarseListaEspera(entradaId) {
    await supabase.from('lista_espera').delete().eq('id', entradaId);
    setListaEspera((prev) => prev.filter((l) => l.id !== entradaId));
  }

  async function avisarPrimeroEnListaEspera(horarioId, fecha) {
    const enEspera = listaEspera
      .filter((l) => l.horario_id === horarioId && l.fecha === fecha)
      .sort((a, b) => new Date(a.creado_en) - new Date(b.creado_en));
    const primero = enEspera[0];
    if (!primero) return;

    const horario = horarios.find((h) => h.id === horarioId);
    await crearNotificacion(
      primero.usuario_id,
      `¡Se liberó un cupo en la clase de las ${
        horario?.hora || ''
      } del ${fecha}! Entra a reservar antes de que se ocupe.`
    );
    await supabase.from('lista_espera').delete().eq('id', primero.id);
    setListaEspera((prev) => prev.filter((l) => l.id !== primero.id));
  }

  // Corrección manual del admin: deja las sesiones usadas y las extra en el número que indique.
  async function ajustarSesiones(usuarioId, { usadas, extra }) {
    const usuario = usuarios.find((u) => u.id === usuarioId);
    if (!usuario) return { ok: false, mensaje: 'Alumno no encontrado.' };
    const cambios = {
      sesiones_usadas: Math.max(0, Math.round(Number(usadas) || 0)),
      sesiones_extra: Math.max(0, Math.round(Number(extra) || 0)),
    };
    const { error } = await supabase.from('usuarios').update(cambios).eq('id', usuarioId);
    if (error) return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    registrarActividad(
      'Sesiones corregidas',
      `${usuario.nombre} · usadas ${usuario.sesiones_usadas || 0}→${cambios.sesiones_usadas}, extra ${
        usuario.sesiones_extra || 0
      }→${cambios.sesiones_extra}`
    );
    setUsuarios((prev) => prev.map((u) => (u.id === usuarioId ? { ...u, ...cambios } : u)));
    if (usuarioActual?.id === usuarioId) syncUsuario({ ...usuarioActual, ...cambios });
    return { ok: true, mensaje: 'Sesiones actualizadas.' };
  }

  async function agregarSesionesExtra(usuarioId, cantidad) {
    registrarActividad(
      'Sesiones extra',
      `${usuarios.find((u) => u.id === usuarioId)?.nombre || ''} · +${cantidad}`
    );
    const usuario = usuarios.find((u) => u.id === usuarioId);
    if (!usuario) return { ok: false, mensaje: 'Usuario no encontrado.' };

    const nuevoExtra = (usuario.sesiones_extra || 0) + Number(cantidad);
    const { error } = await supabase
      .from('usuarios')
      .update({ sesiones_extra: nuevoExtra })
      .eq('id', usuarioId);
    if (error)
      return { ok: false, mensaje: 'No se pudo agregar las sesiones.' };

    setUsuarios((prev) =>
      prev.map((u) =>
        u.id === usuarioId ? { ...u, sesiones_extra: nuevoExtra } : u
      )
    );
    if (usuarioActual?.id === usuarioId)
      syncUsuario({ ...usuarioActual, sesiones_extra: nuevoExtra });

    return {
      ok: true,
      mensaje:
        cantidad < 0
          ? `Se restaron ${Math.abs(cantidad)} sesión(es).`
          : `Se agregaron ${cantidad} sesión(es).`,
    };
  }

  // --- Notas de coach ---

  function finalizacionDe(horarioId, fecha) {
    return (
      clasesFinalizadas.find(
        (c) => String(c.horario_id) === String(horarioId) && c.fecha === fecha
      ) || null
    );
  }

  // Cierra la clase: exige asistencia marcada a todos y un comentario.
  // Una clase sin alumnos solo la puede registrar el admin (permitirSinAlumnos).
  async function finalizarClase(
    horarioId,
    fecha,
    comentario,
    { permitirSinAlumnos = false } = {}
  ) {
    const inscritas = reservasDeClase(horarioId, fecha);
    if (inscritas.length === 0 && !permitirSinAlumnos) {
      return {
        ok: false,
        mensaje:
          'Esta clase no tuvo alumnos inscritos, así que no cuenta como realizada. Solo el admin puede registrarla.',
      };
    }
    const sinMarcar = inscritas.filter(
      (r) => r.asistio !== true && r.asistio !== false
    );
    if (sinMarcar.length > 0) {
      return {
        ok: false,
        mensaje: `Falta marcar la asistencia de ${sinMarcar.length} ${
          sinMarcar.length === 1 ? 'alumno' : 'alumnos'
        }.`,
      };
    }
    const texto = (comentario || '').trim();
    if (!texto)
      return {
        ok: false,
        mensaje: 'Escribe un comentario (por ejemplo: Sin novedades).',
      };

    // La clase se le registra al coach a cargo del horario (aunque la cierre el admin).
    const horario = horarios.find((h) => h.id === horarioId);
    const { data, error } = await supabase
      .from('clases_finalizadas')
      .upsert(
        {
          horario_id: String(horarioId),
          fecha,
          coach_id: coachDeClase(horario, fecha).id || usuarioActual.id,
          coach_nombre:
            coachDeClase(horario, fecha).nombre || usuarioActual.nombre,
          comentario: texto,
          presentes: inscritas.filter((r) => r.asistio === true).length,
          ausentes: inscritas.filter((r) => r.asistio === false).length,
          registrada_por: usuarioActual.nombre,
          finalizada_en: new Date().toISOString(),
        },
        { onConflict: 'horario_id,fecha' }
      )
      .select()
      .single();
    if (error)
      return {
        ok: false,
        mensaje: 'No se pudo finalizar la clase: ' + error.message,
      };
    setClasesFinalizadas((prev) => [
      data,
      ...prev.filter((c) => c.id !== data.id),
    ]);

    // Si el coach deja algo distinto a "Sin novedades", se avisa al admin.
    if (
      texto.toLowerCase() !== 'sin novedades' &&
      usuarioActual.rol !== 'head_coach'
    ) {
      const admins = usuarios.filter((u) => u.rol === 'head_coach');
      for (const admin of admins) {
        await crearNotificacion(
          admin.id,
          `${usuarioActual.nombre} finalizó la clase de las ${
            horario?.hora || ''
          } (${fecha}): ${texto}`
        );
      }
    }
    return { ok: true, mensaje: 'Clase finalizada.' };
  }

  // Permite corregir: vuelve a abrir una clase finalizada.
  async function reabrirClase(horarioId, fecha) {
    const fin = finalizacionDe(horarioId, fecha);
    if (!fin) return { ok: true };
    const { error } = await supabase
      .from('clases_finalizadas')
      .delete()
      .eq('id', fin.id);
    if (error)
      return { ok: false, mensaje: 'No se pudo reabrir: ' + error.message };
    setClasesFinalizadas((prev) => prev.filter((c) => c.id !== fin.id));
    return { ok: true };
  }

  async function crearNotaCoach(horarioId, fecha, nota) {
    const { data, error } = await supabase
      .from('notas_coach')
      .insert({
        horario_id: horarioId,
        fecha,
        coach_id: usuarioActual.id,
        nota,
      })
      .select()
      .single();

    if (error) return { ok: false, mensaje: 'No se pudo enviar la nota.' };
    setNotasCoach((prev) => [data, ...prev]);

    const horario = horarios.find((h) => h.id === horarioId);
    const admins = usuarios.filter((u) => u.rol === 'head_coach');
    for (const admin of admins) {
      await crearNotificacion(
        admin.id,
        `Nota de ${usuarioActual.nombre} sobre la clase de las ${
          horario?.hora || ''
        } (${fecha}): ${nota}`
      );
    }

    return { ok: true, mensaje: 'Nota enviada al admin.' };
  }

  // --- Registro público de nuevos usuarios ---

  async function registrarUsuario(datos, password) {
    const revision = await validarCorreo(datos.correo);
    if (!revision.ok) return { ok: false, mensaje: revision.mensaje };
    datos = { ...datos, correo: revision.correo };
    const yaExiste = usuarios.some(
      (u) =>
        (u.correo || '').toLowerCase() === datos.correo.trim().toLowerCase()
    );
    if (yaExiste) {
      return { ok: false, mensaje: 'Ya existe una cuenta con ese correo.' };
    }

    const { data: authData, error: errorAuth } = await supabase.auth.signUp({
      email: datos.correo.trim(),
      password,
    });

    if (errorAuth)
      return {
        ok: false,
        mensaje: 'Error al crear la cuenta: ' + errorAuth.message,
      };

    // Alumno que ya venía de AgendaPro: su ficha ya existe con plan y pagos.
    // Si la cuenta quedó con sesión abierta, se conecta al tiro y entra directo,
    // sin pasar por la aprobación del admin.
    if (authData.session) {
      const { data: vinculada } = await supabase.rpc('vincular_mi_ficha');
      if (vinculada) {
        const yo = await cargarDatos(authData.user.id);
        if (yo && yo.estado !== 'pendiente') {
          return {
            ok: true,
            vinculado: true,
            mensaje: `¡Bienvenido/a de vuelta${
              yo.nombre ? ', ' + yo.nombre.split(' ')[0] : ''
            }! Encontramos tu ficha de CED&S con tu plan y tus pagos.`,
          };
        }
      }
    }

    // Sin .select(): con la seguridad activada, quien se registra aún no puede leer fichas.
    const fila = {
      ...datos,
      obs_salud: (datos.obs_salud || '').trim() || null,
      // RUT y nacionalidad los completa el gimnasio en la ficha (vacío = null,
      // porque el RUT no se puede repetir y dos "vacíos" chocarían).
      rut: (datos.rut || '').trim() || null,
      nacionalidad: (datos.nacionalidad || '').trim() || null,
      auth_user_id: authData.user.id,
      rol: 'usuario',
      estado: 'pendiente',
      sesiones_usadas: 0,
    };
    if (datos.origen_prueba_id)
      fila.origen_prueba_id = String(datos.origen_prueba_id);
    else delete fila.origen_prueba_id;
    let { error } = await supabase.from('usuarios').insert(fila);
    // Si alguna columna nueva aún no existe en la base, se registra igual sin ella.
    for (const col of ['obs_salud', 'origen_prueba_id']) {
      if (error && (error.message || '').includes(col) && col in fila) {
        delete fila[col];
        ({ error } = await supabase.from('usuarios').insert(fila));
      }
    }

    if (error)
      return { ok: false, mensaje: 'Error al registrar: ' + error.message };

    // Ya no se necesita aprobación: si la cuenta quedó con sesión abierta, entra directo a la app.
    if (authData.session) {
      const yo = await cargarDatos(authData.user.id);
      if (yo && yo.estado === 'activo') {
        return {
          ok: true,
          vinculado: true,
          mensaje: `¡Bienvenido/a${yo.nombre ? ', ' + yo.nombre.split(' ')[0] : ''}! Tu cuenta está lista.`,
        };
      }
    }

    await cerrarSesionLocal();
    return {
      ok: true,
      mensaje: '¡Cuenta creada! Ya puedes entrar con tu correo y contraseña.',
    };
  }

  // ---- Sesión de prueba (formulario público, sin cuenta) ----
  async function enviarSolicitudPrueba(datos) {
    const nombre = (datos.nombre || '').trim();
    const telefono = (datos.telefono || '').trim();
    if (!nombre || !telefono)
      return { ok: false, mensaje: 'Escribe tu nombre y teléfono.' };
    if (telefono.replace(/\D/g, '').length < 8)
      return { ok: false, mensaje: 'Revisa tu número de teléfono.' };
    const correo = (datos.correo || '').trim();
    if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo))
      return { ok: false, mensaje: 'Revisa tu correo (o déjalo en blanco).' };
    // Sin .select(): quien la envía no tiene cuenta y no puede leer la tabla.
    const { error } = await supabase.from('solicitudes_prueba').insert({
      nombre,
      telefono,
      correo: correo || null,
      preferencia: (datos.preferencia || '').trim() || null,
      comentario: (datos.comentario || '').trim() || null,
      ...(datos.referido_por
        ? { referido_por: String(datos.referido_por) }
        : {}),
    });
    if (error)
      return {
        ok: false,
        mensaje:
          'No se pudo enviar. Intenta de nuevo o escríbenos por WhatsApp.',
      };
    return {
      ok: true,
      mensaje:
        '¡Listo! Te contactaremos pronto para agendar tu sesión de prueba.',
    };
  }

  async function actualizarSolicitudPrueba(id, cambios) {
    const { error } = await supabase
      .from('solicitudes_prueba')
      .update(cambios)
      .eq('id', id);
    if (error)
      return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    setSolicitudesPrueba((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...cambios } : s))
    );
    return { ok: true };
  }

  async function eliminarSolicitudPrueba(id) {
    const { error } = await supabase
      .from('solicitudes_prueba')
      .delete()
      .eq('id', id);
    if (error)
      return { ok: false, mensaje: 'No se pudo eliminar: ' + error.message };
    setSolicitudesPrueba((prev) => prev.filter((s) => s.id !== id));
    return { ok: true };
  }

  // ---- "Trae a un amigo" ----
  // Cuántos amigos pidieron prueba con el link del alumno y cuántos se inscribieron.
  async function misReferidos() {
    const { data, error } = await supabase.rpc('mis_referidos');
    if (error || !data) return { solicitudes: 0, inscritos: 0 };
    return {
      solicitudes: Number(data.solicitudes) || 0,
      inscritos: Number(data.inscritos) || 0,
    };
  }

  // El admin regala sesiones a quien recomendó a un amigo que se inscribió.
  async function regalarSesionReferido(solicitud, cantidad = 1) {
    const referente = usuarios.find(
      (u) => String(u.id) === String(solicitud.referido_por)
    );
    if (!referente)
      return { ok: false, mensaje: 'No encontré al alumno que lo recomendó.' };
    // Primero se marca el regalo (solo si aún no estaba marcado), así no se regala dos veces.
    const { data: marcada, error } = await supabase
      .from('solicitudes_prueba')
      .update({ regalo_entregado: true })
      .eq('id', solicitud.id)
      .eq('regalo_entregado', false)
      .select('id');
    if (error)
      return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    setSolicitudesPrueba((prev) =>
      prev.map((s) =>
        s.id === solicitud.id ? { ...s, regalo_entregado: true } : s
      )
    );
    if (!marcada || marcada.length === 0)
      return { ok: false, mensaje: 'Ese regalo ya se había entregado.' };
    const r = await agregarSesionesExtra(referente.id, cantidad);
    if (!r.ok) {
      await supabase
        .from('solicitudes_prueba')
        .update({ regalo_entregado: false })
        .eq('id', solicitud.id);
      setSolicitudesPrueba((prev) =>
        prev.map((s) =>
          s.id === solicitud.id ? { ...s, regalo_entregado: false } : s
        )
      );
      return r;
    }
    await crearNotificacion(
      referente.id,
      `🎁 ¡Gracias por recomendarnos! ${
        solicitud.nombre
      } se inscribió y te regalamos ${cantidad} sesión${
        cantidad > 1 ? 'es' : ''
      } extra.`
    );
    return {
      ok: true,
      mensaje: `Se regaló ${cantidad} sesión a ${referente.nombre}.`,
    };
  }

  // ---- Seguimiento de alumnos en riesgo ----
  async function marcarContactadoSeguimiento(usuarioId) {
    const ahora = new Date().toISOString();
    const { error } = await supabase
      .from('usuarios')
      .update({ ultimo_contacto_seguimiento: ahora })
      .eq('id', usuarioId);
    if (error)
      return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    setUsuarios((prev) =>
      prev.map((u) =>
        u.id === usuarioId ? { ...u, ultimo_contacto_seguimiento: ahora } : u
      )
    );
    return { ok: true };
  }

  // ---- Pago en línea (Mercado Pago) ----
  // Crea el cobro y lleva al alumno a la página de pago de Mercado Pago.
  async function pagarEnLinea() {
    const { data, error } = await supabase.functions.invoke('crear-pago', {
      body: {},
    });
    if (error || !data?.ok || !data?.url) {
      let detalle = data?.error || '';
      try {
        if (!detalle && error?.context?.json)
          detalle = (await error.context.json())?.error || '';
      } catch (e) {
        // sin detalle
      }
      return {
        ok: false,
        mensaje:
          detalle ||
          'No se pudo iniciar el pago en línea. Intenta más tarde o paga en el gimnasio.',
      };
    }
    window.location.href = data.url;
    return { ok: true };
  }

  // ---- Seguimiento personal (plan y mediciones; los anota coach o admin) ----
  async function guardarPlanSeguimiento(usuarioId, datos) {
    const num = (v) =>
      v === '' || v === null || v === undefined
        ? null
        : Number(String(v).replace(',', '.'));
    const fila = {
      usuario_id: String(usuarioId),
      objetivo: datos.objetivo || 'bajar_peso',
      objetivo_detalle: (datos.objetivo_detalle || '').trim() || null,
      fecha_inicio: datos.fecha_inicio,
      semanas: Math.max(1, Math.min(104, parseInt(datos.semanas, 10) || 12)),
      sesiones_semana: Math.max(
        1,
        Math.min(14, parseInt(datos.sesiones_semana, 10) || 3)
      ),
      estatura_cm: num(datos.estatura_cm),
      peso_meta: num(datos.peso_meta),
      grasa_meta: num(datos.grasa_meta),
      actualizado_por: usuarioActual?.nombre || null,
      actualizado_en: new Date().toISOString(),
    };
    if (!fila.fecha_inicio)
      return { ok: false, mensaje: 'Indica la fecha de inicio.' };
    const { data, error } = await supabase
      .from('planes_seguimiento')
      .upsert(fila, { onConflict: 'usuario_id' })
      .select()
      .single();
    if (error)
      return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    setPlanesSeguimiento((prev) => [
      data,
      ...prev.filter((p) => String(p.usuario_id) !== String(usuarioId)),
    ]);
    return { ok: true, mensaje: 'Plan de seguimiento guardado.' };
  }

  // ---- Rutina: registro de días hechos ----
  // Se guarda qué semana y día de la rutina hizo, y se vincula con la clase
  // que tenía reservada ese día (la más cercana a la hora en que lo marcó).
  function claseDeHoyPara(usuarioId) {
    const hoy = hoyLocalISO();
    const ahora = new Date();
    const minutosAhora = ahora.getHours() * 60 + ahora.getMinutes();
    const candidatas = reservas
      .filter(
        (r) =>
          String(r.usuario_id) === String(usuarioId) &&
          r.fecha === hoy &&
          r.estado !== 'cancelada' &&
          r.asistio !== false
      )
      .map((r) => {
        const h = horarios.find((x) => x.id === r.horario_id);
        const [hh, mm] = String(h?.hora || '00:00')
          .split(':')
          .map(Number);
        return {
          reserva: r,
          horario: h,
          distancia: Math.abs(hh * 60 + mm - minutosAhora),
        };
      })
      .sort((a, b) => a.distancia - b.distancia);
    return candidatas[0] || null;
  }

  async function marcarDiaRutina({
    rutinaId,
    semanaId,
    diaId,
    semanaNumero,
    diaNombre,
  }) {
    if (!usuarioActual) return { ok: false };
    const clase = claseDeHoyPara(usuarioActual.id);
    const fila = {
      usuario_id: String(usuarioActual.id),
      rutina_id: String(rutinaId),
      semana_id: String(semanaId),
      dia_id: String(diaId),
      semana_numero: semanaNumero ?? null,
      dia_nombre: diaNombre || null,
      fecha: hoyLocalISO(),
      reserva_id: clase ? String(clase.reserva.id) : null,
    };
    const { data, error } = await supabase
      .from('rutina_dias_hechos')
      .upsert(fila, { onConflict: 'usuario_id,dia_id,fecha' })
      .select()
      .single();
    if (error)
      return {
        ok: false,
        mensaje: 'No se pudo guardar el registro: ' + error.message,
      };
    setDiasRutinaHechos((prev) => [
      data,
      ...prev.filter((d) => d.id !== data.id),
    ]);
    return {
      ok: true,
      registro: data,
      hora: clase?.horario?.hora?.slice(0, 5) || null,
    };
  }

  async function desmarcarDiaRutina(diaId) {
    if (!usuarioActual) return { ok: false };
    const hoy = hoyLocalISO();
    const { error } = await supabase
      .from('rutina_dias_hechos')
      .delete()
      .eq('usuario_id', String(usuarioActual.id))
      .eq('dia_id', String(diaId))
      .eq('fecha', hoy);
    if (error) return { ok: false };
    setDiasRutinaHechos((prev) =>
      prev.filter(
        (d) =>
          !(
            String(d.usuario_id) === String(usuarioActual.id) &&
            String(d.dia_id) === String(diaId) &&
            d.fecha === hoy
          )
      )
    );
    return { ok: true };
  }

  // Borra solo el plan (objetivo, semanas, metas). Las mediciones se conservan.
  async function eliminarPlanSeguimiento(usuarioId) {
    const { error } = await supabase
      .from('planes_seguimiento')
      .delete()
      .eq('usuario_id', String(usuarioId));
    if (error)
      return { ok: false, mensaje: 'No se pudo eliminar: ' + error.message };
    setPlanesSeguimiento((prev) =>
      prev.filter((p) => String(p.usuario_id) !== String(usuarioId))
    );
    return {
      ok: true,
      mensaje: 'Plan eliminado. Las mediciones se conservan.',
    };
  }

  async function guardarMedicion(usuarioId, datos, medicionId = null) {
    const num = (v) =>
      v === '' || v === null || v === undefined
        ? null
        : Number(String(v).replace(',', '.'));
    const campos = [
      'peso',
      'grasa',
      'musculo',
      'cintura',
      'cadera',
      'pecho',
      'brazo',
      'muslo',
    ];
    const fila = {
      usuario_id: String(usuarioId),
      fecha: datos.fecha,
      comentario: (datos.comentario || '').trim() || null,
    };
    for (const c of campos) {
      const v = num(datos[c]);
      if (v !== null && (!Number.isFinite(v) || v < 0 || v > 500))
        return { ok: false, mensaje: 'Revisa los números ingresados.' };
      fila[c] = v;
    }
    if (!fila.fecha) return { ok: false, mensaje: 'Indica la fecha.' };
    if (campos.every((c) => fila[c] === null))
      return { ok: false, mensaje: 'Anota al menos una medida.' };
    let resp;
    if (medicionId) {
      resp = await supabase
        .from('mediciones')
        .update(fila)
        .eq('id', medicionId)
        .select()
        .single();
    } else {
      fila.registrado_por = usuarioActual?.nombre || null;
      resp = await supabase.from('mediciones').insert(fila).select().single();
    }
    if (resp.error)
      return {
        ok: false,
        mensaje: 'No se pudo guardar: ' + resp.error.message,
      };
    setMediciones((prev) => [
      resp.data,
      ...prev.filter((m) => m.id !== resp.data.id),
    ]);
    if (!medicionId && String(usuarioId) !== String(usuarioActual?.id)) {
      crearNotificacion(
        usuarioId,
        '📏 Tu coach registró una nueva medición. Revisa tu avance en Progreso.'
      );
    }
    return {
      ok: true,
      mensaje: medicionId ? 'Medición actualizada.' : 'Medición guardada.',
    };
  }

  async function eliminarMedicion(medicionId) {
    const { error } = await supabase
      .from('mediciones')
      .delete()
      .eq('id', medicionId);
    if (error)
      return { ok: false, mensaje: 'No se pudo eliminar: ' + error.message };
    setMediciones((prev) => prev.filter((m) => m.id !== medicionId));
    return { ok: true };
  }

  // ---- Evaluación de clases por el alumno ----
  function evaluacionDe(reservaId) {
    return (
      evaluaciones.find((e) => String(e.reserva_id) === String(reservaId)) ||
      null
    );
  }

  function evaluacionesDeClase(horarioId, fecha) {
    return evaluaciones.filter(
      (e) => e.horario_id === horarioId && e.fecha === fecha
    );
  }

  async function evaluarClase(reserva, puntaje, comentario) {
    if (!puntaje || puntaje < 1 || puntaje > 5)
      return { ok: false, mensaje: 'Elige de 1 a 5 estrellas.' };
    const horario = horarios.find((h) => h.id === reserva.horario_id);
    const coach = horario ? coachDeClase(horario, reserva.fecha) : null;
    const fila = {
      reserva_id: String(reserva.id),
      usuario_id: usuarioActual.id,
      horario_id: reserva.horario_id,
      fecha: reserva.fecha,
      coach_id: coach?.id || horario?.coach_id || null,
      puntaje,
      comentario: (comentario || '').trim() || null,
    };
    const { data, error } = await supabase
      .from('evaluaciones_clase')
      .upsert(fila, { onConflict: 'reserva_id' })
      .select()
      .single();
    if (error)
      return {
        ok: false,
        mensaje: 'No se pudo guardar tu evaluación: ' + error.message,
      };
    setEvaluaciones((prev) => [
      data,
      ...prev.filter((e) => String(e.reserva_id) !== fila.reserva_id),
    ]);
    return { ok: true, mensaje: '¡Gracias por evaluar la clase!' };
  }

  // La comercial deja registro de que contactó o se hizo cargo de una persona.
  // Si esa persona paga en los próximos 30 días, la venta queda a su nombre.
  async function registrarGestion({ usuarioId = null, solicitudId = null, tipo = 'whatsapp', nota = null }) {
    if (!usuarioActual) return { ok: false };
    const { data, error } = await supabase
      .from('gestiones_comerciales')
      .insert({
        vendedor_id: usuarioActual.id,
        usuario_id: usuarioId,
        solicitud_id: solicitudId,
        tipo,
        nota,
      })
      .select()
      .single();
    if (error) return { ok: false, mensaje: error.message };
    return { ok: true, gestion: data };
  }

  async function cambiarRol(usuarioId, nuevoRol) {
    const { error } = await supabase
      .from('usuarios')
      .update({ rol: nuevoRol })
      .eq('id', usuarioId);
    if (error)
      return {
        ok: false,
        mensaje: 'No se pudo cambiar el rol: ' + error.message,
      };
    const nombres = { usuario: 'Alumno', coach: 'Coach', head_coach: 'Admin', comercial: 'Comercial' };
    registrarActividad(
      'Rol cambiado',
      `${usuarios.find((u) => u.id === usuarioId)?.nombre || ''} → ${
        nombres[nuevoRol] || nuevoRol
      }`
    );
    setUsuarios((prev) =>
      prev.map((u) => (u.id === usuarioId ? { ...u, rol: nuevoRol } : u))
    );
    return { ok: true, mensaje: `Ahora es ${nombres[nuevoRol] || nuevoRol}.` };
  }

  async function aprobarUsuario(usuarioId) {
    registrarActividad(
      'Registro aprobado',
      usuarios.find((u) => u.id === usuarioId)?.nombre || ''
    );
    await supabase
      .from('usuarios')
      .update({ estado: 'activo' })
      .eq('id', usuarioId);
    setUsuarios((prev) =>
      prev.map((u) => (u.id === usuarioId ? { ...u, estado: 'activo' } : u))
    );
    await crearNotificacion(
      usuarioId,
      'Tu cuenta fue aprobada. ¡Bienvenido a CED&S!'
    );
  }

  async function desactivarUsuario(usuarioId) {
    registrarActividad(
      'Alumno desactivado',
      usuarios.find((u) => u.id === usuarioId)?.nombre || ''
    );
    await supabase
      .from('usuarios')
      .update({ estado: 'inactivo' })
      .eq('id', usuarioId);
    setUsuarios((prev) =>
      prev.map((u) => (u.id === usuarioId ? { ...u, estado: 'inactivo' } : u))
    );
  }

  async function reactivarUsuario(usuarioId) {
    registrarActividad(
      'Alumno reactivado',
      usuarios.find((u) => u.id === usuarioId)?.nombre || ''
    );
    await supabase
      .from('usuarios')
      .update({ estado: 'activo' })
      .eq('id', usuarioId);
    setUsuarios((prev) =>
      prev.map((u) => (u.id === usuarioId ? { ...u, estado: 'activo' } : u))
    );
  }

  // --- Notificaciones ---

  // --- Historial de cambios (quién hizo qué) ---
  function registrarActividad(accion, detalle) {
    if (!usuarioActual || usuarioActual.rol === 'usuario') return;
    supabase
      .from('actividad')
      .insert({
        actor_id: usuarioActual.id,
        actor_nombre: usuarioActual.nombre,
        accion,
        detalle: detalle || null,
      })
      .then(() => {});
  }

  async function obtenerActividad(limite = 300) {
    const { data } = await supabase
      .from('actividad')
      .select('*')
      .order('creado_en', { ascending: false })
      .limit(limite);
    return data || [];
  }

  // --- Gastos del gimnasio ---
  async function guardarGasto(gasto) {
    const fila = {
      fecha: gasto.fecha,
      monto: Number(gasto.monto) || 0,
      categoria: gasto.categoria || 'otro',
      descripcion: (gasto.descripcion || '').trim() || null,
    };
    if (gasto.id) {
      const { error } = await supabase
        .from('gastos')
        .update(fila)
        .eq('id', gasto.id);
      if (error)
        return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
      setGastos((prev) =>
        prev.map((g) => (g.id === gasto.id ? { ...g, ...fila } : g))
      );
      registrarActividad(
        'Gasto editado',
        `${fila.categoria} · $${fila.monto.toLocaleString('es-CL')}`
      );
      return { ok: true };
    }
    const { data, error } = await supabase
      .from('gastos')
      .insert(fila)
      .select()
      .single();
    if (error)
      return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    setGastos((prev) => [data, ...prev]);
    registrarActividad(
      'Gasto registrado',
      `${fila.categoria} · $${fila.monto.toLocaleString('es-CL')}`
    );
    return { ok: true };
  }

  async function eliminarGasto(gastoId) {
    const g = gastos.find((x) => x.id === gastoId);
    const { error } = await supabase.from('gastos').delete().eq('id', gastoId);
    if (error)
      return { ok: false, mensaje: 'No se pudo borrar: ' + error.message };
    setGastos((prev) => prev.filter((x) => x.id !== gastoId));
    if (g)
      registrarActividad(
        'Gasto eliminado',
        `${g.categoria} · $${Number(g.monto).toLocaleString('es-CL')}`
      );
    return { ok: true };
  }

  async function guardarTarifaCoach(coachId, valor) {
    const valorClase = Number(valor) || 0;
    const { error } = await supabase.from('tarifas_coach').upsert(
      {
        coach_id: coachId,
        valor_clase: valorClase,
        actualizado_en: new Date().toISOString(),
      },
      { onConflict: 'coach_id' }
    );
    if (error)
      return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    setTarifasCoach((prev) => ({ ...prev, [coachId]: valorClase }));
    registrarActividad(
      'Valor por clase',
      `${
        usuarios.find((u) => u.id === coachId)?.nombre || ''
      } · $${valorClase.toLocaleString('es-CL')}`
    );
    return { ok: true };
  }

  // --- Aviso masivo: notificación en la app + al celular a varias personas ---
  async function enviarAvisoMasivo(usuarioIds, mensaje, titulo) {
    const ids = [...new Set(usuarioIds)].filter(Boolean);
    const texto = (mensaje || '').trim();
    if (!texto) return { ok: false, mensaje: 'Escribe el mensaje.' };
    if (ids.length === 0)
      return { ok: false, mensaje: 'No hay personas en ese grupo.' };
    const { error } = await supabase
      .from('notificaciones')
      .insert(ids.map((id) => ({ usuario_id: id, mensaje: texto })));
    if (error)
      return { ok: false, mensaje: 'No se pudo enviar: ' + error.message };
    // Si yo estoy en la lista, se ve al tiro en mi campana
    if (ids.includes(usuarioActual?.id)) {
      setNotificaciones((prev) => [
        {
          id: 'local-' + Date.now(),
          usuario_id: usuarioActual.id,
          mensaje: texto,
          leida: false,
          creado_en: new Date().toISOString(),
        },
        ...prev,
      ]);
    }
    const { data } = await supabase.functions
      .invoke('enviar-push', {
        body: { usuario_ids: ids, mensaje: texto, titulo },
      })
      .catch(() => ({ data: null }));
    registrarActividad(
      'Aviso masivo',
      `${ids.length} personas · ${texto.slice(0, 80)}`
    );
    return {
      ok: true,
      mensaje: `Aviso enviado a ${ids.length} persona${
        ids.length !== 1 ? 's' : ''
      }${data?.enviadas !== undefined ? ` (${data.enviadas} celulares)` : ''}.`,
    };
  }

  async function crearNotificacion(usuarioId, mensaje) {
    if (usuarioId === usuarioActual?.id) {
      const { data, error } = await supabase
        .from('notificaciones')
        .insert({ usuario_id: usuarioId, mensaje })
        .select()
        .single();
      if (!error) setNotificaciones((prev) => [data, ...prev]);
    } else {
      // Aviso para otra persona: no se pide la fila de vuelta (no siempre se puede leer).
      await supabase
        .from('notificaciones')
        .insert({ usuario_id: usuarioId, mensaje });
    }

    // Además del aviso dentro de la app, intenta mandar la notificación push real
    supabase.functions
      .invoke('enviar-push', { body: { usuario_id: usuarioId, mensaje } })
      .catch(() => {});
  }

  async function marcarNotificacionLeida(notificacionId) {
    await supabase
      .from('notificaciones')
      .update({ leida: true })
      .eq('id', notificacionId);
    setNotificaciones((prev) =>
      prev.map((n) => (n.id === notificacionId ? { ...n, leida: true } : n))
    );
  }

  // --- Congelación de membresía ---

  async function solicitarCongelacion(motivo) {
    const plan = usuarioActual.plan_id ? planes[usuarioActual.plan_id] : null;
    const duracionDias =
      usuarioActual.plan_dias_personalizado || plan?.duracion_dias || 30;
    if (duracionDias < 90) {
      return {
        ok: false,
        mensaje:
          'El congelamiento de membresía solo está disponible para planes de 3 meses (90 días) o más.',
      };
    }

    const yaTienePendiente = congelaciones.some(
      (c) => c.usuario_id === usuarioActual.id && c.estado === 'pendiente'
    );
    if (yaTienePendiente) {
      return {
        ok: false,
        mensaje: 'Ya tienes una solicitud de congelamiento pendiente.',
      };
    }
    const { data, error } = await supabase
      .from('congelaciones')
      .insert({
        usuario_id: usuarioActual.id,
        motivo: motivo || null,
        estado: 'pendiente',
      })
      .select()
      .single();
    if (error)
      return {
        ok: false,
        mensaje: 'Error al enviar la solicitud: ' + error.message,
      };
    setCongelaciones((prev) => [data, ...prev]);
    const admins = usuarios.filter(
      (u) => u.rol === 'head_coach' && u.id !== usuarioActual.id
    );
    for (const a of admins) {
      await crearNotificacion(
        a.id,
        `${usuarioActual.nombre} pidió congelar su membresía${
          motivo ? `: ${motivo}` : '.'
        } Revísalo en Usuarios.`
      );
    }
    return {
      ok: true,
      mensaje: 'Solicitud enviada. Espera la aprobación del administrador.',
    };
  }

  // Al aprobar un congelamiento, el vencimiento del plan se corre los mismos días,
  // para que el alumno no pierda los días congelados.
  async function aprobarCongelacion(congelacionId, dias) {
    const congelacion = congelaciones.find((c) => c.id === congelacionId);
    if (!congelacion) return;
    const nDias = Number(dias) || 0;

    const fechaInicio = hoyLocalISO();
    const fin = new Date(fechaInicio + 'T12:00:00');
    fin.setDate(fin.getDate() + nDias);
    const fechaFinISO = isoLocal(fin);

    await supabase
      .from('congelaciones')
      .update({
        estado: 'aprobada',
        dias: nDias,
        fecha_inicio: fechaInicio,
        fecha_fin: fechaFinISO,
      })
      .eq('id', congelacionId);

    setCongelaciones((prev) =>
      prev.map((c) =>
        c.id === congelacionId
          ? {
              ...c,
              estado: 'aprobada',
              dias: nDias,
              fecha_inicio: fechaInicio,
              fecha_fin: fechaFinISO,
            }
          : c
      )
    );

    // Correr el vencimiento del plan
    const alumno = usuarios.find((u) => u.id === congelacion.usuario_id);
    let mensajeVence = '';
    if (alumno) {
      const venceActual = fechaVenceDe(alumno, planes, diasRenovacion);
      if (venceActual) {
        const nuevo = new Date(venceActual + 'T12:00:00');
        nuevo.setDate(nuevo.getDate() + nDias);
        const nuevoISO = isoLocal(nuevo);
        const { error } = await supabase
          .from('usuarios')
          .update({ fecha_vencimiento: nuevoISO })
          .eq('id', alumno.id);
        if (!error) {
          syncUsuario({ ...alumno, fecha_vencimiento: nuevoISO });
          mensajeVence = ` Tu plan ahora vence el ${fechaLarga(nuevoISO)}.`;
        }
      }
    }

    await crearNotificacion(
      congelacion.usuario_id,
      `Tu membresía fue congelada hasta el ${fechaLarga(
        fechaFinISO
      )}.${mensajeVence}`
    );
    registrarActividad(
      'Congelamiento aprobado',
      `${alumno?.nombre || ''} · ${nDias} días`
    );
  }

  async function rechazarCongelacion(congelacionId) {
    registrarActividad('Congelamiento rechazado', '');
    const congelacion = congelaciones.find((c) => c.id === congelacionId);
    if (!congelacion) return;

    await supabase
      .from('congelaciones')
      .update({ estado: 'rechazada' })
      .eq('id', congelacionId);
    setCongelaciones((prev) =>
      prev.map((c) =>
        c.id === congelacionId ? { ...c, estado: 'rechazada' } : c
      )
    );

    await crearNotificacion(
      congelacion.usuario_id,
      'Tu solicitud de congelamiento fue rechazada.'
    );
  }

  function congelacionActivaDe(usuarioId) {
    const hoy = hoyLocalISO();
    return (
      congelaciones.find(
        (c) =>
          c.usuario_id === usuarioId &&
          c.estado === 'aprobada' &&
          c.fecha_fin >= hoy
      ) || null
    );
  }

  // Elimina la cuenta por completo (ficha, reservas, notificaciones, etc. y su acceso).
  async function rechazarUsuario(usuarioId) {
    const nombre = usuarios.find((u) => u.id === usuarioId)?.nombre || '';
    let { error } = await supabase.rpc('eliminar_usuario_completo', {
      p_usuario_id: String(usuarioId),
    });
    // Si la función aún no está creada en Supabase, se intenta el borrado simple
    if (
      error &&
      (error.code === 'PGRST202' ||
        error.code === '42883' ||
        /function/i.test(error.message || ''))
    ) {
      const r = await supabase
        .from('usuarios')
        .delete()
        .eq('id', usuarioId)
        .select('id');
      error =
        r.error ||
        (r.data && r.data.length === 0
          ? { message: 'La base no permitió borrarlo.' }
          : null);
    }
    if (error) {
      const texto = error.message || '';
      return {
        ok: false,
        mensaje: texto.includes('No se puede eliminar')
          ? texto
          : 'No se pudo eliminar: ' +
            texto +
            ' (revisa que hayas ejecutado el archivo 16_eliminar_alumno.sql en Supabase).',
      };
    }
    registrarActividad('Cuenta eliminada o rechazada', nombre);
    setUsuarios((prev) => prev.filter((u) => u.id !== usuarioId));
    setReservas((prev) => prev.filter((r) => r.usuario_id !== usuarioId));
    return { ok: true, mensaje: 'Cuenta eliminada.' };
  }

  // --- Acciones de administrador ---

  async function marcarAsistencia(reservaId, asistio) {
    await supabase.from('reservas').update({ asistio }).eq('id', reservaId);
    setReservas((prev) =>
      prev.map((r) => (r.id === reservaId ? { ...r, asistio } : r))
    );
  }

  // Marca la misma asistencia a varias reservas de una vez ("Marcar todos presentes")
  async function marcarAsistenciaVarias(reservaIds, asistio) {
    if (!reservaIds.length) return;
    await supabase.from('reservas').update({ asistio }).in('id', reservaIds);
    setReservas((prev) =>
      prev.map((r) => (reservaIds.includes(r.id) ? { ...r, asistio } : r))
    );
  }

  // --- Coaches: quién hace cada clase, reemplazos, ausencias y observaciones ---

  // Coach que hace la clase ese día (el reemplazo, si hay uno; si no, el del horario)
  function coachDeClase(horario, fecha) {
    if (!horario) return { id: null, nombre: '' };
    const r = reemplazos.find(
      (x) => String(x.horario_id) === String(horario.id) && x.fecha === fecha
    );
    if (r)
      return {
        id: r.coach_id,
        nombre: r.coach_nombre || '',
        esReemplazo: true,
      };
    return {
      id: horario.coach_id,
      nombre: horario.coach_nombre || '',
      esReemplazo: false,
    };
  }

  function reemplazoDe(horarioId, fecha) {
    return (
      reemplazos.find(
        (x) => String(x.horario_id) === String(horarioId) && x.fecha === fecha
      ) || null
    );
  }

  // El admin elige quién reemplaza al coach en un día puntual (coachId null = quitar reemplazo)
  async function asignarReemplazo(horarioId, fecha, coachId) {
    registrarActividad(
      'Reemplazo de coach',
      `${fecha} → ${
        coachId
          ? usuarios.find((u) => u.id === coachId)?.nombre || ''
          : 'sin reemplazo'
      }`
    );
    const horario = horarios.find((h) => h.id === horarioId);
    const actual = reemplazoDe(horarioId, fecha);
    if (!coachId) {
      if (actual) {
        await supabase.from('reemplazos_clase').delete().eq('id', actual.id);
        setReemplazos((prev) => prev.filter((r) => r.id !== actual.id));
      }
      return { ok: true };
    }
    const coach = usuarios.find((u) => u.id === coachId);
    const { data, error } = await supabase
      .from('reemplazos_clase')
      .upsert(
        {
          horario_id: String(horarioId),
          fecha,
          coach_id: coachId,
          coach_nombre: coach?.nombre || '',
        },
        { onConflict: 'horario_id,fecha' }
      )
      .select()
      .single();
    if (error)
      return {
        ok: false,
        mensaje: 'No se pudo guardar el reemplazo: ' + error.message,
      };
    setReemplazos((prev) => [data, ...prev.filter((r) => r.id !== data.id)]);
    // Avisos: al coach que reemplaza y al coach titular
    if (coachId !== usuarioActual?.id) {
      await crearNotificacion(
        coachId,
        `Te asignaron la clase de las ${horario?.hora || ''} del ${fechaLarga(
          fecha
        )} (reemplazo).`
      );
    }
    if (
      horario?.coach_id &&
      horario.coach_id !== coachId &&
      horario.coach_id !== usuarioActual?.id
    ) {
      await crearNotificacion(
        horario.coach_id,
        `Tu clase de las ${horario.hora} del ${fechaLarga(fecha)} la hará ${
          coach?.nombre || 'otro coach'
        }.`
      );
    }
    // Si había un aviso de ausencia para esa clase, queda resuelto
    const pendientes = ausenciasCoach.filter(
      (a) =>
        String(a.horario_id) === String(horarioId) &&
        a.fecha === fecha &&
        a.estado === 'pendiente'
    );
    for (const a of pendientes) await resolverAusencia(a.id);
    return { ok: true };
  }

  async function avisarAusencia(horarioId, fecha, motivo) {
    const horario = horarios.find((h) => h.id === horarioId);
    const { data, error } = await supabase
      .from('ausencias_coach')
      .insert({
        horario_id: String(horarioId),
        fecha,
        coach_id: usuarioActual.id,
        coach_nombre: usuarioActual.nombre,
        motivo: (motivo || '').trim() || null,
      })
      .select()
      .single();
    if (error)
      return {
        ok: false,
        mensaje: 'No se pudo enviar el aviso: ' + error.message,
      };
    setAusenciasCoach((prev) => [data, ...prev]);
    const admins = usuarios.filter(
      (u) => u.rol === 'head_coach' && u.id !== usuarioActual.id
    );
    for (const a of admins) {
      await crearNotificacion(
        a.id,
        `${usuarioActual.nombre} no puede hacer la clase de las ${
          horario?.hora || ''
        } del ${fechaLarga(fecha)}${
          motivo ? `: ${motivo}` : ''
        }. Asigna un reemplazo o cancela la clase en Clases.`
      );
    }
    return { ok: true, mensaje: 'Aviso enviado al admin.' };
  }

  function ausenciaDe(horarioId, fecha) {
    return (
      ausenciasCoach.find(
        (a) =>
          String(a.horario_id) === String(horarioId) &&
          a.fecha === fecha &&
          a.estado === 'pendiente'
      ) || null
    );
  }

  async function resolverAusencia(ausenciaId) {
    await supabase
      .from('ausencias_coach')
      .update({ estado: 'resuelta' })
      .eq('id', ausenciaId);
    setAusenciasCoach((prev) =>
      prev.map((a) => (a.id === ausenciaId ? { ...a, estado: 'resuelta' } : a))
    );
  }

  function observacionDe(usuarioId) {
    return observaciones.find((o) => o.usuario_id === usuarioId)?.texto || '';
  }

  async function guardarObservacion(usuarioId, texto) {
    const fila = {
      usuario_id: usuarioId,
      texto: (texto || '').trim(),
      actualizado_por: usuarioActual.nombre,
      actualizado_en: new Date().toISOString(),
    };
    const { error } = await supabase
      .from('observaciones_alumno')
      .upsert(fila, { onConflict: 'usuario_id' });
    if (error)
      return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    setObservaciones((prev) => [
      fila,
      ...prev.filter((o) => o.usuario_id !== usuarioId),
    ]);
    return { ok: true, mensaje: 'Observación guardada.' };
  }

  // El coach agrega a un alumno que llegó sin reservar: queda presente y se le descuenta la sesión.
  async function agregarAlumnoAClase(horarioId, fecha, usuarioId) {
    const ya = reservas.find(
      (r) =>
        r.horario_id === horarioId &&
        r.fecha === fecha &&
        r.usuario_id === usuarioId &&
        r.estado === 'confirmada'
    );
    if (ya) return { ok: false, mensaje: 'Ese alumno ya está en la clase.' };
    const alumno = usuarios.find((u) => u.id === usuarioId);
    if (!alumno) return { ok: false, mensaje: 'Alumno no encontrado.' };
    const { data, error } = await supabase
      .from('reservas')
      .insert({
        horario_id: horarioId,
        usuario_id: usuarioId,
        fecha,
        estado: 'confirmada',
        asistio: true,
      })
      .select()
      .single();
    if (error)
      return { ok: false, mensaje: 'No se pudo agregar: ' + error.message };
    setReservas((prev) => [...prev, data]);
    const { nuevo: nuevas } = await moverSesiones(
      usuarioId,
      1,
      (alumno.sesiones_usadas || 0) + 1
    );
    setUsuarios((prev) =>
      prev.map((u) =>
        u.id === usuarioId ? { ...u, sesiones_usadas: nuevas } : u
      )
    );
    return { ok: true, mensaje: `${alumno.nombre} agregado a la clase.` };
  }

  // Aviso al coach cuando alguien reserva o cancela en su clase (si lo activó en su perfil)
  async function avisarCoachReserva(horario, fecha, texto) {
    const { id } = coachDeClase(horario, fecha);
    if (!id || id === usuarioActual?.id) return;
    const coach = usuarios.find((u) => u.id === id);
    if (!coach?.avisos_reservas) return;
    await crearNotificacion(id, texto);
  }

  async function crearRutina(nombre, linkGooglesheet) {
    const { data, error } = await supabase
      .from('rutinas')
      .insert({ nombre, link_googlesheet: linkGooglesheet || null })
      .select()
      .single();
    if (!error) setRutinas((prev) => [...prev, data]);
    return data;
  }

  // Vuelve a leer la lista de rutinas y asignaciones (lo usa el planificador)
  async function recargarRutinas() {
    const [r, ur] = await Promise.all([
      supabase.from('rutinas').select('*'),
      supabase
        .from('usuario_rutina')
        .select('*')
        .order('fecha_asignacion', { ascending: false }),
    ]);
    if (r.data) setRutinas(r.data);
    if (ur.data) setUsuarioRutinas(ur.data);
  }

  async function importarContenidoRutina(rutinaId, datosSemanas) {
    for (const numero of Object.keys(datosSemanas)) {
      const dias = datosSemanas[numero];
      const { data: semana } = await supabase
        .from('rutina_semanas')
        .insert({ rutina_id: rutinaId, numero: Number(numero) })
        .select()
        .single();

      for (let ordenDia = 0; ordenDia < dias.length; ordenDia++) {
        const dia = dias[ordenDia];
        const { data: diaRow } = await supabase
          .from('rutina_dias')
          .insert({ semana_id: semana.id, nombre: dia.nombre, orden: ordenDia })
          .select()
          .single();

        const filas = [];
        ['calentamiento', 'trabajo', 'cierre'].forEach((seccion) => {
          dia.secciones[seccion].forEach((ej, orden) => {
            filas.push({ dia_id: diaRow.id, seccion, orden, ...ej });
          });
        });
        if (filas.length > 0) {
          await supabase.from('rutina_ejercicios').insert(filas);
        }
      }
    }
  }

  async function asignarRutina(usuarioId, rutinaId) {
    const activaAnterior = usuarioRutinas.find(
      (ur) => ur.usuario_id === usuarioId && ur.activa
    );
    const hoy = hoyLocalISO();

    if (activaAnterior) {
      await supabase
        .from('usuario_rutina')
        .update({ activa: false, fecha_fin: hoy })
        .eq('id', activaAnterior.id);
    }

    const { data: nueva, error } = await supabase
      .from('usuario_rutina')
      .insert({
        usuario_id: usuarioId,
        rutina_id: rutinaId,
        activa: true,
        fecha_asignacion: hoy,
      })
      .select()
      .single();

    if (!error) {
      setUsuarioRutinas((prev) => [
        nueva,
        ...prev.map((ur) =>
          ur.id === activaAnterior?.id
            ? { ...ur, activa: false, fecha_fin: hoy }
            : ur
        ),
      ]);
    }
  }

  function rutinaActivaDe(usuarioId) {
    const asignacion = usuarioRutinas.find(
      (ur) => ur.usuario_id === usuarioId && ur.activa
    );
    if (!asignacion) return null;
    const rutina = rutinas.find((r) => r.id === asignacion.rutina_id);
    return rutina
      ? { ...rutina, fecha_asignacion: asignacion.fecha_asignacion }
      : null;
  }

  function historialRutinasDe(usuarioId) {
    return usuarioRutinas
      .filter((ur) => ur.usuario_id === usuarioId)
      .map((ur) => ({
        ...ur,
        rutina: rutinas.find((r) => r.id === ur.rutina_id),
      }))
      .filter((ur) => ur.rutina)
      .sort((a, b) => b.fecha_asignacion.localeCompare(a.fecha_asignacion));
  }

  async function obtenerProgreso(usuarioId) {
    const { data } = await supabase
      .from('progreso')
      .select('*')
      .eq('usuario_id', usuarioId)
      .order('fecha', { ascending: false });
    return data || [];
  }

  async function agregarProgreso(datos) {
    const { data, error } = await supabase
      .from('progreso')
      .insert({ usuario_id: usuarioActual.id, ...datos })
      .select()
      .single();
    if (error)
      return { ok: false, mensaje: 'Error al guardar: ' + error.message };
    return { ok: true, data };
  }

  async function eliminarProgreso(id) {
    await supabase.from('progreso').delete().eq('id', id);
  }

  // Igual que agregarProgreso, pero para que un admin/coach cargue el peso de OTRO usuario
  // (agregarProgreso siempre usa usuarioActual.id, que no sirve aquí).
  async function agregarProgresoAdmin(usuarioId, datos) {
    const { data, error } = await supabase
      .from('progreso')
      .insert({ usuario_id: usuarioId, ...datos })
      .select()
      .single();
    if (error)
      return { ok: false, mensaje: 'Error al guardar: ' + error.message };
    return { ok: true, data };
  }

  async function obtenerSemanas(rutinaId) {
    const { data } = await supabase
      .from('rutina_semanas')
      .select('*')
      .eq('rutina_id', rutinaId)
      .order('numero');
    return data || [];
  }

  async function obtenerDias(semanaId) {
    const { data } = await supabase
      .from('rutina_dias')
      .select('*')
      .eq('semana_id', semanaId)
      .order('orden');
    return data || [];
  }

  async function obtenerEjercicios(diaId) {
    const { data } = await supabase
      .from('rutina_ejercicios')
      .select('*')
      .eq('dia_id', diaId)
      .order('orden');
    return data || [];
  }

  // Cambia el peso de un ejercicio de la rutina y deja registro del cambio
  // (peso anterior → nuevo), para el mensaje de progreso y los reportes.
  // Semana (número), día (nombre) y orden del día de un ejercicio de la rutina
  async function semanaYDiaDe(ejercicioId) {
    try {
      const { data: ej } = await supabase
        .from('rutina_ejercicios')
        .select('dia_id')
        .eq('id', ejercicioId)
        .single();
      if (!ej) return null;
      const { data: dia } = await supabase
        .from('rutina_dias')
        .select('nombre, orden, semana_id')
        .eq('id', ej.dia_id)
        .single();
      if (!dia) return null;
      const { data: sem } = await supabase
        .from('rutina_semanas')
        .select('numero')
        .eq('id', dia.semana_id)
        .single();
      return {
        semana: sem?.numero ?? null,
        dia: dia.nombre || null,
        dia_orden: dia.orden ?? null,
      };
    } catch {
      return null;
    }
  }

  async function registrarPeso({
    ejercicioId,
    rutinaId,
    ejercicio,
    peso,
    pesoAnterior,
    nota,
  }) {
    const valor = Number(String(peso).replace(',', '.'));
    if (!Number.isFinite(valor) || valor < 0) {
      return { ok: false, mensaje: 'Ingresa un peso válido.' };
    }

    // 1) Actualiza el peso en la rutina
    const pesoTexto = String(valor).replace('.', ',');
    if (ejercicioId) {
      const { data: filasRutina, error: errorRutina } = await supabase
        .from('rutina_ejercicios')
        .update({ peso_referencia: pesoTexto })
        .eq('id', ejercicioId)
        .select('id');
      if (errorRutina)
        return {
          ok: false,
          mensaje: 'No se pudo cambiar el peso: ' + errorRutina.message,
        };
      if (!filasRutina || filasRutina.length === 0) {
        // Supabase no dejó modificar la rutina (permisos). El historial igual guarda el peso nuevo,
        // y la app muestra siempre el último peso registrado.
        console.warn(
          'No se pudo actualizar rutina_ejercicios (revisar permisos en Supabase).'
        );
      }
    }

    // 2) Registro del cambio, a nombre del alumno dueño de la rutina
    const asignacion =
      usuarioRutinas.find((ur) => ur.rutina_id === rutinaId && ur.activa) ||
      usuarioRutinas.find((ur) => ur.rutina_id === rutinaId);
    const fila = {
      usuario_id: asignacion?.usuario_id || usuarioActual.id,
      rutina_id: rutinaId || null,
      ejercicio_id: ejercicioId || null,
      ejercicio,
      peso: valor,
      peso_anterior: pesoAnterior ?? null,
      nota: nota || null,
    };

    // Semana y día de la rutina a los que pertenece el ejercicio (los pesos varían según estos)
    const sesion = ejercicioId ? await semanaYDiaDe(ejercicioId) : null;
    let { data, error } = await supabase
      .from('registros_peso')
      .insert(sesion ? { ...fila, ...sesion } : fila)
      .select()
      .single();
    if (error && sesion && /semana|dia/i.test(error.message || '')) {
      // Si todavía no se agregaron las columnas nuevas en Supabase, se guarda igual sin ellas
      ({ data, error } = await supabase
        .from('registros_peso')
        .insert(fila)
        .select()
        .single());
    }
    if (error) {
      // El peso de la rutina ya quedó cambiado; solo falló el historial.
      return {
        ok: true,
        pesoTexto,
        registro: null,
        aviso:
          'El peso se cambió, pero no se pudo guardar el historial: ' +
          error.message,
      };
    }
    setRegistrosPeso((prev) =>
      prev.some((r) => r.id === data.id) ? prev : [data, ...prev]
    );
    return { ok: true, pesoTexto, registro: data };
  }

  // Todo el contenido de una rutina (para descargarla en Excel)
  async function obtenerRutinaCompleta(rutinaId) {
    const semanas = await obtenerSemanas(rutinaId);
    const resultado = [];
    for (const semana of semanas) {
      const dias = await obtenerDias(semana.id);
      const diasConEjercicios = [];
      for (const dia of dias) {
        diasConEjercicios.push({
          ...dia,
          ejercicios: await obtenerEjercicios(dia.id),
        });
      }
      resultado.push({ ...semana, dias: diasConEjercicios });
    }
    return resultado;
  }

  async function actualizarPerfil(usuarioId, datos) {
    const { error } = await supabase
      .from('usuarios')
      .update(datos)
      .eq('id', usuarioId);
    if (error)
      return { ok: false, mensaje: 'Error al guardar: ' + error.message };

    setUsuarios((prev) =>
      prev.map((u) => (u.id === usuarioId ? { ...u, ...datos } : u))
    );
    if (usuarioActual?.id === usuarioId) {
      setUsuarioActual((prev) => ({ ...prev, ...datos }));
    }
    return { ok: true, mensaje: 'Perfil actualizado.' };
  }

  async function crearNoticia(datos) {
    const { data, error } = await supabase
      .from('noticias')
      .insert(datos)
      .select()
      .single();
    if (!error) setNoticias((prev) => [data, ...prev]);
  }

  async function actualizarNoticia(noticiaId, datos) {
    const { data, error } = await supabase
      .from('noticias')
      .update(datos)
      .eq('id', noticiaId)
      .select()
      .single();
    if (error)
      return { ok: false, mensaje: 'No se pudo actualizar la noticia.' };
    setNoticias((prev) => prev.map((n) => (n.id === noticiaId ? data : n)));
    return { ok: true, mensaje: 'Noticia actualizada.' };
  }

  async function eliminarNoticia(noticiaId) {
    await supabase.from('noticias').delete().eq('id', noticiaId);
    setNoticias((prev) => prev.filter((n) => n.id !== noticiaId));
  }

  async function subirFotoGym(dataUrl) {
    const { data, error } = await supabase
      .from('fotos_gym')
      .insert({ url: dataUrl })
      .select()
      .single();
    if (!error) setFotosGym((prev) => [data, ...prev]);
  }

  async function eliminarFotoGym(fotoId) {
    await supabase.from('fotos_gym').delete().eq('id', fotoId);
    setFotosGym((prev) => prev.filter((f) => f.id !== fotoId));
  }

  // --- Pagos ---
  // Cada pago queda registrado con fecha, monto y medio de pago.
  // El ingreso de un mes es la suma real de los pagos de ese mes.

  function hoyLocalISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function montoPlanDe(usuario) {
    if (!usuario) return 0;
    const plan = usuario.plan_id ? planes[usuario.plan_id] : null;
    return Number(usuario.plan_monto_personalizado || plan?.valor_con_iva || 0);
  }

  async function registrarPago({
    usuarioId,
    monto,
    medio,
    fecha,
    tipo,
    nota,
    planId,
    vence,
    vendedorId,
    vendedorManual,
  }) {
    registrarActividad(
      'Pago registrado',
      `${usuarios.find((u) => u.id === usuarioId)?.nombre || ''} · $${Number(
        monto || 0
      ).toLocaleString('es-CL')}`
    );
    const usuario = usuarios.find((u) => u.id === usuarioId);
    const fila = {
      usuario_id: usuarioId,
      plan_id: tipo === 'producto' ? null : planId ?? usuario?.plan_id ?? null,
      monto: Number(monto) || 0,
      medio: medio || 'transferencia',
      fecha: fecha || hoyLocalISO(),
      tipo: tipo || 'manual',
      nota: nota || null,
    };
    if (vence) fila.vence = vence;
    // Quién hizo la venta: si el admin lo elige a mano; si no, lo decide la base de datos
    // (la comercial que registra el pago, o la que gestionó a la persona en los últimos 30 días).
    if (vendedorManual) {
      fila.vendedor_manual = true;
      fila.vendedor_id = vendedorId || null;
    }
    const { data, error } = await supabase
      .from('pagos')
      .insert(fila)
      .select()
      .single();
    if (error) {
      return {
        ok: false,
        mensaje: 'No se pudo registrar el pago: ' + error.message,
      };
    }
    setPagos((prev) =>
      prev.some((p) => p.id === data.id) ? prev : [data, ...prev]
    );
    return { ok: true, pago: data, mensaje: 'Pago registrado.' };
  }

  // Confirma el pago del plan (primer pago o renovación): registra el pago
  // y reinicia las sesiones del alumno.
  async function confirmarRenovacion(usuarioId, opciones = {}) {
    const usuario = usuarios.find((u) => u.id === usuarioId);
    const fechaPago = opciones.fecha || hoyLocalISO();
    // Es renovación si ya tenía un pago de plan antes (incluye los importados de AgendaPro)
    const tipo =
      usuario?.fecha_ultima_renovacion ||
      pagos.some((p) => p.usuario_id === usuarioId && esPagoDePlan(p))
        ? 'renovacion'
        : 'primer_pago';

    // Si viene opciones.planId distinto al actual, el pago también cambia el plan.
    const cambiaPlan =
      opciones.planId !== undefined &&
      (opciones.planId || null) !== (usuario?.plan_id || null);

    const resultadoPago = await registrarPago({
      usuarioId,
      monto: opciones.monto ?? montoPlanDe(usuario),
      medio: opciones.medio,
      fecha: fechaPago,
      tipo,
      nota: opciones.nota,
      vence: opciones.vence,
      planId: cambiaPlan ? opciones.planId : undefined,
      vendedorId: opciones.vendedorId,
      vendedorManual: opciones.vendedorManual,
    });
    if (!resultadoPago.ok) return resultadoPago;

    const cambiosUsuario = {
      sesiones_usadas: 0,
      fecha_ultima_renovacion: fechaPago,
    };
    if (opciones.vence) cambiosUsuario.fecha_vencimiento = opciones.vence;
    if (cambiaPlan) {
      // Los ajustes personalizados eran del plan anterior
      cambiosUsuario.plan_id = opciones.planId;
      cambiosUsuario.plan_dias_personalizado = null;
      cambiosUsuario.plan_monto_personalizado = null;
      cambiosUsuario.plan_sesiones_personalizado = null;
      registrarActividad(
        'Plan cambiado',
        `${usuario?.nombre || ''} → ${planes[opciones.planId]?.nombre || ''}`
      );
    }

    const { error } = await supabase
      .from('usuarios')
      .update(cambiosUsuario)
      .eq('id', usuarioId);

    if (error) {
      // Si no se pudo renovar al alumno, deshacemos el pago para no dejarlo a medias.
      await supabase.from('pagos').delete().eq('id', resultadoPago.pago.id);
      setPagos((prev) => prev.filter((p) => p.id !== resultadoPago.pago.id));
      console.error('confirmarRenovacion falló:', error);
      return {
        ok: false,
        mensaje: 'No se pudo confirmar el pago: ' + error.message,
      };
    }

    setUsuarios((prev) =>
      prev.map((u) => (u.id === usuarioId ? { ...u, ...cambiosUsuario } : u))
    );
    await crearNotificacion(
      usuarioId,
      cambiaPlan
        ? `Tu plan ahora es ${
            planes[opciones.planId]?.nombre || 'nuevo'
          }. ¡Ya tienes tus sesiones disponibles!`
        : 'Tu plan fue renovado. ¡Ya tienes tus sesiones disponibles de nuevo!'
    );
    return { ok: true, mensaje: 'Pago confirmado.' };
  }

  async function actualizarPago(pagoId, cambios) {
    {
      const pg = pagos.find((x) => x.id === pagoId);
      if (pg)
        registrarActividad(
          'Pago editado',
          `${usuarios.find((u) => u.id === pg.usuario_id)?.nombre || ''} · ${
            pg.fecha
          }`
        );
    }
    const limpio = { ...cambios };
    if (limpio.monto !== undefined) limpio.monto = Number(limpio.monto) || 0;
    const pagoAntes = pagos.find((p) => p.id === pagoId);
    const { error } = await supabase
      .from('pagos')
      .update(limpio)
      .eq('id', pagoId);
    if (error)
      return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    setPagos((prev) =>
      prev.map((p) => (p.id === pagoId ? { ...p, ...limpio } : p))
    );

    // Si es el último pago de plan del alumno, su vencimiento y fecha de renovación
    // se actualizan también (así lo que se ve en Alumnos y Renovaciones calza).
    if (pagoAntes && esPagoDePlan(pagoAntes)) {
      const ultimo = pagos
        .filter(
          (p) => p.usuario_id === pagoAntes.usuario_id && esPagoDePlan(p)
        )
        .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))[0];
      const usuario = usuarios.find((u) => u.id === pagoAntes.usuario_id);
      if (ultimo?.id === pagoId && usuario) {
        const cambiosUsuario = {};
        if (limpio.fecha && limpio.fecha !== usuario.fecha_ultima_renovacion)
          cambiosUsuario.fecha_ultima_renovacion = limpio.fecha;
        if (limpio.vence && limpio.vence !== usuario.fecha_vencimiento)
          cambiosUsuario.fecha_vencimiento = limpio.vence;
        if (Object.keys(cambiosUsuario).length > 0) {
          const { error: errorUsuario } = await supabase
            .from('usuarios')
            .update(cambiosUsuario)
            .eq('id', usuario.id);
          if (!errorUsuario) {
            setUsuarios((prev) =>
              prev.map((u) =>
                u.id === usuario.id ? { ...u, ...cambiosUsuario } : u
              )
            );
          }
        }
      }
    }
    return { ok: true, mensaje: 'Pago actualizado.' };
  }

  // Borra un pago. Si era el pago que renovó el plan del alumno, su renovación
  // vuelve a la anterior (o queda sin pago), así le reaparece el botón de cobrar.
  async function eliminarPago(pagoId) {
    {
      const pg = pagos.find((x) => x.id === pagoId);
      if (pg)
        registrarActividad(
          'Pago eliminado',
          `${
            usuarios.find((u) => u.id === pg.usuario_id)?.nombre || ''
          } · $${Number(pg.monto).toLocaleString('es-CL')} · ${pg.fecha}`
        );
    }
    const pago = pagos.find((p) => p.id === pagoId);
    if (!pago) return { ok: false, mensaje: 'Pago no encontrado.' };

    const { error } = await supabase.from('pagos').delete().eq('id', pagoId);
    if (error)
      return { ok: false, mensaje: 'No se pudo borrar: ' + error.message };
    setPagos((prev) => prev.filter((p) => p.id !== pagoId));

    const usuario = usuarios.find((u) => u.id === pago.usuario_id);
    if (
      usuario &&
      esPagoDePlan(pago) &&
      usuario.fecha_ultima_renovacion === pago.fecha
    ) {
      const anteriores = pagos
        .filter(
          (p) =>
            p.id !== pagoId &&
            p.usuario_id === usuario.id &&
            esPagoDePlan(p)
        )
        .sort((a, b) => b.fecha.localeCompare(a.fecha));
      const restaurar = {
        fecha_ultima_renovacion: anteriores[0]?.fecha || null,
        fecha_vencimiento: anteriores[0]?.vence || null,
      };
      await supabase.from('usuarios').update(restaurar).eq('id', usuario.id);
      setUsuarios((prev) =>
        prev.map((u) => (u.id === usuario.id ? { ...u, ...restaurar } : u))
      );
    }
    return { ok: true, mensaje: 'Pago eliminado.' };
  }

  async function asignarPlan(usuarioId, planId) {
    registrarActividad(
      'Plan cambiado',
      `${usuarios.find((u) => u.id === usuarioId)?.nombre || ''} → ${
        planes[planId]?.nombre || 'sin plan'
      }`
    );
    await supabase
      .from('usuarios')
      .update({ plan_id: planId || null, sesiones_usadas: 0 })
      .eq('id', usuarioId);
    setUsuarios((prev) =>
      prev.map((u) =>
        u.id === usuarioId
          ? { ...u, plan_id: planId || null, sesiones_usadas: 0 }
          : u
      )
    );
  }

  async function crearUsuario(nuevo) {
    const { data, error } = await supabase
      .from('usuarios')
      .insert({
        ...nuevo,
        rol: 'usuario',
        estado: 'activo',
        sesiones_usadas: 0,
      })
      .select()
      .single();
    if (!error) setUsuarios((prev) => [...prev, data]);
  }

  // Crea la ficha de alguien que hizo su clase de prueba (sin cuenta aún), para poder venderle un plan.
  // Si después se registra con el mismo correo, su cuenta se enlaza sola a esta ficha.
  // Evaluaciones de bioimpedancia de regalo que le quedan al alumno (corrección manual del admin)
  async function ajustarEvaluaciones(usuarioId, cantidad) {
    const n = Math.max(0, Math.min(50, Number(cantidad) || 0));
    const { error } = await supabase.from('usuarios').update({ evaluaciones_saldo: n }).eq('id', usuarioId);
    if (error) return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    setUsuarios((prev) => prev.map((u) => (u.id === usuarioId ? { ...u, evaluaciones_saldo: n } : u)));
    return { ok: true };
  }

  async function crearFichaDesdePrueba(s) {
    const correo = (s.correo || '').trim().toLowerCase() || null;
    const { data, error } = await supabase
      .from('usuarios')
      .insert({
        nombre: s.nombre,
        telefono: s.telefono || null,
        correo,
        origen_prueba_id: s.id,
        rol: 'usuario',
        estado: 'activo',
        sesiones_usadas: 0,
      })
      .select()
      .single();
    if (error) return { ok: false, mensaje: 'No se pudo crear la ficha: ' + error.message };
    setUsuarios((prev) => [...prev, data]);
    return { ok: true, usuario: data };
  }

  async function crearCoachConPassword(datos, password) {
    const revision = await validarCorreo(datos.correo);
    if (!revision.ok) return { ok: false, mensaje: revision.mensaje };
    datos = { ...datos, correo: revision.correo };
    const clienteTemporal = crearClienteTemporal();
    const { data: authData, error: errorAuth } =
      await clienteTemporal.auth.signUp({
        email: datos.correo.trim(),
        password,
      });

    if (errorAuth)
      return {
        ok: false,
        mensaje: 'Error al crear la cuenta: ' + errorAuth.message,
      };

    const { data, error } = await supabase
      .from('usuarios')
      .insert({
        ...datos,
        auth_user_id: authData.user.id,
        rol: 'coach',
        estado: 'activo',
        sesiones_usadas: 0,
      })
      .select()
      .single();

    if (error)
      return { ok: false, mensaje: 'Error al registrar: ' + error.message };

    setUsuarios((prev) => [...prev, data]);
    return { ok: true, mensaje: 'Coach creado correctamente.' };
  }

  async function crearUsuarioConPassword(datos, password) {
    const revision = await validarCorreo(datos.correo);
    if (!revision.ok) return { ok: false, mensaje: revision.mensaje };
    datos = { ...datos, correo: revision.correo };
    const clienteTemporal = crearClienteTemporal();
    const { data: authData, error: errorAuth } =
      await clienteTemporal.auth.signUp({
        email: datos.correo.trim(),
        password,
      });

    if (errorAuth)
      return {
        ok: false,
        mensaje: 'Error al crear la cuenta: ' + errorAuth.message,
      };

    const { data, error } = await supabase
      .from('usuarios')
      .insert({
        ...datos,
        auth_user_id: authData.user.id,
        rol: 'usuario',
        estado: 'activo',
        sesiones_usadas: 0,
      })
      .select()
      .single();

    if (error)
      return { ok: false, mensaje: 'Error al registrar: ' + error.message };

    setUsuarios((prev) => [...prev, data]);
    return { ok: true, mensaje: 'Usuario creado correctamente.' };
  }

  async function editarClase(horarioId, datos) {
    {
      const h = horarios.find((x) => x.id === horarioId);
      registrarActividad(
        'Clase editada',
        h ? `${h.fecha_unica || h.dia} ${h.hora}` : ''
      );
    }
    const antes = horarios.find((h) => h.id === horarioId);
    const { data: guardada, error: errorEditar } = await supabase
      .from('horarios')
      .update(datos)
      .eq('id', horarioId)
      .select();
    if (errorEditar || !guardada?.length)
      return {
        ok: false,
        mensaje:
          'No se pudo guardar el cambio' +
          (errorEditar ? ': ' + errorEditar.message : '. Vuelve a iniciar sesión e intenta de nuevo.'),
      };
    setHorarios((prev) =>
      prev.map((h) => (h.id === horarioId ? { ...h, ...datos } : h))
    );
    const despues = { ...antes, ...datos };
    const desc = `${
      despues.fecha_unica
        ? fechaLarga(despues.fecha_unica)
        : `los ${String(despues.dia || '').toLowerCase()}`
    } a las ${despues.hora}`;
    if (
      antes &&
      datos.coach_id !== undefined &&
      datos.coach_id !== antes.coach_id
    ) {
      if (datos.coach_id && datos.coach_id !== usuarioActual?.id)
        await crearNotificacion(
          datos.coach_id,
          `Te asignaron la clase de ${desc}.`
        );
      if (antes.coach_id && antes.coach_id !== usuarioActual?.id)
        await crearNotificacion(
          antes.coach_id,
          `Ya no estás a cargo de la clase de ${desc}.`
        );
    } else if (
      antes?.coach_id &&
      antes.coach_id !== usuarioActual?.id &&
      (datos.hora !== antes.hora || datos.dia !== antes.dia)
    ) {
      await crearNotificacion(
        antes.coach_id,
        `Tu clase cambió: ahora es ${desc}.`
      );
    }
    return { ok: true };
  }

  function horarioEstaCancelado(horarioId, fecha) {
    return horariosCancelados.some(
      (hc) => hc.horario_id === horarioId && hc.fecha === fecha
    );
  }

  // Expande los horarios (fijos y puntuales) a las clases que realmente ocurrieron
  // dentro de un rango de fechas [desdeISO, hastaISO] (inclusive), hasta el momento
  // actual, excluyendo las canceladas. Sirve para el Dashboard ("Clases realizadas")
  // y su detalle, con o sin filtro de rango.
  function clasesRealizadasEnRango(desdeISO, hastaISO) {
    const NOMBRES_DIA = [
      'Domingo',
      'Lunes',
      'Martes',
      'Miércoles',
      'Jueves',
      'Viernes',
      'Sábado',
    ];
    const ahoraMs = Date.now();

    // Se usa el mediodía para recorrer los días: en Chile, el cambio de horario (septiembre)
    // hace que la medianoche "salte" a la 01:00 y el día de hoy quedaba fuera del rango.
    // Por eso las clases de hoy no aparecían para finalizar.
    const desde = new Date(desdeISO + 'T12:00:00');
    const hasta = new Date(hastaISO + 'T12:00:00');

    // "YYYY-MM-DD" en calendario LOCAL, no vía toISOString() (que convierte a UTC
    // y puede saltar al día siguiente en horario de tarde/noche en Chile).
    function soloFechaLocal(fecha) {
      const anio = fecha.getFullYear();
      const mes = String(fecha.getMonth() + 1).padStart(2, '0');
      const dia = String(fecha.getDate()).padStart(2, '0');
      return `${anio}-${mes}-${dia}`;
    }

    const ocurrencias = [];
    for (
      let fechaObj = new Date(desde);
      fechaObj <= hasta;
      fechaObj.setDate(fechaObj.getDate() + 1)
    ) {
      const fechaISO = soloFechaLocal(fechaObj);
      const diaNombre = NOMBRES_DIA[fechaObj.getDay()];

      for (const h of horarios) {
        const aplica = h.fecha_unica
          ? h.fecha_unica === fechaISO
          : h.dia === diaNombre;
        if (!aplica) continue;
        if (horarioEstaCancelado(h.id, fechaISO)) continue;
        if (horaAFecha(fechaISO, h.hora).getTime() >= ahoraMs) continue;

        ocurrencias.push({ horario: h, fecha: fechaISO });
      }
    }

    return ocurrencias.sort(
      (a, b) =>
        b.fecha.localeCompare(a.fecha) ||
        b.horario.hora.localeCompare(a.horario.hora)
    );
  }

  // Compatibilidad: clases realizadas desde el día 1 del mes en curso hasta hoy.
  function clasesRealizadasDelMes() {
    const ahora = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const desdeISO = `${ahora.getFullYear()}-${pad(ahora.getMonth() + 1)}-01`;
    const hastaISO = `${ahora.getFullYear()}-${pad(ahora.getMonth() + 1)}-${pad(
      ahora.getDate()
    )}`;
    return clasesRealizadasEnRango(desdeISO, hastaISO);
  }

  // Reservas confirmadas de una clase, solo de alumnos que todavía existen
  // (si se borró un usuario, su reserva vieja no debe bloquear el cierre de la clase).
  function reservasDeClase(horarioId, fecha) {
    return reservas.filter(
      (r) =>
        String(r.horario_id) === String(horarioId) &&
        r.fecha === fecha &&
        r.estado === 'confirmada' &&
        usuarios.some((u) => u.id === r.usuario_id)
    );
  }

  function tuvoAlumnos(horarioId, fecha) {
    return reservasDeClase(horarioId, fecha).length > 0;
  }

  // Clases que cuentan como REALIZADAS:
  // - las finalizadas (por el coach, o registradas por el admin aunque no tengan alumnos);
  // - las anteriores a FINALIZACION_DESDE que tuvieron alumnos (antes no existía "finalizar").
  function clasesRealizadasConAlumnosEnRango(desdeISO, hastaISO) {
    return clasesRealizadasEnRango(desdeISO, hastaISO).filter((o) => {
      if (finalizacionDe(o.horario.id, o.fecha)) return true;
      return o.fecha < FINALIZACION_DESDE && tuvoAlumnos(o.horario.id, o.fecha);
    });
  }

  // Ya pasaron, tuvieron alumnos y el coach todavía no las finaliza.
  function clasesPorFinalizarEnRango(desdeISO, hastaISO) {
    return clasesRealizadasEnRango(desdeISO, hastaISO).filter(
      (o) =>
        o.fecha >= FINALIZACION_DESDE &&
        !finalizacionDe(o.horario.id, o.fecha) &&
        tuvoAlumnos(o.horario.id, o.fecha)
    );
  }

  // Ya pasaron y nadie se inscribió (no cuentan, salvo que el admin las registre).
  function clasesSinAlumnosEnRango(desdeISO, hastaISO) {
    return clasesRealizadasEnRango(desdeISO, hastaISO).filter(
      (o) =>
        !finalizacionDe(o.horario.id, o.fecha) &&
        !tuvoAlumnos(o.horario.id, o.fecha)
    );
  }

  function mensajeCancelacionDe(horarioId, fecha) {
    const hc = horariosCancelados.find(
      (h) => h.horario_id === horarioId && h.fecha === fecha
    );
    return hc?.mensaje || null;
  }

  async function cancelarHorarioFecha(horarioId, fecha, mensaje) {
    {
      const h = horarios.find((x) => x.id === horarioId);
      registrarActividad(
        'Clase cancelada',
        `${fecha} ${h?.hora || ''}${mensaje ? ' · ' + mensaje : ''}`
      );
    }
    await supabase
      .from('horarios_cancelados')
      .insert({ horario_id: horarioId, fecha, mensaje });
    setHorariosCancelados((prev) => [
      ...prev,
      { horario_id: horarioId, fecha, mensaje },
    ]);

    // Aviso al coach que tenía la clase
    const horarioCancelado = horarios.find((h) => h.id === horarioId);
    const coachClase = coachDeClase(horarioCancelado, fecha);
    if (coachClase.id && coachClase.id !== usuarioActual?.id) {
      await crearNotificacion(
        coachClase.id,
        `Se canceló tu clase de las ${
          horarioCancelado?.hora || ''
        } del ${fechaLarga(fecha)}.${mensaje ? ' ' + mensaje : ''}`
      );
    }

    const afectadas = reservas.filter(
      (r) => r.horario_id === horarioId && r.fecha === fecha
    );

    for (const r of afectadas) {
      await supabase
        .from('reservas')
        .update({
          estado: 'cancelada',
          cancelado_en: new Date().toISOString(),
          penalizada: false,
        })
        .eq('id', r.id);

      const usuarioAfectado = usuarios.find((u) => u.id === r.usuario_id);
      if (usuarioAfectado) {
        const { nuevo: nuevasSesiones } = await moverSesiones(
          usuarioAfectado.id,
          -1,
          Math.max(0, (usuarioAfectado.sesiones_usadas || 0) - 1)
        );
        setUsuarios((prev) =>
          prev.map((u) =>
            u.id === usuarioAfectado.id
              ? { ...u, sesiones_usadas: nuevasSesiones }
              : u
          )
        );
        if (usuarioActual?.id === usuarioAfectado.id) {
          setUsuarioActual((prev) => ({
            ...prev,
            sesiones_usadas: nuevasSesiones,
          }));
        }
        await crearNotificacion(
          usuarioAfectado.id,
          `Tu clase del ${fecha} fue cancelada.${mensaje ? ' ' + mensaje : ''}`
        );
      }
    }

    setReservas((prev) =>
      prev.filter((r) => !(r.horario_id === horarioId && r.fecha === fecha))
    );
  }

  async function reactivarHorarioFecha(horarioId, fecha) {
    await supabase
      .from('horarios_cancelados')
      .delete()
      .eq('horario_id', horarioId)
      .eq('fecha', fecha);
    setHorariosCancelados((prev) =>
      prev.filter((hc) => !(hc.horario_id === horarioId && hc.fecha === fecha))
    );
  }

  async function crearClase(nueva) {
    registrarActividad(
      'Clase creada',
      `${nueva.fecha_unica || nueva.dia} ${nueva.hora}`
    );
    const { data, error } = await supabase
      .from('horarios')
      .insert(nueva)
      .select()
      .single();
    if (error)
      return {
        ok: false,
        mensaje: 'No se pudo crear la clase: ' + error.message,
      };
    setHorarios((prev) => [...prev, data]);
    if (data.coach_id && data.coach_id !== usuarioActual?.id) {
      await crearNotificacion(
        data.coach_id,
        `Te asignaron una clase nueva: ${
          data.fecha_unica
            ? fechaLarga(data.fecha_unica)
            : `los ${String(data.dia).toLowerCase()}`
        } a las ${data.hora}.`
      );
    }
    return { ok: true, mensaje: 'Clase creada correctamente.' };
  }

  async function eliminarClase(horarioId) {
    {
      const h = horarios.find((x) => x.id === horarioId);
      registrarActividad(
        'Clase eliminada',
        h ? `${h.fecha_unica || h.dia} ${h.hora}` : ''
      );
    }
    // Lo hace la base de datos: cancela las reservas futuras (devolviendo la
    // clase), y si la clase tiene historial la archiva en vez de borrarla.
    const { data, error } = await supabase.rpc('eliminar_clase', {
      p_horario: horarioId,
    });
    if (error || !data?.ok)
      return {
        ok: false,
        mensaje:
          'No se pudo eliminar la clase: ' +
          (error?.message || data?.mensaje || 'error desconocido'),
      };
    const hoy = isoLocal(new Date());
    if (data.modo === 'archivada') {
      // Queda solo en el historial (en su última fecha), ya no en el horario
      await recargarHorarios();
    } else {
      setHorarios((prev) => prev.filter((h) => h.id !== horarioId));
    }
    setReservas((prev) =>
      prev.filter((r) => !(r.horario_id === horarioId && r.fecha >= hoy))
    );
    const h = horarios.find((x) => x.id === horarioId);
    for (const uid of data.afectados || []) {
      await crearNotificacion(
        uid,
        `La clase de los ${String(h?.dia || '').toLowerCase()} a las ${
          h?.hora || ''
        } ya no se dicta. Cancelamos tu reserva y te devolvimos la clase.`
      );
    }
    return { ok: true, mensaje: 'Clase eliminada.' };
  }

  async function cargarPruebasCupo() {
    const { data, error } = await supabase.rpc('pruebas_por_clase');
    if (error || !Array.isArray(data)) return;
    setPruebasCupo(
      Object.fromEntries(data.map((x) => [`${x.horario_id}_${x.fecha}`, Number(x.n) || 0]))
    );
  }
  function pruebasEn(horarioId, fecha) {
    return pruebasCupo[`${horarioId}_${fecha}`] || 0;
  }
  useEffect(() => {
    if (!usuarioActual?.id) return;
    cargarPruebasCupo();
    const t = setInterval(cargarPruebasCupo, 2 * 60 * 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuarioActual?.id]);

  async function recargarHorarios() {
    const { data } = await supabase.from('horarios').select('*');
    if (data) setHorarios(data);
  }

  async function crearPlan(datos) {
    const id = 'plan_' + Date.now();
    const { data, error } = await supabase
      .from('planes')
      .insert({ id, ...datos })
      .select()
      .single();
    if (!error) setPlanes((prev) => ({ ...prev, [id]: data }));
    return data;
  }

  async function eliminarPlan(planId) {
    const conPlan = usuarios.filter((u) => u.plan_id === planId || u.hiit_plan_id === planId);
    if (conPlan.length > 0) {
      return {
        ok: false,
        mensaje: `No se puede eliminar: ${conPlan.length} ${
          conPlan.length === 1 ? 'alumno tiene' : 'alumnos tienen'
        } este plan. Cámbiales el plan primero.`,
      };
    }
    const { error } = await supabase.from('planes').delete().eq('id', planId);
    if (error)
      return {
        ok: false,
        mensaje: 'No se pudo eliminar el plan: ' + error.message,
      };
    setPlanes((prev) => {
      const copia = { ...prev };
      delete copia[planId];
      return copia;
    });
    return { ok: true };
  }

  async function guardarPlan(planId, datos) {
    await supabase.from('planes').update(datos).eq('id', planId);
    setPlanes((prev) => ({ ...prev, [planId]: { ...prev[planId], ...datos } }));
  }


  // ================= HIIT =================
  // Clases HIIT: van aparte de las normales, con su propio saldo de clases.
  // Reservar y cancelar pasa por funciones de la base de datos que revisan
  // cupo, saldo y la clase de prueba (así nadie se salta las reglas).
  const horariosHiit = horarios.filter((h) => h.tipo === 'hiit');
  const planesHiit = Object.values(planes)
    .filter((p) => p.tipo === 'hiit')
    .sort((a, b) => (a.valor_con_iva || 0) - (b.valor_con_iva || 0));

  // Saldo HIIT del alumno: clases disponibles, vencimiento y si puede usar la prueba
  function saldoHiitDe(usuario) {
    if (!usuario) return { saldo: 0, vence: null, vigente: false, prueba: false };
    const hoy = hoyLocalISO();
    const vence = usuario.hiit_vence || null;
    const vigente = (usuario.hiit_saldo || 0) > 0 && (!vence || hoy < vence);
    return {
      saldo: vigente ? usuario.hiit_saldo || 0 : 0,
      saldoBruto: usuario.hiit_saldo || 0,
      vence,
      vigente,
      plan: usuario.hiit_plan_id ? planes[usuario.hiit_plan_id] : null,
      prueba: !usuario.hiit_prueba_usada && hiitConfig.pruebaActiva,
    };
  }

  async function reservarHiit(horarioId, fecha) {
    const { data, error } = await supabase.rpc('reservar_hiit', { p_horario: horarioId, p_fecha: fecha });
    if (error) return { ok: false, mensaje: 'No se pudo reservar: ' + error.message };
    if (!data?.ok) return data || { ok: false, mensaje: 'No se pudo reservar.' };
    const nueva = data.reserva;
    setReservas((prev) => (prev.some((r) => r.id === nueva.id) ? prev : [...prev, nueva]));
    if (usuarioActual?.rol === 'usuario' || usuarioActual?.rol === 'comercial') {
      const cambios = data.prueba
        ? { hiit_prueba_usada: true }
        : { hiit_saldo: Math.max(0, (usuarioActual.hiit_saldo || 0) - 1) };
      syncUsuario({ ...usuarioActual, ...cambios });
    }
    const h = horarios.find((x) => x.id === horarioId);
    if (h) {
      const ocupados = reservas.filter((r) => r.horario_id === horarioId && r.fecha === fecha && r.estado === 'confirmada').length + 1;
      avisarCoachReserva(h, fecha, `${usuarioActual?.nombre || 'Un alumno'} reservó HIIT de las ${h.hora} del ${fechaLarga(fecha)}${data.prueba ? ' (clase de prueba)' : ''} (${ocupados}/${h.cupo_max}).`);
    }
    return data;
  }

  async function cancelarHiit(reservaId) {
    const reserva = reservas.find((r) => r.id === reservaId);
    const { data, error } = await supabase.rpc('cancelar_hiit', { p_reserva: reservaId });
    if (error) return { ok: false, mensaje: 'No se pudo cancelar: ' + error.message };
    if (!data?.ok) return data || { ok: false, mensaje: 'No se pudo cancelar.' };
    setReservas((prev) => prev.filter((r) => r.id !== reservaId));
    // Ajustar el saldo en pantalla (la base de datos ya lo hizo)
    if (reserva && !data.tardia) {
      const dueno = usuarios.find((u) => u.id === reserva.usuario_id) || (usuarioActual?.id === reserva.usuario_id ? usuarioActual : null);
      if (dueno && (dueno.rol === 'usuario' || dueno.rol === 'comercial')) {
        syncUsuario(
          reserva.es_prueba
            ? { ...dueno, hiit_prueba_usada: false }
            : { ...dueno, hiit_saldo: (dueno.hiit_saldo || 0) + 1 }
        );
      }
    }
    const h = reserva ? horarios.find((x) => x.id === reserva.horario_id) : null;
    if (h && reserva) {
      await avisarPrimeroEnListaEspera(h.id, reserva.fecha);
      avisarCoachReserva(h, reserva.fecha, `${usuarioActual?.nombre || 'Un alumno'} canceló HIIT de las ${h.hora} del ${fechaLarga(reserva.fecha)}.`);
    }
    return data;
  }

  // El admin vende un plan HIIT: registra el pago y suma las clases al saldo HIIT.
  async function venderPlanHiit(usuarioId, planId, { monto, medio, fecha, nota } = {}) {
    const usuario = usuarios.find((u) => u.id === usuarioId);
    const plan = planes[planId];
    if (!usuario || !plan) return { ok: false, mensaje: 'Falta el alumno o el plan.' };
    if (plan.solo_socios && !usuario.plan_id) {
      return { ok: false, mensaje: `"${plan.nombre}" es solo para socios con un plan normal vigente.` };
    }
    const fechaPago = fecha || hoyLocalISO();
    const dur = Number(plan.duracion_dias) || 30;
    const d = new Date(fechaPago + 'T12:00:00');
    d.setDate(d.getDate() + dur);
    const venceNuevo = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const hoy = hoyLocalISO();
    const saldoVigente = (usuario.hiit_saldo || 0) > 0 && (!usuario.hiit_vence || usuario.hiit_vence > hoy) ? usuario.hiit_saldo : 0;
    const vence = usuario.hiit_vence && usuario.hiit_vence > venceNuevo && saldoVigente > 0 ? usuario.hiit_vence : venceNuevo;
    const cambios = {
      hiit_saldo: saldoVigente + (Number(plan.cantidad_sesiones) || 0),
      hiit_vence: vence,
      hiit_plan_id: planId,
    };
    const pago = await registrarPago({
      usuarioId,
      monto: monto ?? plan.valor_con_iva,
      medio,
      fecha: fechaPago,
      tipo: 'hiit',
      nota: nota || null,
      planId,
    });
    if (!pago.ok) return pago;
    const { error } = await supabase.from('usuarios').update(cambios).eq('id', usuarioId);
    if (error) return { ok: false, mensaje: 'Se registró el pago, pero no se pudo sumar las clases: ' + error.message };
    syncUsuario({ ...usuario, ...cambios });
    registrarActividad('Plan HIIT vendido', `${usuario.nombre} · ${plan.nombre}`);
    crearNotificacion(usuarioId, `🔥 Se activó tu ${plan.nombre}. Tienes ${cambios.hiit_saldo} clase(s) HIIT hasta el ${fechaLarga(vence)}. Resérvalas en la pestaña HIIT.`);
    return { ok: true, mensaje: `${plan.nombre} activado: ${cambios.hiit_saldo} clase(s) HIIT disponibles.` };
  }

  // Cancela una clase HIIT completa: devuelve la clase a cada inscrito y les avisa
  async function cancelarClaseHiit(horarioId, fecha, mensaje) {
    const h = horarios.find((x) => x.id === horarioId);
    const inscritas = reservas.filter((r) => r.horario_id === horarioId && r.fecha === fecha && r.estado === 'confirmada');
    for (const r of inscritas) {
      const res = await cancelarHiit(r.id);
      if (res.ok) {
        await crearNotificacion(r.usuario_id, `Se canceló la clase HIIT de las ${h?.hora || ''} del ${fechaLarga(fecha)}. Se te devolvió la clase.${mensaje ? ' ' + mensaje : ''}`);
      }
    }
    const { error } = await supabase.from('horarios_cancelados').insert({ horario_id: horarioId, fecha, mensaje: mensaje || null });
    if (error) return { ok: false, mensaje: 'No se pudo cancelar: ' + error.message };
    setHorariosCancelados((prev) => [...prev, { horario_id: horarioId, fecha, mensaje }]);
    registrarActividad('Clase HIIT cancelada', `${fecha} ${h?.hora || ''}`);
    return { ok: true, mensaje: inscritas.length ? `Clase cancelada. Se devolvió la clase a ${inscritas.length} alumno(s).` : 'Clase cancelada.' };
  }

  // Ajuste manual del saldo HIIT (correcciones)
  async function ajustarSaldoHiit(usuarioId, cambios) {
    const usuario = usuarios.find((u) => u.id === usuarioId);
    if (!usuario) return { ok: false, mensaje: 'Alumno no encontrado.' };
    const limpio = {};
    if (cambios.hiit_saldo !== undefined) limpio.hiit_saldo = Math.max(0, parseInt(cambios.hiit_saldo, 10) || 0);
    if (cambios.hiit_vence !== undefined) limpio.hiit_vence = cambios.hiit_vence || null;
    if (cambios.hiit_prueba_usada !== undefined) limpio.hiit_prueba_usada = !!cambios.hiit_prueba_usada;
    const { error } = await supabase.from('usuarios').update(limpio).eq('id', usuarioId);
    if (error) return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    syncUsuario({ ...usuario, ...limpio });
    return { ok: true, mensaje: 'Saldo HIIT actualizado.' };
  }

  // Crea varias clases HIIT de una vez (una por cada fecha)
  async function crearClasesHiit(fechas, { hora, coach_id, cupo_max }) {
    const coach = usuarios.find((u) => u.id === coach_id);
    const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const yaExisten = new Set(horariosHiit.map((h) => `${h.fecha_unica}_${h.hora}`));
    const filas = fechas
      .filter((f) => !yaExisten.has(`${f}_${hora}`))
      .map((f) => ({
        dia: DIAS[new Date(f + 'T12:00:00').getDay()],
        hora,
        coach_id: coach_id || null,
        coach_nombre: coach?.nombre || null,
        cupo_max: Number(cupo_max) || hiitConfig.cupo,
        fecha_unica: f,
        tipo: 'hiit',
      }));
    if (filas.length === 0) return { ok: false, mensaje: 'Esas clases ya existen.' };
    const { data, error } = await supabase.from('horarios').insert(filas).select();
    if (error) return { ok: false, mensaje: 'No se pudieron crear: ' + error.message };
    setHorarios((prev) => [...prev, ...data]);
    registrarActividad('Clases HIIT creadas', `${data.length} clase(s) a las ${hora}`);
    const omitidas = fechas.length - filas.length;
    return {
      ok: true,
      mensaje: `Se crearon ${data.length} clase(s) HIIT.${omitidas ? ` ${omitidas} ya existían y no se repitieron.` : ''}`,
    };
  }

  async function guardarConfigHiit(datos) {
    const fila = {};
    if (datos.tarifa !== undefined) fila.hiit_tarifa_coach = Math.max(0, parseInt(String(datos.tarifa).replace(/\D/g, ''), 10) || 0);
    if (datos.descripcion !== undefined) fila.hiit_descripcion = datos.descripcion;
    if (datos.cupo !== undefined) fila.hiit_cupo = Math.max(1, parseInt(datos.cupo, 10) || 8);
    if (datos.pruebaActiva !== undefined) fila.hiit_prueba_activa = !!datos.pruebaActiva;
    const { error } = await supabase.from('configuracion_app').update(fila).eq('id', 'global');
    if (error) return { ok: false, mensaje: 'No se pudo guardar: ' + error.message };
    setHiitConfig((prev) => ({
      ...prev,
      ...(fila.hiit_tarifa_coach !== undefined ? { tarifa: fila.hiit_tarifa_coach } : {}),
      ...(fila.hiit_descripcion !== undefined ? { descripcion: fila.hiit_descripcion } : {}),
      ...(fila.hiit_cupo !== undefined ? { cupo: fila.hiit_cupo } : {}),
      ...(fila.hiit_prueba_activa !== undefined ? { pruebaActiva: fila.hiit_prueba_activa } : {}),
    }));
    return { ok: true, mensaje: 'Guardado.' };
  }

  // Valor que se le paga al coach por una clase (HIIT tiene tarifa propia)
  function valorClaseCoach(horario, coachId) {
    if (horario?.tipo === 'hiit') return hiitConfig.tarifa;
    return tarifasCoach[coachId] ?? null;
  }

  return (
    <AuthContext.Provider
      value={{
        horariosHiit,
        planesHiit,
        hiitConfig,
        saldoHiitDe,
        reservarHiit,
        cancelarHiit,
        cancelarClaseHiit,
        venderPlanHiit,
        ajustarSaldoHiit,
        crearClasesHiit,
        guardarConfigHiit,
        valorClaseCoach,
        usuarioActual,
        login,
        logout,
        error,
        setError,
        usuarios,
        clases: horarios,
        horarios,
        planes,
        eliminarPlan,
        reservas,
        cargando,
        reservarClase,
        cancelarReserva,
        cancelarReservaAdmin,
        reservarParaAlumno,
        pruebasEn,
        sesionesRestantes,
        asignarPlan,
        confirmarRenovacion,
        crearUsuario,
        crearFichaDesdePrueba,
        ajustarEvaluaciones,
        crearUsuarioConPassword,
        crearCoachConPassword,
        crearClase,
        eliminarClase,
        editarClase,
        horariosCancelados,
        horarioEstaCancelado,
        clasesRealizadasDelMes,
        clasesRealizadasEnRango,
        clasesRealizadasConAlumnosEnRango,
        clasesPorFinalizarEnRango,
        clasesSinAlumnosEnRango,
        finalizacionDesde: FINALIZACION_DESDE,
        mensajeCancelacionDe,
        cancelarHorarioFecha,
        reactivarHorarioFecha,
        guardarPlan,
        crearPlan,
        actualizarPerfil,
        marcarAsistencia,
        noticias,
        fotosGym,
        crearNoticia,
        eliminarNoticia,
        subirFotoGym,
        eliminarFotoGym,
        rutinas,
        usuarioRutinas,
        crearRutina,
        recargarRutinas,
        importarContenidoRutina,
        asignarRutina,
        rutinaActivaDe,
        historialRutinasDe,
        obtenerSemanas,
        obtenerDias,
        obtenerEjercicios,
        obtenerProgreso,
        agregarProgreso,
        agregarProgresoAdmin,
        eliminarProgreso,
        logoUrl,
        actualizarLogo,
        rolEfectivo,
        cambiarVista,
        horasAnticipacion,
        horasReserva,
        diasRenovacion,
        infoGimnasio,
        actualizarInfoGimnasio,
        cambiarContrasena,
        actualizarPoliticas,
        kpisOcultos,
        guardarKpisOcultos,
        listaEspera,
        estaEnListaEspera,
        listaEsperaDe,
        anotarseListaEspera,
        quitarseListaEspera,
        notasCoach,
        crearNotaCoach,
        solicitudesFueraPlazo,
        pagos,
        registrosPeso,
        clasesFinalizadas,
        finalizacionDe,
        registrarActividad,
        obtenerActividad,
        gastos,
        tarifasCoach,
        evaluaciones,
        iniciando,
        evaluacionDe,
        evaluacionesDeClase,
        evaluarClase,
        solicitudesPrueba,
        enviarSolicitudPrueba,
        actualizarSolicitudPrueba,
        eliminarSolicitudPrueba,
        misReferidos,
        restablecerConCodigo,
        adminAcceso,
        planesSeguimiento,
        mediciones,
        guardarPlanSeguimiento,
        eliminarPlanSeguimiento,
        diasRutinaHechos,
        marcarDiaRutina,
        desmarcarDiaRutina,
        guardarMedicion,
        eliminarMedicion,
        regalarSesionReferido,
        marcarContactadoSeguimiento,
        pagarEnLinea,
        guardarTarifaCoach,
        guardarGasto,
        eliminarGasto,
        enviarAvisoMasivo,
        marcarAsistenciaVarias,
        coachDeClase,
        reemplazoDe,
        asignarReemplazo,
        avisarAusencia,
        ausenciaDe,
        ausenciasCoach,
        resolverAusencia,
        observacionDe,
        guardarObservacion,
        agregarAlumnoAClase,
        finalizarClase,
        reabrirClase,
        registrarPeso,
        obtenerRutinaCompleta,
        registrarPago,
        actualizarPago,
        eliminarPago,
        montoPlanDe,
        motivoNoPuedeReservar,
        reservarVarias,
        solicitudFueraPlazoDe,
        solicitarFueraDePlazo,
        aprobarSolicitudFueraPlazo,
        rechazarSolicitudFueraPlazo,
        agregarSesionesExtra,
        ajustarSesiones,
        registrarGestion,
        actualizarNoticia,
        desactivarUsuario,
        reactivarUsuario,
        registrarUsuario,
        aprobarUsuario,
        rechazarUsuario,
        solicitarRecuperacion,
        cambiarRol,
        congelaciones,
        solicitarCongelacion,
        aprobarCongelacion,
        rechazarCongelacion,
        congelacionActivaDe,
        notificaciones,
        marcarNotificacionLeida,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
