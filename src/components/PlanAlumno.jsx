import { useEffect, useState } from 'react';
import { CreditCard, Minus, Plus, Check, AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { fechaVenceDe, formatearPesos, montoPlanDe, hoyLocalISO, sumarDias } from '../lib/ingresos';

// Ficha del plan del alumno: plan actual, fechas, sesiones y en qué clases se usaron.
// El admin además puede corregir las sesiones.

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

function fechaCorta(iso) {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
}

function diaYFecha(iso) {
  const d = new Date(iso + 'T00:00:00');
  return `${DIAS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
}

const ESTADOS = {
  asistio: { texto: 'Asistió', color: 'text-cyan-brand', cuenta: true },
  no_vino: { texto: 'No vino', color: 'text-orange-300', cuenta: true },
  hecha: { texto: 'Realizada', color: 'text-white/60', cuenta: true },
  reservada: { texto: 'Reservada', color: 'text-white/80', cuenta: true },
  tardia: { texto: 'Canceló tarde (cuenta)', color: 'text-red-300', cuenta: true },
  a_tiempo: { texto: 'Canceló a tiempo (no cuenta)', color: 'text-white/35', cuenta: false },
};

function estadoDe(r, hoy) {
  if (r.estado === 'cancelada') return r.penalizada ? 'tardia' : 'a_tiempo';
  if (r.fecha >= hoy) return 'reservada';
  if (r.asistio === true) return 'asistio';
  if (r.asistio === false) return 'no_vino';
  return 'hecha';
}

function Contador({ label, valor, onCambiar }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-white/70 text-sm">{label}</span>
      <div className="flex items-center gap-2">
        <button
          onClick={() => onCambiar(Math.max(0, valor - 1))}
          className="w-8 h-8 rounded-lg bg-white/10 text-white flex items-center justify-center"
          aria-label={`Restar ${label}`}
        >
          <Minus size={15} />
        </button>
        <span className="w-8 text-center text-white font-semibold">{valor}</span>
        <button
          onClick={() => onCambiar(valor + 1)}
          className="w-8 h-8 rounded-lg bg-white/10 text-white flex items-center justify-center"
          aria-label={`Sumar ${label}`}
        >
          <Plus size={15} />
        </button>
      </div>
    </div>
  );
}

export default function PlanAlumno({ usuario }) {
  const { planes, diasRenovacion, horarios, usuarioActual, ajustarSesiones, ajustarEvaluaciones } = useAuth();
  const esAdmin = usuarioActual?.rol === 'head_coach';
  const plan = usuario.plan_id ? planes[usuario.plan_id] : null;
  const inicio = usuario.fecha_ultima_renovacion || null;
  const vence = plan ? fechaVenceDe(usuario, planes, diasRenovacion) : null;
  const hoy = hoyLocalISO();
  const diasRestantes = vence
    ? Math.round((new Date(vence + 'T00:00:00') - new Date(hoy + 'T00:00:00')) / 86400000)
    : null;

  const base = usuario.plan_sesiones_personalizado || plan?.cantidad_sesiones || null;
  const extra = usuario.sesiones_extra || 0;
  const total = base !== null ? base + extra : null;
  const usadas = usuario.sesiones_usadas || 0;
  const restantes = total !== null ? total - usadas : null;

  const [clases, setClases] = useState(null);
  const [verClases, setVerClases] = useState(false);
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [form, setForm] = useState({ usadas, extra });
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState(null);

  const desde = inicio || sumarDias(hoy, -60);

  useEffect(() => {
    let vivo = true;
    supabase
      .from('reservas')
      .select('id, horario_id, fecha, estado, penalizada, asistio, creado_en, es_prueba')
      .eq('usuario_id', usuario.id)
      .gte('fecha', desde)
      .order('fecha')
      .then(({ data }) => {
        if (!vivo) return;
        const lista = (data || [])
          .map((r) => ({ ...r, horario: horarios.find((h) => h.id === r.horario_id) }))
          // El HIIT tiene su propio saldo y las clases de prueba no se descuentan del plan
          .filter((r) => r.horario?.tipo !== 'hiit' && !r.es_prueba);
        setClases(lista);
      });
    return () => {
      vivo = false;
    };
  }, [usuario.id, desde, usuario.sesiones_usadas, horarios.length]);

  useEffect(() => {
    setForm({ usadas, extra });
  }, [usadas, extra]);

  const conEstado = (clases || []).map((r) => ({ ...r, est: estadoDe(r, hoy) }));
  const cuentan = conEstado.filter((r) => ESTADOS[r.est].cuenta);
  const segunClases = cuentan.length;
  // Reservas hechas antes de la renovación: con el sistema anterior quedaban contadas en el plan pasado
  const antesDeRenovar = inicio
    ? cuentan.filter((r) => r.creado_en && r.creado_en.slice(0, 10) < inicio).length
    : 0;
  const cuadra = clases !== null && segunClases === usadas;

  async function guardar(valores) {
    setGuardando(true);
    const r = await ajustarSesiones(usuario.id, valores);
    setGuardando(false);
    setMensaje(r);
    if (r.ok) {
      setCorrigiendo(false);
      setTimeout(() => setMensaje(null), 2500);
    }
  }

  if (!plan) {
    return (
      <div className="bg-white/[0.04] border border-white/10 rounded-2xl p-4 mb-4">
        <p className="text-white/40 text-xs uppercase tracking-wide mb-2 flex items-center gap-1.5">
          <CreditCard size={13} /> Plan
        </p>
        <p className="text-white/60 text-sm">
          No tiene plan asignado. Asígnalo en Usuarios → menú del alumno → "Plan y pagos".
        </p>
      </div>
    );
  }

  const vencido = diasRestantes !== null && diasRestantes <= 0;
  const pct = total ? Math.min(100, Math.round((usadas / total) * 100)) : 0;
  const evals = usuario.evaluaciones_saldo || 0;

  return (
    <div className="bg-white/[0.04] border border-white/10 rounded-2xl p-4 mb-4">
      {(evals > 0 || esAdmin) && (
        <div className="flex items-center justify-between gap-2 bg-cyan-brand/[0.07] border border-cyan-brand/20 rounded-xl px-3 py-2 mb-3">
          <p className="text-white/80 text-xs">
            🎁 Evaluaciones de bioimpedancia de regalo: <span className="text-white font-semibold">{evals}</span>
          </p>
          {esAdmin && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => ajustarEvaluaciones(usuario.id, evals - 1)}
                disabled={evals <= 0}
                className="w-7 h-7 rounded-lg bg-white/10 text-white text-sm disabled:opacity-30"
                aria-label="Quitar una evaluación"
              >
                −
              </button>
              <button
                onClick={() => ajustarEvaluaciones(usuario.id, evals + 1)}
                className="w-7 h-7 rounded-lg bg-white/10 text-white text-sm"
                aria-label="Agregar una evaluación"
              >
                +
              </button>
            </div>
          )}
        </div>
      )}
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <p className="text-white/40 text-xs uppercase tracking-wide flex items-center gap-1.5">
            <CreditCard size={13} /> Plan actual
          </p>
          <p className="text-white font-semibold text-lg leading-tight mt-1">{plan.nombre}</p>
          <p className="text-white/45 text-xs">{formatearPesos(montoPlanDe(usuario, planes))}</p>
        </div>
        <span
          className={`text-[11px] font-semibold rounded-full px-2.5 py-1 shrink-0 ${
            vencido
              ? 'bg-red-500/15 text-red-300'
              : diasRestantes !== null && diasRestantes <= 5
              ? 'bg-orange-400/15 text-orange-300'
              : 'bg-cyan-brand/15 text-cyan-brand'
          }`}
        >
          {diasRestantes === null
            ? 'Sin fecha'
            : vencido
            ? `Vencido hace ${-diasRestantes} día${diasRestantes === -1 ? '' : 's'}`
            : diasRestantes === 1
            ? 'Queda 1 día'
            : `Quedan ${diasRestantes} días`}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 mb-3">
        <div className="bg-black/25 rounded-xl px-3 py-2">
          <p className="text-white/40 text-[11px]">Inició</p>
          <p className="text-white text-sm font-medium">{fechaCorta(inicio)}</p>
        </div>
        <div className="bg-black/25 rounded-xl px-3 py-2">
          <p className="text-white/40 text-[11px]">Vence</p>
          <p className="text-white text-sm font-medium">{fechaCorta(vence)}</p>
        </div>
      </div>

      <div className="bg-black/25 rounded-xl px-3 py-3">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-white/40 text-[11px]">Sesiones usadas</p>
            <p className="text-white text-2xl font-semibold leading-none mt-1">
              {usadas}
              <span className="text-white/40 text-base font-normal"> / {total ?? '∞'}</span>
            </p>
          </div>
          <p className="text-white/70 text-sm text-right">
            {total === null ? 'Sin límite' : restantes > 0 ? `Le quedan ${restantes}` : 'Sin sesiones'}
            {extra > 0 && <span className="block text-white/40 text-[11px]">incluye {extra} extra</span>}
          </p>
        </div>
        {total !== null && (
          <div className="h-1.5 rounded-full bg-white/10 mt-2.5 overflow-hidden">
            <div
              className={`h-full rounded-full ${restantes <= 0 ? 'bg-red-400' : 'bg-cyan-brand'}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>

      {/* Comparación del contador con las clases del período */}
      {clases !== null && (
        <div
          className={`mt-3 rounded-xl px-3 py-2.5 text-xs ${
            cuadra ? 'bg-cyan-brand/[0.07] text-cyan-brand' : 'bg-orange-400/10 text-orange-200'
          }`}
        >
          {cuadra ? (
            <p className="flex items-center gap-1.5">
              <Check size={14} /> El contador coincide con sus {segunClases} clases de este período.
            </p>
          ) : (
            <>
              <p className="flex items-start gap-1.5">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                <span>
                  Según sus clases desde que inició el plan deberían ser <b>{segunClases}</b> sesiones usadas,
                  pero el contador dice <b>{usadas}</b> ({usadas > segunClases ? 'sobran' : 'faltan'}{' '}
                  {Math.abs(usadas - segunClases)}).
                  {antesDeRenovar > 0 &&
                    ` Ojo: ${antesDeRenovar} de esas clases las reservó antes de renovar, y pudieron quedar descontadas del plan anterior.`}
                </span>
              </p>
              {esAdmin && (
                <button
                  onClick={() => guardar({ usadas: segunClases, extra })}
                  disabled={guardando}
                  className="mt-2 w-full bg-orange-300 text-ink font-semibold rounded-lg py-2 disabled:opacity-50"
                >
                  Dejarlo en {segunClases} usadas
                </button>
              )}
            </>
          )}
        </div>
      )}

      <button
        onClick={() => setVerClases(!verClases)}
        className="flex items-center gap-1 text-cyan-brand text-xs font-semibold mt-3"
      >
        {verClases ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        {verClases ? 'Ocultar clases' : `Ver clases de este período (${conEstado.length})`}
      </button>
      {verClases && (
        <div className="mt-2 flex flex-col divide-y divide-white/[0.06] border border-white/10 rounded-xl overflow-hidden">
          {conEstado.length === 0 && <p className="text-white/40 text-sm px-3 py-3">Sin clases en este período.</p>}
          {conEstado.map((r, i) => {
            const e = ESTADOS[r.est];
            const n = cuentan.indexOf(r) + 1;
            return (
              <div key={r.id || i} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-6 text-white/30 text-xs text-right">{e.cuenta ? n : ''}</span>
                <span className="flex-1 text-white/85">
                  {diaYFecha(r.fecha)} · {r.horario?.hora?.slice(0, 5) || '—'}
                </span>
                <span className={`text-[11px] ${e.color}`}>{e.texto}</span>
              </div>
            );
          })}
        </div>
      )}

      {esAdmin && (
        <div className="mt-3">
          {!corrigiendo ? (
            <button
              onClick={() => {
                setForm({ usadas, extra });
                setCorrigiendo(true);
              }}
              className="w-full border border-white/15 text-white/80 rounded-lg py-2 text-sm"
            >
              Corregir sesiones
            </button>
          ) : (
            <div className="border border-white/15 rounded-xl p-3 flex flex-col gap-3">
              <Contador label="Sesiones usadas" valor={form.usadas} onCambiar={(v) => setForm({ ...form, usadas: v })} />
              <Contador
                label="Sesiones extra (regaladas)"
                valor={form.extra}
                onCambiar={(v) => setForm({ ...form, extra: v })}
              />
              {total !== null && (
                <p className="text-white/45 text-xs">
                  Le quedarían {(base || 0) + form.extra - form.usadas} sesiones.
                </p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => guardar(form)}
                  disabled={guardando}
                  className="flex-1 bg-cyan-brand text-ink font-semibold rounded-lg py-2 text-sm disabled:opacity-50"
                >
                  {guardando ? 'Guardando…' : 'Guardar'}
                </button>
                <button
                  onClick={() => setCorrigiendo(false)}
                  className="flex-1 bg-white/10 text-white rounded-lg py-2 text-sm"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {mensaje && (
        <p className={`text-xs mt-2 ${mensaje.ok ? 'text-cyan-brand' : 'text-red-400'}`}>{mensaje.mensaje}</p>
      )}
    </div>
  );
}
