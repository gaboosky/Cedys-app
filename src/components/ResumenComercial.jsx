import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TrendingUp, ChevronRight, Check } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { formatearPesos, mesActualKey, nombreMes } from '../lib/ingresos';

// Tarjeta del Dashboard: ventas y comisión del mes de cada persona comercial
export default function ResumenComercial() {
  const navigate = useNavigate();
  const { usuarios, pagos } = useAuth();
  const mes = mesActualKey();
  const comerciales = usuarios.filter((u) => u.rol === 'comercial');
  const [pagadas, setPagadas] = useState({});

  useEffect(() => {
    if (!comerciales.length) return;
    supabase
      .from('comisiones_pagadas')
      .select('vendedor_id, monto')
      .eq('mes', mes)
      .then(({ data }) => setPagadas(Object.fromEntries((data || []).map((p) => [p.vendedor_id, p]))));
  }, [comerciales.length, mes]);

  if (!comerciales.length) return null;

  const filas = comerciales.map((c) => {
    const ventas = (pagos || []).filter(
      (p) => p.vendedor_id === c.id && p.comision_monto != null && (p.fecha || '').startsWith(mes)
    );
    return {
      c,
      nuevas: ventas.filter((p) => p.comision_tipo === 'nueva').length,
      renov: ventas.filter((p) => p.comision_tipo === 'renovacion').length,
      vendido: ventas.reduce((s, p) => s + (Number(p.monto) || 0), 0),
      comision: ventas.reduce((s, p) => s + (Number(p.comision_monto) || 0), 0),
    };
  });

  return (
    <button
      onClick={() => navigate('/comercial')}
      className="w-full text-left bg-white/[0.04] border border-white/10 rounded-2xl p-4 mb-5"
    >
      <div className="flex items-center justify-between mb-2">
        <p className="text-white font-semibold flex items-center gap-2">
          <TrendingUp size={16} className="text-cyan-brand" /> Comercial · {nombreMes(mes, { conAnio: false }).toLowerCase()}
        </p>
        <ChevronRight size={16} className="text-white/40" />
      </div>
      <div className="flex flex-col gap-2">
        {filas.map((f) => (
          <div key={f.c.id} className="bg-black/25 rounded-xl px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-white text-sm font-medium">{f.c.nombre}</p>
              <p className="text-cyan-brand font-semibold">{formatearPesos(f.comision)}</p>
            </div>
            <p className="text-white/45 text-xs mt-0.5">
              {f.nuevas} venta{f.nuevas === 1 ? '' : 's'} nueva{f.nuevas === 1 ? '' : 's'} · {f.renov} renovaci
              {f.renov === 1 ? 'ón' : 'ones'} · {formatearPesos(f.vendido)} vendido
            </p>
            <p className={`text-[11px] mt-1 flex items-center gap-1 ${pagadas[f.c.id] ? 'text-cyan-brand' : 'text-white/40'}`}>
              {pagadas[f.c.id] ? (
                <>
                  <Check size={12} /> Comisión pagada
                </>
              ) : (
                'Comisión por pagar'
              )}
            </p>
          </div>
        ))}
      </div>
    </button>
  );
}
