import { useEffect, useMemo, useState } from 'react';
import { MessageCircle, Check, ChevronDown, ChevronUp, X, SkipForward } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { numeroWhatsapp } from '../lib/seguimiento';
import { alumnosActivos } from './Cumpleanos';

// Saludos de Navidad y Año Nuevo para todos los alumnos activos, por WhatsApp,
// con el primer nombre de cada uno. Aparecen solos en "General" (solo admin) en sus fechas.

const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0] || '';

export const FIESTAS = {
  navidad: {
    titulo: 'Saludo de Navidad',
    emoji: '🎄',
    // Visible del 24 al 25 de diciembre
    activa: (d) => d.getMonth() === 11 && (d.getDate() === 24 || d.getDate() === 25),
    campana: (d) => `navidad-${d.getFullYear()}`,
    mensaje: (nombre) => `🎄✨ ¡¡FELIZ NAVIDAD, ${nombre}!! ✨🎄
🎅 En esta fecha tan especial, todo el equipo de CED&S quiere desearte una Navidad llena de amor, paz y alegría junto a las personas que más quieres ❤️🎁
🙌 Gracias por confiar en nosotros y por cada entrenamiento compartido este año. Verte esforzarte, avanzar y superarte ha sido nuestro mejor regalo 💪🔥
🍽️ Disfruta, comparte y date permiso para celebrar… ¡que en enero lo quemamos juntos! 😉🏋️
Que la magia de esta Navidad llene tu hogar de momentos inolvidables 🌟🕯️
¡Felices fiestas! 🎄🎶
Con cariño,
Equipo CED&S 💙`,
  },
  anonuevo: {
    titulo: 'Saludo de Año Nuevo',
    emoji: '🎆',
    // Visible el 31 de diciembre y el 1 de enero
    activa: (d) => (d.getMonth() === 11 && d.getDate() === 31) || (d.getMonth() === 0 && d.getDate() === 1),
    anioNuevo: (d) => (d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear()),
    campana: (d) => `anonuevo-${FIESTAS.anonuevo.anioNuevo(d)}`,
    mensaje: (nombre, d = new Date()) => {
      const anio = FIESTAS.anonuevo.anioNuevo(d);
      return `🎆🥂 ¡¡FELIZ AÑO NUEVO, ${nombre}!! 🥂🎆
✨ Se termina un año lleno de esfuerzo, sudor y logros, y queremos agradecerte por ser parte de la familia CED&S 💙🙌
🏆 Todo lo que conseguiste este año es fruto de tu constancia y tus ganas. ¡Estamos muy orgullosos de ti! 💪🔥
🚀 Que este ${anio} llegue cargado de salud, energía, nuevas metas y muchos logros más. Nosotros estaremos aquí para acompañarte en cada paso 🎯🌟
🎉 ¡A celebrar en grande y a empezar el año con todo! 🍾🎊
¡Feliz ${anio}!
Con cariño,
Equipo CED&S 💙`;
    },
  },
};

// Fiesta activa hoy (o la que se pida con ?fiesta=navidad / ?fiesta=anonuevo para revisarla antes)
function fiestaDeHoy() {
  let forzada = null;
  try {
    forzada = new URLSearchParams(window.location.search).get('fiesta');
  } catch (e) {}
  if (forzada && FIESTAS[forzada]) return forzada;
  const hoy = new Date();
  return Object.keys(FIESTAS).find((k) => FIESTAS[k].activa(hoy)) || null;
}

export default function MensajesFiestas() {
  const { usuarios, planes, diasRenovacion, usuarioActual } = useAuth();
  const clave = fiestaDeHoy();
  const fiesta = clave ? FIESTAS[clave] : null;
  const campana = fiesta ? fiesta.campana(new Date()) : null;

  const alumnos = useMemo(
    () =>
      alumnosActivos(usuarios, planes, diasRenovacion).sort((a, b) =>
        (a.nombre || '').localeCompare(b.nombre || '')
      ),
    [usuarios, planes, diasRenovacion]
  );
  const conTelefono = alumnos.filter((u) => numeroWhatsapp(u.telefono));
  const sinTelefono = alumnos.length - conTelefono.length;

  const [enviados, setEnviados] = useState(null);
  const [verMensaje, setVerMensaje] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [saltados, setSaltados] = useState(new Set());

  useEffect(() => {
    if (!campana) return;
    supabase
      .from('mensajes_temporada')
      .select('usuario_id')
      .eq('campana', campana)
      .then(({ data }) => setEnviados(new Set((data || []).map((x) => x.usuario_id))));
  }, [campana]);

  if (!fiesta || usuarioActual?.rol !== 'head_coach' || enviados === null) return null;

  const pendientes = conTelefono.filter((u) => !enviados.has(u.id) && !saltados.has(u.id));
  const listos = conTelefono.filter((u) => enviados.has(u.id)).length;
  const actual = pendientes[0];
  const ejemplo = fiesta.mensaje(primerNombre(usuarioActual?.nombre) || 'Nombre');

  async function marcarEnviado(u) {
    setEnviados((prev) => new Set([...prev, u.id]));
    await supabase.from('mensajes_temporada').upsert(
      { campana, usuario_id: u.id, enviado_por: usuarioActual?.nombre || null },
      { onConflict: 'campana,usuario_id' }
    );
  }

  const terminado = listos >= conTelefono.length && conTelefono.length > 0;

  return (
    <>
      <div className="relative overflow-hidden bg-gradient-to-br from-emerald-400/15 via-cyan-brand/10 to-transparent border border-emerald-300/25 rounded-2xl p-5 mb-5">
        <p className="text-3xl mb-1">{fiesta.emoji}</p>
        <p className="text-white text-lg font-semibold">{fiesta.titulo}</p>
        <p className="text-white/60 text-sm mt-0.5">
          {terminado
            ? `¡Listo! Se saludó a los ${listos} alumnos activos 🙌`
            : `Mándalo a los ${conTelefono.length} alumnos activos por WhatsApp, cada uno con su nombre.`}
        </p>

        <div className="mt-3 h-2 rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full bg-[#25D366] transition-all"
            style={{ width: `${conTelefono.length ? (listos / conTelefono.length) * 100 : 0}%` }}
          />
        </div>
        <p className="text-white/45 text-xs mt-1.5">
          Enviados {listos} de {conTelefono.length}
          {sinTelefono > 0 ? ` · ${sinTelefono} sin teléfono` : ''}
        </p>

        <button
          onClick={() => setVerMensaje(!verMensaje)}
          className="flex items-center gap-1 text-cyan-brand text-xs font-semibold mt-3"
        >
          {verMensaje ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          {verMensaje ? 'Ocultar mensaje' : 'Leer el mensaje'}
        </button>
        {verMensaje && (
          <p className="mt-2 whitespace-pre-line text-white/80 text-sm bg-black/30 border border-white/10 rounded-xl p-3">
            {ejemplo}
          </p>
        )}

        {!terminado && (
          <button
            onClick={() => setEnviando(true)}
            className="mt-4 w-full flex items-center justify-center gap-2 bg-[#25D366] text-white font-semibold rounded-xl py-3"
          >
            <MessageCircle size={18} /> {listos > 0 ? 'Seguir enviando' : 'Enviar a todos'}
          </button>
        )}
      </div>

      {enviando && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-end sm:items-center justify-center">
          <div className="bg-[#111] w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/10 p-5">
            <div className="flex items-center justify-between">
              <p className="text-white font-semibold">
                {fiesta.emoji} {fiesta.titulo}
              </p>
              <button onClick={() => setEnviando(false)} className="p-1 text-white/50" aria-label="Cerrar">
                <X size={18} />
              </button>
            </div>
            <p className="text-white/45 text-xs mt-1">
              Enviados {listos} de {conTelefono.length}
            </p>

            {actual ? (
              <div className="mt-5 text-center">
                <p className="text-white/50 text-sm">Ahora le toca a</p>
                <p className="font-display uppercase text-3xl text-white mt-1">{actual.nombre}</p>
                <a
                  href={`https://wa.me/${numeroWhatsapp(actual.telefono)}?text=${encodeURIComponent(
                    fiesta.mensaje(primerNombre(actual.nombre))
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => marcarEnviado(actual)}
                  className="mt-5 w-full flex items-center justify-center gap-2 bg-[#25D366] text-white font-semibold rounded-xl py-3.5"
                >
                  <MessageCircle size={18} /> Enviar a {primerNombre(actual.nombre)}
                </a>
                <button
                  onClick={() => setSaltados((prev) => new Set([...prev, actual.id]))}
                  className="mt-2 flex items-center justify-center gap-1 w-full text-white/45 text-sm py-2"
                >
                  <SkipForward size={14} /> Saltar por ahora
                </button>
                <p className="text-white/35 text-[11px] mt-3">
                  Se abre WhatsApp con el mensaje listo: solo aprieta enviar ➤ y vuelve a la app para el
                  siguiente.
                </p>
              </div>
            ) : (
              <div className="mt-6 text-center">
                <p className="text-4xl">🙌</p>
                <p className="text-white font-semibold mt-2">
                  {saltados.size > 0 && listos < conTelefono.length
                    ? `Quedan ${conTelefono.length - listos} que saltaste`
                    : '¡Saludaste a todos!'}
                </p>
                {saltados.size > 0 && listos < conTelefono.length && (
                  <button
                    onClick={() => setSaltados(new Set())}
                    className="mt-3 bg-white/10 text-white rounded-xl px-4 py-2 text-sm"
                  >
                    Volver a los que salté
                  </button>
                )}
              </div>
            )}

            <div className="mt-5 flex flex-col gap-1 max-h-48 overflow-y-auto">
              {conTelefono.map((u) => (
                <div key={u.id} className="flex items-center justify-between text-sm py-1 border-b border-white/5">
                  <span className={enviados.has(u.id) ? 'text-white/40' : 'text-white/80'}>{u.nombre}</span>
                  {enviados.has(u.id) ? (
                    <Check size={14} className="text-[#25D366]" />
                  ) : saltados.has(u.id) ? (
                    <span className="text-white/30 text-[11px]">saltado</span>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
