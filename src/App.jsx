import { Suspense, useState } from 'react';
import { lazySeguro } from './lib/cargaSegura';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import BottomNav from './components/BottomNav';
import Header from './components/Header';
import InstalarApp from './components/InstalarApp';
import Bienvenida from './components/Bienvenida';
import AvisoCumpleanos from './components/Cumpleanos';
import Login from './pages/Login';
import { LOGO_CEDS_WORDMARK } from './assets/logoWordmark';
import NuevaContrasena from './pages/NuevaContrasena';

// Carga perezosa: cada pantalla se descarga solo cuando el usuario entra a ella,
// en vez de bajar toda la app de una sola vez.
const Perfil = lazySeguro(() => import('./pages/Perfil'));
const Horarios = lazySeguro(() => import('./pages/Horarios'));
const HorarioDetalle = lazySeguro(() => import('./pages/HorarioDetalle'));
const Reservas = lazySeguro(() => import('./pages/Reservas'));
const Mas = lazySeguro(() => import('./pages/Mas'));
const General = lazySeguro(() => import('./pages/General'));
const RutinaSemanas = lazySeguro(() => import('./pages/rutinas/RutinaSemanas'));
const RutinaDias = lazySeguro(() => import('./pages/rutinas/RutinaDias'));
const RutinaEjercicios = lazySeguro(() =>
  import('./pages/rutinas/RutinaEjercicios')
);
const MiRutina = lazySeguro(() => import('./pages/MiRutina'));
const Hiit = lazySeguro(() => import('./pages/Hiit'));
const Tienda = lazySeguro(() => import('./pages/Tienda'));
const Planificador = lazySeguro(() => import('./pages/rutinas/Planificador'));
const MisEvaluaciones = lazySeguro(() =>
  import('./pages/coach/MisEvaluaciones')
);
const Progreso = lazySeguro(() => import('./pages/Progreso'));
const Privacidad = lazySeguro(() => import('./pages/Privacidad'));
const Terminos = lazySeguro(() => import('./pages/Terminos'));
const MisClases = lazySeguro(() => import('./pages/coach/MisClases'));
const Alumnos = lazySeguro(() => import('./pages/coach/Alumnos'));
const Dashboard = lazySeguro(() => import('./pages/admin/Dashboard'));
const Usuarios = lazySeguro(() => import('./pages/admin/Usuarios'));
const ClasesAdmin = lazySeguro(() => import('./pages/admin/ClasesAdmin'));
const Planes = lazySeguro(() => import('./pages/admin/Planes'));
const Coaches = lazySeguro(() => import('./pages/admin/Coaches'));
const Configuracion = lazySeguro(() => import('./pages/admin/Configuracion'));
const Reportes = lazySeguro(() => import('./pages/admin/Reportes'));
const NotasCoach = lazySeguro(() => import('./pages/admin/NotasCoach'));
const ReservasActivas = lazySeguro(() =>
  import('./pages/admin/ReservasActivas')
);
const PerfilAlumno = lazySeguro(() => import('./pages/admin/PerfilAlumno'));
const IngresoDetalle = lazySeguro(() => import('./pages/admin/IngresoDetalle'));
const IngresosGraficos = lazySeguro(() =>
  import('./pages/admin/IngresosGraficos')
);
const Finanzas = lazySeguro(() => import('./pages/admin/Finanzas'));
const Renovaciones = lazySeguro(() => import('./pages/admin/Renovaciones'));
const Gimnasio = lazySeguro(() => import('./pages/Gimnasio'));
const Gastos = lazySeguro(() => import('./pages/admin/Gastos'));
const Avisos = lazySeguro(() => import('./pages/admin/Avisos'));
const Actividad = lazySeguro(() => import('./pages/admin/Actividad'));
const PagoCoaches = lazySeguro(() => import('./pages/admin/PagoCoaches'));
const ClasesRealizadas = lazySeguro(() =>
  import('./pages/admin/ClasesRealizadas')
);
const SolicitudesPrueba = lazySeguro(() =>
  import('./pages/admin/SolicitudesPrueba')
);
const Vitrina = lazySeguro(() => import('./pages/Vitrina'));
const Comercial = lazySeguro(() => import('./pages/comercial/Comercial'));
const SeguimientoPersonal = lazySeguro(() =>
  import('./pages/SeguimientoPersonal')
);


// Protege las pantallas del equipo: un alumno que escriba la dirección a mano
// vuelve a su inicio (los datos igual están protegidos en la base de datos).
function SoloEquipo({ children }) {
  const { usuarioActual } = useAuth();
  const ok = usuarioActual && (usuarioActual.rol === 'coach' || usuarioActual.rol === 'head_coach');
  return ok ? children : <Navigate to="/general" replace />;
}
// Comercial y admin
function SoloComercial({ children }) {
  const { usuarioActual } = useAuth();
  const ok = usuarioActual && (usuarioActual.rol === 'comercial' || usuarioActual.rol === 'head_coach');
  return ok ? children : <Navigate to="/general" replace />;
}
function SoloAdmin({ children }) {
  const { usuarioActual } = useAuth();
  return usuarioActual?.rol === 'head_coach' ? children : <Navigate to="/general" replace />;
}

function CargandoPantalla() {
  return (
    <div className="min-h-screen bg-ink flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-cyan-brand/30 border-t-cyan-brand rounded-full animate-spin" />
    </div>
  );
}

function inicioSegunRol(rol) {
  if (rol === 'head_coach') return '/dashboard';
  if (rol === 'coach') return '/mis-clases';
  if (rol === 'comercial') return '/comercial';
  return '/general';
}

function AppShell() {
  const { usuarioActual, rolEfectivo } = useAuth();
  const inicio = inicioSegunRol(rolEfectivo);

  const [mostrarBienvenida, setMostrarBienvenida] = useState(
    () => !localStorage.getItem(`ceds_bienvenida_${usuarioActual.id}`)
  );

  function cerrarBienvenida() {
    localStorage.setItem(`ceds_bienvenida_${usuarioActual.id}`, '1');
    setMostrarBienvenida(false);
  }

  return (
    <>
      <Header />
      {usuarioActual.rol === 'head_coach' && <AvisoCumpleanos />}
      <Suspense fallback={<CargandoPantalla />}>
        <Routes>
          {/* Usuario */}
          <Route path="/perfil" element={<Perfil />} />
          <Route path="/gimnasio" element={<Gimnasio />} />
          <Route path="/horarios" element={<Horarios />} />
          <Route
            path="/horarios/:horarioId/:fecha"
            element={<HorarioDetalle />}
          />
          <Route path="/reservas" element={<Reservas />} />

          {/* Coach */}
          <Route path="/mis-clases" element={<SoloEquipo><MisClases /></SoloEquipo>} />
          <Route path="/alumnos" element={<SoloEquipo><Alumnos /></SoloEquipo>} />
          <Route path="/mis-evaluaciones" element={<SoloEquipo><MisEvaluaciones /></SoloEquipo>} />

          {/* Head Coach / Admin */}
          <Route path="/dashboard" element={<SoloAdmin><Dashboard /></SoloAdmin>} />
          <Route path="/usuarios" element={<SoloAdmin><Usuarios /></SoloAdmin>} />
          <Route path="/usuarios/:usuarioId" element={<SoloComercial><PerfilAlumno /></SoloComercial>} />
          <Route path="/comercial" element={<SoloComercial><Comercial /></SoloComercial>} />
          <Route path="/ingreso-detalle" element={<SoloAdmin><IngresoDetalle /></SoloAdmin>} />
          <Route path="/ingresos-graficos" element={<SoloAdmin><IngresosGraficos /></SoloAdmin>} />
          <Route path="/finanzas" element={<SoloAdmin><Finanzas /></SoloAdmin>} />
          <Route path="/renovaciones" element={<SoloAdmin><Renovaciones /></SoloAdmin>} />
          <Route path="/gastos" element={<SoloAdmin><Gastos /></SoloAdmin>} />
          <Route path="/avisos" element={<SoloAdmin><Avisos /></SoloAdmin>} />
          <Route path="/actividad" element={<SoloAdmin><Actividad /></SoloAdmin>} />
          <Route path="/pago-coaches" element={<SoloAdmin><PagoCoaches /></SoloAdmin>} />
          <Route path="/clases-realizadas" element={<SoloAdmin><ClasesRealizadas /></SoloAdmin>} />
          <Route path="/pruebas" element={<SoloComercial><SolicitudesPrueba /></SoloComercial>} />
          <Route
            path="/seguimiento"
            element={<Navigate to="/renovaciones?tab=sin_venir" replace />}
          />
          <Route
            path="/seguimiento-personal/:usuarioId"
            element={<SoloEquipo><SeguimientoPersonal /></SoloEquipo>}
          />
          <Route path="/clases-admin" element={<SoloAdmin><ClasesAdmin /></SoloAdmin>} />
          <Route path="/planes" element={<SoloAdmin><Planes /></SoloAdmin>} />
          <Route path="/coaches" element={<SoloAdmin><Coaches /></SoloAdmin>} />
          <Route path="/configuracion" element={<SoloAdmin><Configuracion /></SoloAdmin>} />
          <Route path="/reportes" element={<SoloAdmin><Reportes /></SoloAdmin>} />
          <Route path="/notas-coach" element={<SoloAdmin><NotasCoach /></SoloAdmin>} />
          <Route path="/reservas-activas" element={<SoloAdmin><ReservasActivas /></SoloAdmin>} />
          <Route path="/mas" element={<SoloAdmin><Mas /></SoloAdmin>} />

          {/* Compartida */}
          <Route path="/general" element={<General />} />
          <Route path="/rutinas/:rutinaId" element={<RutinaSemanas />} />
          <Route
            path="/rutinas/:rutinaId/semanas/:semanaId"
            element={<RutinaDias />}
          />
          <Route
            path="/rutinas/:rutinaId/semanas/:semanaId/dias/:diaId"
            element={<RutinaEjercicios />}
          />
          <Route path="/mi-rutina" element={<MiRutina />} />
          <Route path="/hiit" element={<Hiit />} />
          <Route path="/tienda" element={<Tienda />} />
          <Route path="/planificar" element={<SoloEquipo><Planificador /></SoloEquipo>} />
          <Route path="/planificar/:rutinaId" element={<SoloEquipo><Planificador /></SoloEquipo>} />
          <Route path="/progreso" element={<Progreso />} />
          <Route path="/privacidad" element={<Privacidad />} />
          <Route path="/terminos" element={<Terminos />} />

          <Route path="*" element={<Navigate to={inicio} replace />} />
        </Routes>
      </Suspense>
      <BottomNav />
      <InstalarApp />
      {mostrarBienvenida && (
        <Bienvenida rol={usuarioActual.rol} onCerrar={cerrarBienvenida} />
      )}
    </>
  );
}

// Pantalla de inicio mientras se recupera la sesión guardada
// (así no aparece el login por un instante a quien ya había entrado).
function Arrancando() {
  return (
    <div className="min-h-screen bg-ink flex flex-col items-center justify-center gap-5">
      <img src={LOGO_CEDS_WORDMARK} alt="CED&S" className="w-56 h-auto" />
      <div className="w-8 h-8 border-2 border-cyan-brand/30 border-t-cyan-brand rounded-full animate-spin" />
    </div>
  );
}

function Root() {
  const { usuarioActual, iniciando } = useAuth();
  // El link de "Olvidé mi contraseña" abre esta pantalla, haya o no sesión.
  if (window.location.pathname === '/nueva-contrasena')
    return <NuevaContrasena />;
  // Página pública de venta (cedys.cl/conoce o /prueba): se ve sin cuenta.
  const ruta = window.location.pathname;
  if (ruta === '/conoce' || ruta === '/prueba')
    return (
      <Suspense fallback={<Arrancando />}>
        <Vitrina conSesion={!!usuarioActual} />
      </Suspense>
    );
  if (iniciando) return <Arrancando />;
  if (!usuarioActual) {
    // cedys.cl/login abre "Iniciar sesión" y cedys.cl/registro el formulario de registro.
    if (ruta === '/login' || ruta === '/entrar' || ruta === '/registro')
      return <Login inicial={ruta === '/registro' ? 'registro' : 'login'} />;
    // Cualquier otra dirección sin sesión muestra la página de planes y clase de prueba.
    return (
      <Suspense fallback={<Arrancando />}>
        <Vitrina conSesion={false} />
      </Suspense>
    );
  }
  return <AppShell />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Root />
      </AuthProvider>
    </BrowserRouter>
  );
}
