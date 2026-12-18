import { useEffect, useRef, useState } from 'react';
import { Share2, Download, X, Trophy, ImagePlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { hoyLocalISO } from '../lib/ingresos';
import { pesoVigente, historialEjercicio, normalizarEjercicio } from '../lib/cargas';
import {
  crearTarjeta,
  FONDOS,
  PLANTILLAS_ENTRENO,
  BLOQUES,
  FRASES_LIBRES,
  compartirImagen,
  descargarImagen,
  estadisticasDe,
  fechaLarga,
  HITOS_CLASES,
  HITOS_SEMANAS,
} from '../lib/tarjetaCompartir';

const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0] || '';

// "Sentadilla (barra/mancuernas/libre)" → "Sentadilla"
const nombreCorto = (n) => String(n || '').split(/[(/]/)[0].trim() || String(n || '');

function tiempoDesde(iso) {
  const dias = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 86400000));
  if (dias < 14) return `${dias} día${dias === 1 ? '' : 's'}`;
  if (dias < 60) return `${Math.round(dias / 7)} semanas`;
  return `${Math.round(dias / 30)} meses`;
}

// El ejercicio donde más ha subido el peso desde que empezó a registrarlo
export function mejorProgreso(registros, usuarioId) {
  const grupos = {};
  for (const r of registros || []) {
    if (String(r.usuario_id) !== String(usuarioId)) continue;
    const v = Number(r.peso);
    if (!Number.isFinite(v) || v <= 0 || v > 400) continue;
    const k = normalizarEjercicio(nombreCorto(r.ejercicio));
    (grupos[k] = grupos[k] || []).push(r);
  }
  let mejor = null;
  for (const lista of Object.values(grupos)) {
    lista.sort((a, b) => (a.creado_en || '').localeCompare(b.creado_en || ''));
    const ant = Number(lista[0].peso_anterior);
    const desde = Number.isFinite(ant) && ant > 0 && ant <= 400 ? ant : Number(lista[0].peso);
    const hasta = Number(lista[lista.length - 1].peso);
    if (!(desde > 0) || hasta <= desde) continue;
    const pct = Math.round(((hasta - desde) / desde) * 100);
    if (pct > 300) continue; // probablemente un error de tipeo
    const puntos = [desde, ...lista.map((r) => Number(r.peso))].filter((v, i, a) => i === 0 || v !== a[i - 1]);
    if (!mejor || pct > mejor.pct)
      mejor = {
        ejercicio: nombreCorto(lista[lista.length - 1].ejercicio),
        desde,
        hasta,
        pct,
        puntos,
        tiempo: tiempoDesde(lista[0].creado_en),
      };
  }
  return mejor;
}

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

// Ventana con la vista previa: se elige plantilla y fondo (incluida una foto propia) y se comparte
export function VentanaCompartir({ plantillas, datos, nombreArchivo, texto, titulo, onCerrar }) {
  const [plantilla, setPlantilla] = useState(plantillas[0].id);
  const [fondo, setFondo] = useState('oscuro');
  const [invitar, setInvitar] = useState(false);
  const [foto, setFoto] = useState(null);
  const [canvas, setCanvas] = useState(null);
  const [vista, setVista] = useState(null);
  const [aviso, setAviso] = useState(null);
  const inputFoto = useRef(null);

  // "Arma la tuya": qué bloques lleva, su título y su frase
  const disponible = (id) =>
    (id !== 'progreso' || datos.progreso) &&
    (id !== 'record' || datos.record) &&
    (id !== 'logro' || datos.logro) &&
    (id !== 'rutina' || (datos.rutina || []).length);
  const bloquesDisponibles = BLOQUES.filter((b) => disponible(b.id));
  const [bloques, setBloques] = useState(() =>
    ['titulo', datos.progreso ? 'progreso' : datos.record ? 'record' : 'frase', 'numeros', 'nombre'].filter(disponible)
  );
  const [tituloLibre, setTituloLibre] = useState('');
  const [fraseLibre, setFraseLibre] = useState(FRASES_LIBRES[0]);
  const [escribiendoFrase, setEscribiendoFrase] = useState(false);
  const alternarBloque = (id) =>
    setBloques((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  useEffect(() => {
    let vivo = true;
    setCanvas(null);
    const t = setTimeout(() => {
      crearTarjeta({
        plantilla,
        fondo,
        foto,
        datos: { ...datos, bloques, tituloLibre, fraseLibre },
        invitar,
      }).then((c) => {
        if (!vivo) return;
        setCanvas(c);
        setVista(c.toDataURL('image/jpeg', 0.85));
      });
    }, plantilla === 'personalizada' ? 350 : 0);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [plantilla, fondo, foto, bloques.join(','), tituloLibre, fraseLibre, invitar]);

  function elegirFoto(e) {
    const archivo = e.target.files?.[0];
    if (!archivo) return;
    const lector = new FileReader();
    lector.onload = () => {
      setFoto(lector.result);
      setFondo('foto');
    };
    lector.readAsDataURL(archivo);
    e.target.value = '';
  }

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

  const chip = (activo) =>
    `shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border ${
      activo ? 'bg-cyan-brand text-ink border-cyan-brand' : 'bg-white/[0.06] text-white/70 border-white/10'
    }`;

  return (
    <div className="fixed inset-0 z-[70] bg-black/85 flex items-end sm:items-center justify-center">
      <div className="bg-[#111] w-full sm:max-w-md max-h-[94vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/10 p-5">
        <div className="flex items-center justify-between mb-3">
          <p className="text-white font-semibold">{titulo}</p>
          <button onClick={onCerrar} className="p-1 text-white/50" aria-label="Cerrar">
            <X size={20} />
          </button>
        </div>

        {plantillas.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-2 -mx-5 px-5">
            {plantillas.map((p) => (
              <button key={p.id} onClick={() => setPlantilla(p.id)} className={chip(plantilla === p.id)}>
                {p.nombre}
              </button>
            ))}
          </div>
        )}

        <div className="relative mx-auto w-[58%] aspect-[9/16] rounded-2xl overflow-hidden bg-black/40 border border-white/10 mt-1">
          {vista && <img src={vista} alt="Vista previa de la tarjeta" className="w-full h-full object-cover" />}
          {!canvas && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/30">
              <div className="w-7 h-7 border-2 border-cyan-brand/30 border-t-cyan-brand rounded-full animate-spin" />
            </div>
          )}
        </div>

        {plantilla === 'personalizada' && (
          <div className="mt-3 text-left">
            <p className="text-white/40 text-[11px] mb-1.5">¿Qué quieres mostrar? Toca para agregar o quitar</p>
            <div className="flex flex-wrap gap-2">
              {bloquesDisponibles.map((b) => (
                <button key={b.id} onClick={() => alternarBloque(b.id)} className={chip(bloques.includes(b.id))}>
                  {bloques.includes(b.id) ? '✓ ' : '+ '}
                  {b.nombre}
                </button>
              ))}
            </div>
            {bloques.includes('titulo') && (
              <>
                <p className="text-white/40 text-[11px] mt-3 mb-1.5">Título</p>
                <input
                  value={tituloLibre}
                  onChange={(e) => setTituloLibre(e.target.value.slice(0, 40))}
                  placeholder={datos.titulo || 'Ej: Día de pierna'}
                  className="w-full bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-white text-sm"
                />
              </>
            )}
            {bloques.includes('frase') && (
              <>
                <p className="text-white/40 text-[11px] mt-3 mb-1.5">Frase</p>
                <div className="flex flex-wrap gap-2">
                  {FRASES_LIBRES.map((f) => (
                    <button
                      key={f}
                      onClick={() => {
                        setFraseLibre(f);
                        setEscribiendoFrase(false);
                      }}
                      className={chip(!escribiendoFrase && fraseLibre === f)}
                    >
                      {f}
                    </button>
                  ))}
                  <button onClick={() => setEscribiendoFrase(true)} className={chip(escribiendoFrase)}>
                    ✏️ Escribir la mía
                  </button>
                </div>
                {escribiendoFrase && (
                  <input
                    autoFocus
                    onChange={(e) => setFraseLibre(e.target.value.slice(0, 50))}
                    placeholder="Escribe tu frase"
                    className="mt-2 w-full bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-white text-sm"
                  />
                )}
              </>
            )}
          </div>
        )}

        <p className="text-white/40 text-[11px] mt-3 mb-1.5">Fondo</p>
        <div className="flex gap-2 overflow-x-auto pb-1 -mx-5 px-5">
          {FONDOS.map((f) =>
            f.id === 'foto' ? (
              <button key={f.id} onClick={() => inputFoto.current?.click()} className={`${chip(fondo === 'foto')} flex items-center gap-1.5`}>
                <ImagePlus size={14} /> {foto ? 'Cambiar foto' : 'Mi foto'}
              </button>
            ) : (
              <button key={f.id} onClick={() => setFondo(f.id)} className={chip(fondo === f.id)}>
                {f.nombre}
              </button>
            )
          )}
        </div>
        <input ref={inputFoto} type="file" accept="image/*" className="hidden" onChange={elegirFoto} />

        <button
          onClick={() => setInvitar(!invitar)}
          className="mt-3 w-full flex items-center justify-between gap-3 bg-white/[0.04] border border-white/10 rounded-xl px-3.5 py-2.5 text-left"
        >
          <span>
            <span className="block text-white text-sm font-medium">Invitar a mis amigos</span>
            <span className="block text-white/45 text-[11px]">Agrega "Ven a probar como lo hice yo" a tu historia</span>
          </span>
          <span className={`w-11 h-6 rounded-full p-0.5 shrink-0 transition-colors ${invitar ? 'bg-cyan-brand' : 'bg-white/15'}`}>
            <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${invitar ? 'translate-x-5' : ''}`} />
          </span>
        </button>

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

  const esMetodo = (e) => /\(m[ée]todo\)/i.test(e?.ejercicio || '');
  const lista = (ejercicios || []).filter((e) => !esMetodo(e));
  const conPeso = lista
    .map((e) => ({ e, valor: pesoVigente(e, registrosPeso).valor }))
    .filter((x) => typeof x.valor === 'number' && x.valor > 0 && x.valor < 500);
  const pesoMax = conPeso.length ? Math.max(...conPeso.map((x) => x.valor)) : null;

  // Récord: el ejercicio donde más subió el peso en los últimos 7 días; si no, el más pesado
  let record = null;
  for (const x of conPeso) {
    const hist = historialEjercicio(registrosPeso || [], usuarioActual?.id, x.e.ejercicio);
    if (hist.length >= 2 && Number(hist[0].peso) > Number(hist[1].peso)) {
      const reciente = Date.now() - new Date(hist[0].creado_en).getTime() < 7 * 86400000;
      const pct = Math.round(((Number(hist[0].peso) - Number(hist[1].peso)) / Number(hist[1].peso)) * 100);
      if (reciente && (!record || pct > record.pct))
        record = { ejercicio: x.e.ejercicio, peso: Number(hist[0].peso), anterior: Number(hist[1].peso), pct, subio: `+${pct}%` };
    }
  }
  if (!record && conPeso.length) {
    const top = conPeso.reduce((a, b) => (b.valor > a.valor ? b : a));
    record = { ejercicio: top.e.ejercicio, peso: top.valor };
  }

  const rutina = lista.map((e) => {
    const p = pesoVigente(e, registrosPeso).valor;
    const reps = [e.series, e.repeticiones].filter((v) => v && String(v).trim() !== '-').join('×');
    return { nombre: e.ejercicio, detalle: p ? `${String(p).replace('.', ',')} kg` : reps };
  });

  const s = stats || { total: 0, esteMes: 0, semanasSeguidas: 0, fechasMes: [] };
  const progreso = mejorProgreso(registrosPeso, usuarioActual?.id);
  const plantillas = PLANTILLAS_ENTRENO.filter((p) => p.id !== 'progreso' || progreso);
  const datosEntreno = {
    progreso,
    logro: logro ? { n: logro.n, unidad: logro.unidad } : null,
    mesAnterior: s.mesAnterior,
    nombre: primerNombre(usuarioActual?.nombre),
    titulo,
    subtitulo,
    totalEjercicios,
    record,
    rutina,
    fechasMes: s.fechasMes || [],
    esteMes: s.esteMes,
    semanasSeguidas: s.semanasSeguidas,
    frase: Math.floor(Math.random() * 5),
    stats: [
      { valor: totalEjercicios, etiqueta: 'ejercicios' },
      pesoMax
        ? { valor: String(pesoMax).replace('.', ','), unidad: 'kg', etiqueta: 'peso más alto' }
        : { valor: s.total, etiqueta: 'clases en total' },
      { valor: s.esteMes, etiqueta: 'entrenamientos este mes' },
      { valor: s.semanasSeguidas, etiqueta: 'semanas seguidas' },
    ],
  };
  const datosLogro = logro && {
    nombre: primerNombre(usuarioActual?.nombre),
    numero: logro.n,
    unidad: logro.unidad,
    frase: logro.frase,
  };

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
          plantillas={plantillas}
          datos={datosEntreno}
          titulo="Compartir mi entrenamiento"
          nombreArchivo="entrenamiento-cedys.png"
          texto="¡Entrenamiento completado en CED&S! 💪 @ce.cedys"
          onCerrar={() => setAbierta(null)}
        />
      )}
      {abierta === 'logro' && logro && (
        <VentanaCompartir
          plantillas={[{ id: 'logro', nombre: 'Logro' }]}
          datos={datosLogro}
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
          plantillas={[{ id: 'logro', nombre: 'Logro' }]}
          datos={{
            nombre: primerNombre(usuarioActual.nombre),
            numero: logro.n,
            unidad: logro.unidad,
            frase: logro.frase,
          }}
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
