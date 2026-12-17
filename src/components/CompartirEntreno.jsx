import { useEffect, useState } from 'react';
import { Share2, Download, X, Trophy } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { hoyLocalISO } from '../lib/ingresos';
import { pesoVigente } from '../lib/cargas';
import {
  tarjetaEntrenamiento,
  tarjetaLogro,
  compartirImagen,
  descargarImagen,
  estadisticasDe,
  fechaLarga,
  HITOS_CLASES,
  HITOS_SEMANAS,
} from '../lib/tarjetaCompartir';

const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0] || '';

// Días que entrenó: clases reservadas (sin las que no vino) + días de rutina que marcó completos
export function useEstadisticasAlumno() {
  const { usuarioActual, diasRutinaHechos = [] } = useAuth();
  const [fechasClases, setFechasClases] = useState(null);
  const hoy = hoyLocalISO();

  useEffect(() => {
    if (!usuarioActual?.id) return;
    let vivo = true;
    supabase
      .from('reservas')
      .select('fecha, asistio')
      .eq('usuario_id', usuarioActual.id)
      .eq('estado', 'confirmada')
      .lte('fecha', hoy)
      .then(({ data }) => {
        if (vivo) setFechasClases((data || []).filter((r) => r.asistio !== false).map((r) => r.fecha));
      });
    return () => {
      vivo = false;
    };
  }, [usuarioActual?.id, hoy]);

  if (fechasClases === null) return null;
  const deRutina = diasRutinaHechos
    .filter((d) => String(d.usuario_id) === String(usuarioActual?.id))
    .map((d) => d.fecha);
  return estadisticasDe([...fechasClases, ...deRutina], hoy);
}

// Logro más reciente que el alumno todavía no ha visto
export function logroPendiente(stats, usuarioId) {
  if (!stats) return null;
  let visto = { clases: 0, semanas: 0 };
  try {
    visto = { ...visto, ...JSON.parse(localStorage.getItem('cedys_logros_' + usuarioId) || '{}') };
  } catch (e) {
    /* sin almacenamiento */
  }
  const hitoClases = [...HITOS_CLASES].reverse().find((n) => stats.total >= n);
  if (hitoClases && hitoClases > visto.clases)
    return {
      tipo: 'clases',
      n: hitoClases,
      unidad: 'clases en CED&S',
      frase: hitoClases >= 100 ? '¡Una leyenda del gimnasio! 🏆' : 'Constancia que se nota 💪',
    };
  const hitoSemanas = [...HITOS_SEMANAS].reverse().find((h) => stats.semanasSeguidas >= h.n);
  if (hitoSemanas && hitoSemanas.n > visto.semanas)
    return { tipo: 'semanas', n: hitoSemanas.n, unidad: 'semanas seguidas entrenando', frase: hitoSemanas.frase };
  return null;
}

export function marcarLogroVisto(logro, usuarioId) {
  try {
    const clave = 'cedys_logros_' + usuarioId;
    const visto = JSON.parse(localStorage.getItem(clave) || '{}');
    visto[logro.tipo] = Math.max(visto[logro.tipo] || 0, logro.n);
    localStorage.setItem(clave, JSON.stringify(visto));
  } catch (e) {
    /* sin almacenamiento */
  }
}

// Ventana con la vista previa de la imagen y los botones para compartir
export function VentanaCompartir({ crear, nombreArchivo, texto, titulo, onCerrar }) {
  const [canvas, setCanvas] = useState(null);
  const [vista, setVista] = useState(null);
  const [aviso, setAviso] = useState(null);

  useEffect(() => {
    let vivo = true;
    crear().then((c) => {
      if (!vivo) return;
      setCanvas(c);
      setVista(c.toDataURL('image/jpeg', 0.85));
    });
    return () => {
      vivo = false;
    };
  }, []);

  async function compartir() {
    const r = await compartirImagen(canvas, nombreArchivo, texto);
    if (r.descargado) setAviso('Imagen guardada. Súbela a tu historia desde la galería 📲');
  }

  async function guardar() {
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    if (blob) {
      descargarImagen(blob, nombreArchivo);
      setAviso('Imagen guardada en tu teléfono ✅');
    }
  }

  return (
    <div className="fixed inset-0 z-[70] bg-black/85 flex items-end sm:items-center justify-center">
      <div className="bg-[#111] w-full sm:max-w-md max-h-[94vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/10 p-5">
        <div className="flex items-center justify-between mb-3">
          <p className="text-white font-semibold">{titulo}</p>
          <button onClick={onCerrar} className="p-1 text-white/50" aria-label="Cerrar">
            <X size={20} />
          </button>
        </div>
        <div className="mx-auto w-[62%] aspect-[9/16] rounded-2xl overflow-hidden bg-black/40 border border-white/10">
          {vista ? (
            <img src={vista} alt="Vista previa de la tarjeta" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-white/40 text-sm">Creando…</div>
          )}
        </div>
        <button
          onClick={compartir}
          disabled={!canvas}
          className="mt-4 w-full flex items-center justify-center gap-2 bg-cyan-brand text-ink font-semibold rounded-xl py-3.5 disabled:opacity-40"
        >
          <Share2 size={18} /> Compartir en Instagram o WhatsApp
        </button>
        <button
          onClick={guardar}
          disabled={!canvas}
          className="mt-2 w-full flex items-center justify-center gap-2 bg-white/10 text-white rounded-xl py-3 text-sm disabled:opacity-40"
        >
          <Download size={16} /> Guardar imagen
        </button>
        {aviso && <p className="text-cyan-brand text-xs text-center mt-3">{aviso}</p>}
        <p className="text-white/35 text-[11px] text-center mt-3">
          En Instagram elige "Historia" y etiquétanos: @ce.cedys
        </p>
      </div>
    </div>
  );
}

// Botones al terminar la rutina del día
export function CompartirAlTerminar({ dia, semana, ejercicios, totalEjercicios }) {
  const { usuarioActual, registrosPeso } = useAuth();
  const stats = useEstadisticasAlumno();
  const [abierta, setAbierta] = useState(null); // 'entreno' | 'logro'
  const logro = logroPendiente(stats, usuarioActual?.id);

  const nombreDia = String(dia?.nombre || 'Entrenamiento');
  const titulo = nombreDia.includes(':') ? nombreDia.split(':').slice(1).join(':').trim() : nombreDia;
  const parteDia = nombreDia.includes(':') ? nombreDia.split(':')[0].trim() : null;
  const subtitulo = [semana ? `Semana ${semana.numero}` : null, parteDia, fechaLarga()].filter(Boolean).join(' · ');

  const pesos = (ejercicios || [])
    .map((e) => pesoVigente(e, registrosPeso).valor)
    .filter((v) => typeof v === 'number' && v > 0 && v < 500);
  const pesoMax = pesos.length ? Math.max(...pesos) : null;

  function crearEntreno() {
    const s = stats || { total: 0, esteMes: 0, semanasSeguidas: 0 };
    return tarjetaEntrenamiento({
      nombre: primerNombre(usuarioActual?.nombre),
      titulo,
      subtitulo,
      stats: [
        { valor: totalEjercicios, etiqueta: 'ejercicios' },
        pesoMax
          ? { valor: String(pesoMax).replace('.', ','), unidad: 'kg', etiqueta: 'peso más alto' }
          : { valor: s.total, etiqueta: 'clases en total' },
        { valor: s.esteMes, etiqueta: 'entrenamientos este mes' },
        { valor: s.semanasSeguidas, etiqueta: 'semanas seguidas' },
      ],
    });
  }

  function crearLogro() {
    return tarjetaLogro({
      nombre: primerNombre(usuarioActual?.nombre),
      numero: logro.n,
      unidad: logro.unidad,
      frase: logro.frase,
    });
  }

  return (
    <>
      <button
        onClick={() => setAbierta('entreno')}
        className="mt-4 w-full flex items-center justify-center gap-2 bg-cyan-brand text-ink font-semibold rounded-xl py-3"
      >
        <Share2 size={17} /> Compartir mi entrenamiento
      </button>
      {logro && (
        <button
          onClick={() => setAbierta('logro')}
          className="mt-2 w-full flex items-center justify-center gap-2 bg-amber-300/15 border border-amber-300/40 text-amber-200 font-semibold rounded-xl py-3 text-sm"
        >
          <Trophy size={16} /> ¡Logro nuevo! {logro.n} {logro.unidad}
        </button>
      )}
      {abierta === 'entreno' && (
        <VentanaCompartir
          crear={crearEntreno}
          titulo="Compartir mi entrenamiento"
          nombreArchivo="entrenamiento-cedys.png"
          texto="¡Entrenamiento completado en CED&S! 💪 @ce.cedys"
          onCerrar={() => setAbierta(null)}
        />
      )}
      {abierta === 'logro' && logro && (
        <VentanaCompartir
          crear={crearLogro}
          titulo="Compartir mi logro"
          nombreArchivo="logro-cedys.png"
          texto={`¡${logro.n} ${logro.unidad}! 🏆 @ce.cedys`}
          onCerrar={() => {
            marcarLogroVisto(logro, usuarioActual?.id);
            setAbierta(null);
          }}
        />
      )}
    </>
  );
}

// Tarjeta en la pantalla General cuando el alumno alcanza un logro
export function LogroReciente() {
  const { usuarioActual } = useAuth();
  const stats = useEstadisticasAlumno();
  const [abierta, setAbierta] = useState(false);
  const [oculto, setOculto] = useState(false);
  if (!usuarioActual || usuarioActual.rol !== 'usuario' || oculto) return null;
  const logro = logroPendiente(stats, usuarioActual.id);
  if (!logro) return null;

  function cerrar() {
    marcarLogroVisto(logro, usuarioActual.id);
    setOculto(true);
  }

  return (
    <>
      <div className="relative overflow-hidden bg-gradient-to-br from-amber-300/15 via-cyan-brand/10 to-transparent border border-amber-300/30 rounded-2xl p-4 mb-5">
        <button onClick={cerrar} className="absolute top-2.5 right-2.5 p-1 text-white/35" aria-label="Cerrar">
          <X size={16} />
        </button>
        <p className="text-amber-200 text-[11px] font-semibold tracking-[0.2em] uppercase flex items-center gap-1.5">
          <Trophy size={13} /> Logro desbloqueado
        </p>
        <p className="font-display text-white text-3xl mt-1 leading-tight">
          {logro.n} {logro.unidad}
        </p>
        <p className="text-white/60 text-sm">{logro.frase}</p>
        <button
          onClick={() => setAbierta(true)}
          className="mt-3 w-full flex items-center justify-center gap-2 bg-cyan-brand text-ink font-semibold rounded-xl py-2.5 text-sm"
        >
          <Share2 size={16} /> Compartir mi logro
        </button>
      </div>
      {abierta && (
        <VentanaCompartir
          crear={() =>
            tarjetaLogro({
              nombre: primerNombre(usuarioActual.nombre),
              numero: logro.n,
              unidad: logro.unidad,
              frase: logro.frase,
            })
          }
          titulo="Compartir mi logro"
          nombreArchivo="logro-cedys.png"
          texto={`¡${logro.n} ${logro.unidad}! 🏆 @ce.cedys`}
          onCerrar={() => {
            setAbierta(false);
            cerrar();
          }}
        />
      )}
    </>
  );
}
