import { useEffect, useState } from 'react';
import { Cake, MessageCircle, Check, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { vencimientoDe } from '../lib/ingresos';
import { numeroWhatsapp } from '../lib/seguimiento';

// Cumpleaños de alumnos activos: el admin debe saludarlos por WhatsApp.

export function mensajeCumple(nombreCompleto) {
  const nombre = String(nombreCompleto || '').trim().split(/\s+/)[0] || '';
  return `🎉🎂 ¡¡FELIZ CUMPLEAÑOS, ${nombre}!! 🎂🎉
🥳 Hoy es tu día y todo el equipo de CED&S se une para celebrarte 🎈🎊
Te deseamos un día espectacular, lleno de alegría, buena energía y mucho cariño❤️✨ ¡Date un gusto, que te lo mereces! 🍰🎁
💪 Gracias por ser parte de nuestra comunidad. Cada entrenamiento contigo hace que CED&S sea un lugar especial, y nos llena de orgullo ver todo lo que has avanzado 🙌🔥
Que este nuevo año venga cargado de salud, metas cumplidas y muchos logros más 🏆🌟 ¡Nosotros seguiremos aquí para acompañarte y seguir creciendo juntos! 🚀
¡Disfrútalo al máximo! 🥂🎶
Con cariño,
Equipo CED&S 💙`;
}

function hoyLocal() {
  const d = new Date();
  return { anio: d.getFullYear(), mes: d.getMonth() + 1, dia: d.getDate() };
}

// ¿Está de cumpleaños hoy? (los del 29 de febrero lo celebran el 28 en años no bisiestos)
function esCumpleHoy(fechaNac) {
  if (!fechaNac) return false;
  const [, m, d] = String(fechaNac).slice(0, 10).split('-').map(Number);
  const h = hoyLocal();
  const bisiesto = (h.anio % 4 === 0 && h.anio % 100 !== 0) || h.anio % 400 === 0;
  if (m === 2 && d === 29 && !bisiesto) return h.mes === 2 && h.dia === 28;
  return m === h.mes && d === h.dia;
}

// Alumnos activos: cuenta activa y plan al día
export function alumnosActivos(usuarios, planes, diasRenovacion) {
  return (usuarios || []).filter((u) => {
    if (u.rol !== 'usuario' || u.estado !== 'activo') return false;
    const v = vencimientoDe(u, planes, diasRenovacion);
    return v && v.dias > 0;
  });
}

// Alumnos activos que cumplen años hoy
export function cumpleanerosHoy(usuarios, planes, diasRenovacion) {
  return alumnosActivos(usuarios, planes, diasRenovacion).filter((u) => esCumpleHoy(u.fecha_nacimiento));
}

export function edadQueCumple(fechaNac) {
  const anio = Number(String(fechaNac || '').slice(0, 4));
  return anio ? hoyLocal().anio - anio : null;
}

// Lista + botones para saludar (se usa en el aviso y en el Dashboard)
export function useSaludosCumple() {
  const { usuarios, planes, diasRenovacion, usuarioActual } = useAuth();
  const lista = cumpleanerosHoy(usuarios, planes, diasRenovacion);
  const [saludados, setSaludados] = useState(null);
  const ids = lista.map((u) => u.id).join(',');

  useEffect(() => {
    if (!ids) return setSaludados(new Set());
    supabase
      .from('saludos_cumpleanos')
      .select('usuario_id')
      .eq('anio', hoyLocal().anio)
      .in('usuario_id', ids.split(','))
      .then(({ data }) => setSaludados(new Set((data || []).map((x) => x.usuario_id))));
  }, [ids]);

  async function marcar(u, porWhatsapp = true) {
    setSaludados((prev) => new Set([...(prev || []), u.id]));
    await supabase.from('saludos_cumpleanos').upsert(
      {
        usuario_id: u.id,
        anio: hoyLocal().anio,
        saludado_por: usuarioActual?.nombre || null,
        por_whatsapp: porWhatsapp,
      },
      { onConflict: 'usuario_id,anio' }
    );
  }

  const pendientes = saludados ? lista.filter((u) => !saludados.has(u.id)) : [];
  return { lista, saludados, pendientes, marcar, cargado: saludados !== null };
}

export function FilaCumple({ u, saludado, onMarcar }) {
  const tel = numeroWhatsapp(u.telefono);
  const edad = edadQueCumple(u.fecha_nacimiento);
  return (
    <div className="flex items-center gap-3 bg-white/[0.05] border border-white/10 rounded-xl px-3 py-2.5">
      <span className="w-9 h-9 rounded-full bg-pink-400/15 text-pink-300 flex items-center justify-center shrink-0">
        <Cake size={17} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-white text-sm font-medium truncate">{u.nombre}</p>
        <p className="text-white/45 text-[11px]">
          {edad ? `Cumple ${edad} años` : 'Está de cumpleaños'}
          {!tel ? ' · sin teléfono' : ''}
        </p>
      </div>
      {saludado ? (
        <span className="flex items-center gap-1 text-cyan-brand text-xs font-semibold shrink-0">
          <Check size={14} /> Saludado
        </span>
      ) : tel ? (
        <a
          href={`https://wa.me/${tel}?text=${encodeURIComponent(mensajeCumple(u.nombre))}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onMarcar(u, true)}
          className="flex items-center gap-1.5 bg-[#25D366] text-white font-semibold rounded-lg px-3 py-1.5 text-xs shrink-0"
        >
          <MessageCircle size={14} /> Saludar
        </a>
      ) : (
        <button
          onClick={() => onMarcar(u, false)}
          className="bg-white/10 text-white rounded-lg px-3 py-1.5 text-xs shrink-0"
        >
          Ya lo saludé
        </button>
      )}
    </div>
  );
}

// Aviso que aparece al abrir la app (solo admin) mientras falte saludar a alguien hoy
export default function AvisoCumpleanos() {
  const { pendientes, lista, saludados, marcar, cargado } = useSaludosCumple();
  const clave = (() => {
    const h = hoyLocal();
    return `cedys_cumple_luego_${h.anio}-${h.mes}-${h.dia}`;
  })();
  const [luego, setLuego] = useState(() => {
    try {
      return sessionStorage.getItem(clave) === '1';
    } catch (e) {
      return false;
    }
  });

  if (!cargado || luego || pendientes.length === 0) return null;

  function recordarLuego() {
    try {
      sessionStorage.setItem(clave, '1');
    } catch (e) {}
    setLuego(true);
  }

  return (
    <div className="fixed inset-0 z-[60] bg-black/75 flex items-end sm:items-center justify-center">
      <div className="bg-[#111] w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-pink-300/20">
        <div className="relative px-5 pt-6 pb-4 text-center bg-gradient-to-b from-pink-500/15 to-transparent">
          <button onClick={recordarLuego} className="absolute top-3 right-3 p-1 text-white/40" aria-label="Más tarde">
            <X size={18} />
          </button>
          <p className="text-4xl">🎂🎉</p>
          <p className="font-display uppercase text-2xl text-white mt-2">
            {pendientes.length === 1 ? 'Hoy hay un cumpleaños' : `Hoy hay ${pendientes.length} cumpleaños`}
          </p>
          <p className="text-white/55 text-sm mt-1">Mándale un saludo por WhatsApp de parte del equipo.</p>
        </div>
        <div className="px-4 pb-4 flex flex-col gap-2">
          {lista.map((u) => (
            <FilaCumple key={u.id} u={u} saludado={saludados?.has(u.id)} onMarcar={marcar} />
          ))}
          <button onClick={recordarLuego} className="mt-2 text-white/45 text-sm py-2">
            Recordarme más tarde
          </button>
        </div>
      </div>
    </div>
  );
}

// Tarjeta para que el alumno que no tiene fecha de nacimiento la complete
export function PedirCumpleanos() {
  const { usuarioActual, actualizarPerfil } = useAuth();
  const [fecha, setFecha] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [oculto, setOculto] = useState(() => {
    try {
      return localStorage.getItem('cedys_pedir_cumple_' + usuarioActual?.id) === '1';
    } catch (e) {
      return false;
    }
  });
  if (!usuarioActual || usuarioActual.rol !== 'usuario' || usuarioActual.fecha_nacimiento || oculto) return null;

  function cerrar() {
    try {
      localStorage.setItem('cedys_pedir_cumple_' + usuarioActual.id, '1');
    } catch (e) {}
    setOculto(true);
  }

  async function guardar() {
    if (!fecha) return setError('Elige tu fecha de nacimiento.');
    setGuardando(true);
    const r = await actualizarPerfil(usuarioActual.id, { fecha_nacimiento: fecha });
    setGuardando(false);
    if (!r.ok) setError(r.mensaje);
  }

  return (
    <div className="relative bg-pink-400/[0.07] border border-pink-300/25 rounded-2xl p-4 mb-5">
      <button onClick={cerrar} className="absolute top-2.5 right-2.5 p-1 text-white/35" aria-label="Ahora no">
        <X size={16} />
      </button>
      <p className="text-white font-semibold">Cuéntanos tu cumpleaños 🎂</p>
      <p className="text-white/55 text-sm mt-0.5">Así el equipo de CED&S podrá saludarte en tu día.</p>
      <div className="flex gap-2 mt-3">
        <input
          type="date"
          value={fecha}
          max={new Date().toISOString().slice(0, 10)}
          onChange={(e) => {
            setFecha(e.target.value);
            setError('');
          }}
          className="flex-1 min-w-0 bg-black/30 border border-white/15 rounded-xl px-3 py-2 text-white"
        />
        <button
          onClick={guardar}
          disabled={guardando}
          className="bg-cyan-brand text-ink font-semibold rounded-xl px-4 text-sm disabled:opacity-50"
        >
          Guardar
        </button>
      </div>
      {error && <p className="text-red-300 text-xs mt-2">{error}</p>}
    </div>
  );
}
