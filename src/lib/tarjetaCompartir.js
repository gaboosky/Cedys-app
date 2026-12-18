// Tarjetas para compartir en historias de Instagram / WhatsApp (imagen 1080x1920).
// Se dibujan en el teléfono con canvas, con la marca CED&S.
// Hay varias plantillas (resumen, récord, mi mes, mi rutina, frase, logro) y varios fondos.
import { LOGO_CEDS_WORDMARK } from '../assets/logoWordmark';

const W = 1080;
const H = 1920;
const CYAN = '#03CDE6';
const INK = '#0A0A0A';
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGO = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

export function fechaLarga(d = new Date()) {
  const dia = DIAS[d.getDay()];
  return `${dia.charAt(0).toUpperCase() + dia.slice(1)} ${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`;
}

function cargarImagen(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function prepararFuentes() {
  try {
    await Promise.all([
      document.fonts.load('700 120px "Oswald"'),
      document.fonts.load('600 40px "Inter"'),
      document.fonts.load('400 40px "Inter"'),
    ]);
  } catch (e) {
    /* si no cargan, se usa la letra del sistema */
  }
}

function espaciado(ctx, px) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

function rectRedondo(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Achica la letra hasta que el texto entre en el ancho (máximo "maxLineas" líneas).
// Con "arriba" se ubica por el borde superior del texto (si no, "y" es la línea base de la primera línea).
function textoAjustado(ctx, texto, { x, y, arriba, ancho, tamano, minimo = 70, fuente = 'Oswald', peso = 700, alto = 1.02, maxLineas = 2 }) {
  const palabras = String(texto).split(/\s+/).filter(Boolean);
  for (let t = tamano; t >= minimo; t -= 6) {
    ctx.font = `${peso} ${t}px "${fuente}", sans-serif`;
    const lineas = [];
    let actual = '';
    for (const p of palabras) {
      const prueba = actual ? `${actual} ${p}` : p;
      if (ctx.measureText(prueba).width <= ancho) actual = prueba;
      else {
        if (actual) lineas.push(actual);
        actual = p;
      }
    }
    if (actual) lineas.push(actual);
    const caben = lineas.length <= maxLineas && lineas.every((l) => ctx.measureText(l).width <= ancho);
    if (caben || t - 6 < minimo) {
      const base = arriba !== undefined ? arriba + t * 0.8 : y;
      const usadas = lineas.slice(0, maxLineas);
      usadas.forEach((l, i) => ctx.fillText(l, x, base + i * t * alto));
      return base + (usadas.length - 1) * t * alto + t * 0.22;
    }
  }
  return y;
}

// ---------- Fondos ----------
export const FONDOS = [
  { id: 'oscuro', nombre: 'Oscuro' },
  { id: 'azul', nombre: 'Azul' },
  { id: 'neon', nombre: 'Neón' },
  { id: 'foto', nombre: 'Mi foto' },
];

function brillo(ctx, x, y, r, alfa) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(3,205,230,${alfa})`);
  g.addColorStop(1, 'rgba(3,205,230,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function dibujarFondo(ctx, fondo, foto) {
  if (fondo === 'foto' && foto) {
    // La foto cubre todo; encima un velo oscuro para que se lea el texto
    const escala = Math.max(W / foto.width, H / foto.height);
    const fw = foto.width * escala;
    const fh = foto.height * escala;
    ctx.drawImage(foto, (W - fw) / 2, (H - fh) / 2, fw, fh);
    let g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.35, 'rgba(0,0,0,0.25)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.45)');
    g.addColorStop(1, 'rgba(0,0,0,0.88)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    return;
  }
  if (fondo === 'azul') {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#04404A');
    g.addColorStop(0.55, '#06232A');
    g.addColorStop(1, '#050B0D');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    brillo(ctx, W * 0.9, 250, 800, 0.35);
    return;
  }
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, H);
  if (fondo === 'neon') {
    // Rayas cyan diagonales, como en el logo
    ctx.save();
    ctx.rotate(-0.42);
    for (let i = 0; i < 14; i++) {
      const y = 200 + i * 190;
      const g = ctx.createLinearGradient(-200, 0, W + 600, 0);
      g.addColorStop(0, 'rgba(3,205,230,0)');
      g.addColorStop(0.5, `rgba(3,205,230,${i % 3 === 0 ? 0.22 : 0.08})`);
      g.addColorStop(1, 'rgba(3,205,230,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-400, y, W + 1200, i % 3 === 0 ? 14 : 5);
    }
    ctx.restore();
    brillo(ctx, W * 0.5, H * 0.45, 700, 0.12);
    return;
  }
  // Oscuro (el de siempre)
  brillo(ctx, W * 0.95, 180, 900, 0.3);
  brillo(ctx, 0, H * 0.78, 800, 0.16);
  ctx.save();
  ctx.translate(W * 0.62, 0);
  ctx.rotate(0.32);
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  ctx.fillRect(0, -200, 170, H * 1.4);
  ctx.restore();
}

async function lienzoBase(fondo = 'oscuro', fotoSrc = null) {
  await prepararFuentes();
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const foto = fondo === 'foto' && fotoSrc ? await cargarImagen(fotoSrc) : null;
  dibujarFondo(ctx, foto ? 'foto' : fondo === 'foto' ? 'oscuro' : fondo, foto);
  const logo = await cargarImagen(LOGO_CEDS_WORDMARK);
  if (logo) {
    const lw = 470;
    ctx.drawImage(logo, 62, 120, lw, (lw * logo.height) / logo.width);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  return { canvas, ctx };
}

// Pie. Si el alumno quiere invitar a sus amigos, va una banda cyan llamativa;
// si no, solo una línea discreta con la cuenta del gimnasio.
function pie(ctx, invitar) {
  if (!invitar) {
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '600 36px "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('@ce.cedys  ·  cedys.cl', W / 2, 1790);
    ctx.textAlign = 'left';
    return;
  }
  const y = 1575;
  ctx.save();
  rectRedondo(ctx, 60, y, W - 120, 210, 40);
  ctx.fillStyle = CYAN;
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  espaciado(ctx, 1);
  ctx.font = '700 58px "Oswald", sans-serif';
  ctx.fillText('VEN A PROBAR COMO LO HICE YO', 100, y + 92);
  espaciado(ctx, 0);
  ctx.font = '600 36px "Inter", sans-serif';
  ctx.fillText('Agenda tu clase en cedys.cl  ·  @ce.cedys', 100, y + 160);
  ctx.beginPath();
  ctx.moveTo(W - 150, y + 125);
  ctx.lineTo(W - 110, y + 145);
  ctx.lineTo(W - 150, y + 165);
  ctx.lineWidth = 8;
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '400 30px "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Entrenamiento en grupos pequeños · Puente Alto', W / 2, y + 260);
  ctx.textAlign = 'left';
}

// Rayas diagonales cyan, como las del logo, detrás de los números grandes
function rayas(ctx, x, y, ancho, alto) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.42);
  for (let i = 0; i < 7; i++) {
    const g = ctx.createLinearGradient(0, 0, ancho, 0);
    g.addColorStop(0, 'rgba(3,205,230,0)');
    g.addColorStop(0.5, `rgba(3,205,230,${i % 2 ? 0.18 : 0.35})`);
    g.addColorStop(1, 'rgba(3,205,230,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, i * (alto / 7), ancho, i % 2 ? 6 : 14);
  }
  ctx.restore();
}

function etiqueta(ctx, texto, y = 470) {
  espaciado(ctx, 5);
  ctx.font = '700 32px "Inter", sans-serif';
  const w = ctx.measureText(texto).width + 56;
  rectRedondo(ctx, 80, y - 46, w, 66, 33);
  ctx.fillStyle = CYAN;
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.fillText(texto, 108, y);
  espaciado(ctx, 0);
}

function cajaStat(ctx, x, y, w, h, s, destacada) {
  rectRedondo(ctx, x, y, w, h, 36);
  ctx.fillStyle = destacada ? 'rgba(3,205,230,0.16)' : 'rgba(255,255,255,0.08)';
  ctx.fill();
  ctx.strokeStyle = destacada ? 'rgba(3,205,230,0.5)' : 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = destacada ? CYAN : '#FFFFFF';
  ctx.font = '700 112px "Oswald", sans-serif';
  ctx.fillText(String(s.valor), x + 40, y + 130);
  if (s.unidad) {
    const ancho = ctx.measureText(String(s.valor)).width;
    ctx.font = '600 44px "Oswald", sans-serif';
    ctx.fillText(s.unidad, x + 52 + ancho, y + 130);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = '400 32px "Inter", sans-serif';
  ctx.fillText(s.etiqueta, x + 40, y + 182);
}

// ---------- Plantillas ----------

// 1. Resumen: nombre del día y 4 números
function dibujarResumen(ctx, d) {
  etiqueta(ctx, 'ENTRENAMIENTO COMPLETADO');
  ctx.fillStyle = '#FFFFFF';
  const fin = textoAjustado(ctx, String(d.titulo || 'Entrenamiento').toUpperCase(), {
    x: 80, arriba: 530, ancho: W - 160, tamano: 160,
  });
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = '400 38px "Inter", sans-serif';
  ctx.fillText(d.subtitulo || '', 80, fin + 60);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 50px "Inter", sans-serif';
  ctx.fillText(d.nombre || '', 80, fin + 130);
  const cw = (W - 160 - 30) / 2;
  const ch = 220;
  const y0 = Math.min(fin + 185, 1530 - (ch * 2 + 30));
  (d.stats || []).slice(0, 4).forEach((s, i) => {
    cajaStat(ctx, 80 + (i % 2) * (cw + 30), y0 + Math.floor(i / 2) * (ch + 30), cw, ch, s, i === 0);
  });
}

// 0. Progreso: cuánto ha subido en un ejercicio desde que empezó, con gráfico
function dibujarProgreso(ctx, d) {
  const p = d.progreso;
  if (!p) return dibujarResumen(ctx, d);
  etiqueta(ctx, 'MI PROGRESO');
  ctx.fillStyle = '#FFFFFF';
  const fin = textoAjustado(ctx, String(p.ejercicio).toUpperCase(), {
    x: 80, arriba: 530, ancho: W - 160, tamano: 120, maxLineas: 2, minimo: 70,
  });
  // De → a
  ctx.font = '700 84px "Oswald", sans-serif';
  const de = `${String(p.desde).replace('.', ',')} KG`;
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillText(de, 80, fin + 110);
  const wDe = ctx.measureText(de).width;
  ctx.fillStyle = CYAN;
  ctx.fillText('→', 110 + wDe, fin + 110);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(`${String(p.hasta).replace('.', ',')} KG`, 110 + wDe + 110, fin + 110);
  // Porcentaje gigante
  rayas(ctx, 40, fin + 400, 1100, 260);
  ctx.fillStyle = CYAN;
  let t = 330;
  const pct = `+${p.pct}%`;
  ctx.font = `700 ${t}px "Oswald", sans-serif`;
  while (ctx.measureText(pct).width > W - 160 && t > 160) {
    t -= 20;
    ctx.font = `700 ${t}px "Oswald", sans-serif`;
  }
  ctx.fillText(pct, 70, fin + 175 + t * 0.85);
  let y = fin + 195 + t * 0.85;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 44px "Inter", sans-serif';
  ctx.fillText(`más fuerte en ${p.tiempo}`, 80, y + 50);
  y += 30;
  // Gráfico de la evolución
  const pts = (p.puntos || []).slice(-10);
  if (pts.length >= 2) {
    const gx = 80, gy = y + 70, gw = W - 160, gh = 1500 - (y + 70);
    if (gh > 140) {
      const min = Math.min(...pts), max = Math.max(...pts);
      const px = (i) => gx + (gw * i) / (pts.length - 1);
      const py = (v) => gy + gh - 20 - ((v - min) / (max - min || 1)) * (gh - 60);
      const g = ctx.createLinearGradient(0, gy, 0, gy + gh);
      g.addColorStop(0, 'rgba(3,205,230,0.35)');
      g.addColorStop(1, 'rgba(3,205,230,0)');
      ctx.beginPath();
      ctx.moveTo(px(0), gy + gh);
      pts.forEach((v, i) => ctx.lineTo(px(i), py(v)));
      ctx.lineTo(px(pts.length - 1), gy + gh);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.beginPath();
      pts.forEach((v, i) => (i ? ctx.lineTo(px(i), py(v)) : ctx.moveTo(px(i), py(v))));
      ctx.strokeStyle = CYAN;
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.stroke();
      pts.forEach((v, i) => {
        ctx.beginPath();
        ctx.arc(px(i), py(v), i === pts.length - 1 ? 16 : 9, 0, Math.PI * 2);
        ctx.fillStyle = i === pts.length - 1 ? '#FFFFFF' : CYAN;
        ctx.fill();
      });
    }
  }
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '600 40px "Inter", sans-serif';
  ctx.fillText(d.nombre || '', 80, 1530);
}

// 2. Récord: lo mejor del día en grande
function dibujarRecord(ctx, d) {
  const r = d.record;
  etiqueta(ctx, r?.subio ? 'NUEVO RÉCORD PERSONAL' : 'LO MÁS PESADO DE HOY');
  ctx.fillStyle = CYAN;
  let t = 400;
  const valor = r ? String(r.peso).replace('.', ',') : String(d.totalEjercicios || 0);
  ctx.font = `700 ${t}px "Oswald", sans-serif`;
  while (ctx.measureText(valor).width > W - 300 && t > 160) {
    t -= 20;
    ctx.font = `700 ${t}px "Oswald", sans-serif`;
  }
  const base = 520 + t * 0.85;
  ctx.fillText(valor, 70, base);
  const ancho = ctx.measureText(valor).width;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 110px "Oswald", sans-serif';
  ctx.fillText(r ? 'KG' : 'EJERCICIOS', r ? 90 + ancho : 80, r ? base : base + 120);
  let y = r ? base + 90 : base + 170;
  if (r) {
    ctx.fillStyle = '#FFFFFF';
    y = textoAjustado(ctx, String(r.ejercicio).toUpperCase(), { x: 80, arriba: y, ancho: W - 160, tamano: 96, minimo: 56 });
    if (r.subio) {
      ctx.fillStyle = CYAN;
      ctx.font = '600 44px "Inter", sans-serif';
      ctx.fillText(`▲ ${r.subio} desde la última vez (${String(r.anterior).replace('.', ',')} kg)`, 80, y + 80);
      y += 80;
    }
  }
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '400 40px "Inter", sans-serif';
  ctx.fillText(`${d.titulo || ''}`, 80, y + 90);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 50px "Inter", sans-serif';
  ctx.fillText(d.nombre || '', 80, y + 165);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '400 34px "Inter", sans-serif';
  ctx.fillText(fechaLarga(), 80, y + 220);
}

// 3. Mi mes: calendario con los días entrenados
function dibujarMes(ctx, d) {
  const hoy = new Date();
  const anio = hoy.getFullYear();
  const mes = hoy.getMonth();
  etiqueta(ctx, 'MI MES ENTRENANDO');
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 150px "Oswald", sans-serif';
  ctx.fillText(MESES_LARGO[mes].toUpperCase(), 80, 660);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = '400 42px "Inter", sans-serif';
  const n = (d.fechasMes || []).length;
  ctx.fillText(`${d.nombre || ''} · ${n} entrenamiento${n === 1 ? '' : 's'}`, 80, 735);

  const entreno = new Set((d.fechasMes || []).map((f) => Number(f.slice(8, 10))));
  const primero = (new Date(anio, mes, 1).getDay() + 6) % 7; // lunes = 0
  const dias = new Date(anio, mes + 1, 0).getDate();
  const celda = (W - 160) / 7;
  const y0 = 800;
  ctx.textAlign = 'center';
  ['L', 'M', 'M', 'J', 'V', 'S', 'D'].forEach((l, i) => {
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '600 30px "Inter", sans-serif';
    ctx.fillText(l, 80 + celda * i + celda / 2, y0 + 30);
  });
  for (let dia = 1; dia <= dias; dia++) {
    const pos = primero + dia - 1;
    const cx = 80 + (pos % 7) * celda + celda / 2;
    const cy = y0 + 90 + Math.floor(pos / 7) * (celda * 0.92) + 20;
    const r = celda * 0.38;
    const futuro = dia > hoy.getDate();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    if (entreno.has(dia)) {
      ctx.fillStyle = CYAN;
      ctx.fill();
    } else {
      ctx.strokeStyle = futuro ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.fillStyle = entreno.has(dia) ? INK : futuro ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.75)';
    ctx.font = `${entreno.has(dia) ? 700 : 400} 34px "Inter", sans-serif`;
    ctx.fillText(String(dia), cx, cy + 12);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = CYAN;
  ctx.font = '600 42px "Inter", sans-serif';
  const dif = n - (d.mesAnterior || 0);
  const linea = [
    d.semanasSeguidas > 1 ? `🔥 ${d.semanasSeguidas} semanas seguidas` : null,
    d.mesAnterior !== undefined && dif > 0 ? `▲ ${dif} más que ${MESES_LARGO[(mes + 11) % 12]}` : null,
  ]
    .filter(Boolean)
    .join('   ');
  if (linea) ctx.fillText(linea, 80, 1500);
}

// 4. Mi rutina: la lista de ejercicios que hizo
function dibujarRutina(ctx, d) {
  etiqueta(ctx, 'LA RUTINA DE HOY');
  ctx.fillStyle = '#FFFFFF';
  const fin = textoAjustado(ctx, String(d.titulo || 'Entrenamiento').toUpperCase(), {
    x: 80, arriba: 510, ancho: W - 160, tamano: 120, maxLineas: 1, minimo: 70,
  });
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = '400 36px "Inter", sans-serif';
  ctx.fillText(`${d.nombre || ''} · ${fechaLarga()}`, 80, fin + 55);
  const lista = (d.rutina || []).slice(0, 10);
  const espacio = Math.min(86, (1500 - (fin + 110)) / Math.max(1, lista.length));
  let y = fin + 120;
  lista.forEach((e, i) => {
    ctx.fillStyle = CYAN;
    ctx.font = '700 40px "Oswald", sans-serif';
    ctx.fillText(String(i + 1).padStart(2, '0'), 80, y + 40);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 38px "Inter", sans-serif';
    let nombre = e.nombre;
    while (ctx.measureText(nombre).width > 620 && nombre.length > 4) nombre = nombre.slice(0, -2);
    if (nombre !== e.nombre) nombre = nombre.trim() + '…';
    ctx.fillText(nombre, 160, y + 40);
    if (e.detalle) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.font = '400 34px "Inter", sans-serif';
      ctx.fillText(e.detalle, W - 80, y + 40);
      ctx.textAlign = 'left';
    }
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(80, y + espacio - 14, W - 160, 2);
    y += espacio;
  });
  const extra = (d.rutina || []).length - lista.length;
  if (extra > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '400 34px "Inter", sans-serif';
    ctx.fillText(`y ${extra} más…`, 160, y + 40);
  }
}

// 5. Frase: grande y simple
const FRASES = [
  ['HOY', 'SÍ FUI.'],
  ['UNO', 'MÁS.'],
  ['SIN', 'EXCUSAS.'],
  ['LA CONSTANCIA', 'SE NOTA.'],
  ['ENTRENADO', 'Y FELIZ.'],
];
function dibujarFrase(ctx, d) {
  const [a, b] = FRASES[(d.frase ?? 0) % FRASES.length];
  etiqueta(ctx, `ENTRENAMIENTO #${d.esteMes || 1} DEL MES`, 560);
  ctx.fillStyle = '#FFFFFF';
  const fin = textoAjustado(ctx, a, { x: 80, arriba: 620, ancho: W - 160, tamano: 260, maxLineas: 1, minimo: 120 });
  ctx.fillStyle = CYAN;
  const fin2 = textoAjustado(ctx, b, { x: 80, arriba: fin + 40, ancho: W - 160, tamano: 260, maxLineas: 1, minimo: 120 });
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 52px "Inter", sans-serif';
  ctx.fillText(d.nombre || '', 80, fin2 + 120);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '400 38px "Inter", sans-serif';
  ctx.fillText(`${d.titulo || ''} · ${fechaLarga()}`, 80, fin2 + 180);
}

// 6. Logro ("25 clases", "4 semanas seguidas"...)
function dibujarLogro(ctx, d) {
  etiqueta(ctx, 'LOGRO DESBLOQUEADO');
  ctx.fillStyle = CYAN;
  let t = 560;
  ctx.font = `700 ${t}px "Oswald", sans-serif`;
  while (ctx.measureText(String(d.numero)).width > W - 160 && t > 200) {
    t -= 20;
    ctx.font = `700 ${t}px "Oswald", sans-serif`;
  }
  ctx.fillText(String(d.numero), 70, 470 + t * 0.95);
  ctx.fillStyle = '#FFFFFF';
  const fin = textoAjustado(ctx, String(d.unidad).toUpperCase(), { x: 80, y: 470 + t * 0.95 + 130, ancho: W - 160, tamano: 120 });
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '400 44px "Inter", sans-serif';
  ctx.fillText(d.frase || '', 80, fin + 80);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 50px "Inter", sans-serif';
  ctx.fillText(d.nombre || '', 80, fin + 170);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '400 34px "Inter", sans-serif';
  ctx.fillText(d.fecha || fechaLarga(), 80, fin + 225);
}

// 7. Arma la tuya: el alumno elige qué bloques poner. Se dibujan uno debajo del otro
// y, si no caben, se achica todo para que entre entre el logo y la banda de abajo.
export const BLOQUES = [
  { id: 'titulo', nombre: 'Título' },
  { id: 'frase', nombre: 'Frase' },
  { id: 'progreso', nombre: 'Mi progreso' },
  { id: 'record', nombre: 'Récord' },
  { id: 'logro', nombre: 'Logro' },
  { id: 'numeros', nombre: 'Números' },
  { id: 'calendario', nombre: 'Calendario' },
  { id: 'rutina', nombre: 'Rutina' },
  { id: 'nombre', nombre: 'Nombre y fecha' },
];
export const FRASES_LIBRES = FRASES_TEXTO();
function FRASES_TEXTO() {
  return [
    'HOY SÍ FUI.',
    'UNO MÁS.',
    'SIN EXCUSAS.',
    'LA CONSTANCIA SE NOTA.',
    'ENTRENADO Y FELIZ.',
    'PASO A PASO.',
    'MÁS FUERTE QUE AYER.',
  ];
}

const B = {
  titulo(ctx, y, d) {
    etiqueta(ctx, 'ENTRENAMIENTO COMPLETADO', y + 50);
    ctx.fillStyle = '#FFFFFF';
    return textoAjustado(ctx, String(d.tituloLibre || d.titulo || 'Entrenamiento').toUpperCase(), {
      x: 80, arriba: y + 110, ancho: W - 160, tamano: 140, minimo: 70,
    }) + 30;
  },
  frase(ctx, y, d) {
    ctx.fillStyle = CYAN;
    return textoAjustado(ctx, String(d.fraseLibre || 'HOY SÍ FUI.').toUpperCase(), {
      x: 80, arriba: y, ancho: W - 160, tamano: 130, minimo: 70,
    }) + 30;
  },
  progreso(ctx, y, d) {
    const p = d.progreso;
    if (!p) return y;
    etiqueta(ctx, 'MI PROGRESO', y + 50);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 70px "Oswald", sans-serif';
    const linea = `${String(p.ejercicio).toUpperCase()}  ${String(p.desde).replace('.', ',')} → ${String(p.hasta).replace('.', ',')} KG`;
    let t = 70;
    while (ctx.measureText(linea).width > W - 160 && t > 40) {
      t -= 4;
      ctx.font = `700 ${t}px "Oswald", sans-serif`;
    }
    ctx.fillText(linea, 80, y + 150);
    rayas(ctx, 40, y + 400, 1100, 200);
    ctx.fillStyle = CYAN;
    ctx.font = '700 230px "Oswald", sans-serif';
    ctx.fillText(`+${p.pct}%`, 70, y + 370);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 42px "Inter", sans-serif';
    ctx.fillText(`más fuerte en ${p.tiempo}`, 80, y + 440);
    return y + 480;
  },
  record(ctx, y, d) {
    const r = d.record;
    if (!r) return y;
    etiqueta(ctx, r.subio ? 'NUEVO RÉCORD PERSONAL' : 'LO MÁS PESADO DE HOY', y + 50);
    ctx.fillStyle = CYAN;
    ctx.font = '700 220px "Oswald", sans-serif';
    const v = String(r.peso).replace('.', ',');
    ctx.fillText(v, 70, y + 300);
    const w = ctx.measureText(v).width;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 80px "Oswald", sans-serif';
    ctx.fillText('KG', 90 + w, y + 300);
    const fin = textoAjustado(ctx, String(r.ejercicio).toUpperCase(), {
      x: 80, arriba: y + 330, ancho: W - 160, tamano: 70, minimo: 46,
    });
    return fin + 40;
  },
  logro(ctx, y, d) {
    const l = d.logro;
    if (!l) return y;
    etiqueta(ctx, 'LOGRO DESBLOQUEADO', y + 50);
    ctx.fillStyle = CYAN;
    ctx.font = '700 260px "Oswald", sans-serif';
    ctx.fillText(String(l.n), 70, y + 340);
    ctx.fillStyle = '#FFFFFF';
    const fin = textoAjustado(ctx, String(l.unidad).toUpperCase(), {
      x: 80, arriba: y + 370, ancho: W - 160, tamano: 80, minimo: 50,
    });
    return fin + 40;
  },
  numeros(ctx, y, d) {
    const cw = (W - 160 - 30) / 2;
    const ch = 220;
    (d.stats || []).slice(0, 4).forEach((s, i) => {
      cajaStat(ctx, 80 + (i % 2) * (cw + 30), y + Math.floor(i / 2) * (ch + 30), cw, ch, s, i === 0);
    });
    return y + ch * 2 + 30 + 40;
  },
  calendario(ctx, y, d) {
    const hoy = new Date();
    const anio = hoy.getFullYear();
    const mes = hoy.getMonth();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 80px "Oswald", sans-serif';
    ctx.fillText(MESES_LARGO[mes].toUpperCase(), 80, y + 75);
    const n = (d.fechasMes || []).length;
    const ancho = ctx.measureText(MESES_LARGO[mes].toUpperCase()).width;
    ctx.fillStyle = CYAN;
    ctx.font = '600 40px "Inter", sans-serif';
    ctx.fillText(`${n} entrenamiento${n === 1 ? '' : 's'}`, 110 + ancho, y + 72);
    const entreno = new Set((d.fechasMes || []).map((f) => Number(f.slice(8, 10))));
    const primero = (new Date(anio, mes, 1).getDay() + 6) % 7;
    const dias = new Date(anio, mes + 1, 0).getDate();
    const celda = (W - 160) / 7;
    const fila = celda * 0.78;
    ctx.textAlign = 'center';
    let ultima = 0;
    for (let dia = 1; dia <= dias; dia++) {
      const pos = primero + dia - 1;
      const cx = 80 + (pos % 7) * celda + celda / 2;
      const cy = y + 150 + Math.floor(pos / 7) * fila;
      ultima = cy;
      const r = fila * 0.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      if (entreno.has(dia)) {
        ctx.fillStyle = CYAN;
        ctx.fill();
      } else {
        ctx.strokeStyle = dia > hoy.getDate() ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.fillStyle = entreno.has(dia) ? INK : dia > hoy.getDate() ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.75)';
      ctx.font = `${entreno.has(dia) ? 700 : 400} 30px "Inter", sans-serif`;
      ctx.fillText(String(dia), cx, cy + 10);
    }
    ctx.textAlign = 'left';
    return ultima + fila * 0.5 + 40;
  },
  rutina(ctx, y, d) {
    const lista = (d.rutina || []).slice(0, 6);
    if (!lista.length) return y;
    lista.forEach((e, i) => {
      const yy = y + i * 72 + 50;
      ctx.fillStyle = CYAN;
      ctx.font = '700 40px "Oswald", sans-serif';
      ctx.fillText(String(i + 1).padStart(2, '0'), 80, yy);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 38px "Inter", sans-serif';
      let nombre = e.nombre;
      while (ctx.measureText(nombre).width > 620 && nombre.length > 4) nombre = nombre.slice(0, -2);
      if (nombre !== e.nombre) nombre = nombre.trim() + '…';
      ctx.fillText(nombre, 160, yy);
      if (e.detalle) {
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.font = '400 34px "Inter", sans-serif';
        ctx.fillText(e.detalle, W - 80, yy);
        ctx.textAlign = 'left';
      }
    });
    return y + lista.length * 72 + 40;
  },
  nombre(ctx, y, d) {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 52px "Inter", sans-serif';
    ctx.fillText(d.nombre || '', 80, y + 55);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '400 36px "Inter", sans-serif';
    ctx.fillText(fechaLarga(), 80, y + 105);
    return y + 140;
  },
};

function dibujarPersonalizada(ctx, d) {
  const elegidos = BLOQUES.map((b) => b.id).filter((id) => (d.bloques || []).includes(id));
  if (!elegidos.length) return;
  // Se dibuja en una hoja aparte y después se pega achicada si hace falta
  const hoja = document.createElement('canvas');
  hoja.width = W;
  hoja.height = 4000;
  const h = hoja.getContext('2d');
  h.textBaseline = 'alphabetic';
  let y = 0;
  for (const id of elegidos) y = B[id](h, y, d) + 20;
  const arriba = 310;
  const disponible = (d.invitar ? 1540 : 1720) - arriba;
  const escala = Math.min(1, disponible / y);
  const alto = y * escala;
  // Centrado vertical en el espacio libre (más arriba si sobra mucho)
  const dy = arriba + Math.max(0, (disponible - alto) * 0.35);
  // Mantiene el margen izquierdo alineado con el logo aunque se achique
  const dx = 80 - 80 * escala;
  ctx.drawImage(hoja, 0, 0, W, y, dx, dy, W * escala, alto);
}

const DIBUJAR = {
  personalizada: dibujarPersonalizada,
  progreso: dibujarProgreso,
  resumen: dibujarResumen,
  record: dibujarRecord,
  mes: dibujarMes,
  rutina: dibujarRutina,
  frase: dibujarFrase,
  logro: dibujarLogro,
};

export const PLANTILLAS_ENTRENO = [
  { id: 'progreso', nombre: 'Mi progreso' },
  { id: 'resumen', nombre: 'Resumen' },
  { id: 'record', nombre: 'Récord' },
  { id: 'mes', nombre: 'Mi mes' },
  { id: 'rutina', nombre: 'Mi rutina' },
  { id: 'frase', nombre: 'Frase' },
  { id: 'personalizada', nombre: '✏️ Arma la tuya' },
];

// Crea la imagen con la plantilla y el fondo elegidos
export async function crearTarjeta({ plantilla = 'resumen', fondo = 'oscuro', foto = null, datos = {}, invitar = false }) {
  const { canvas, ctx } = await lienzoBase(fondo, foto);
  (DIBUJAR[plantilla] || dibujarResumen)(ctx, { ...datos, invitar });
  pie(ctx, invitar);
  return canvas;
}

// Compatibilidad con el código anterior
export const tarjetaEntrenamiento = (datos) => crearTarjeta({ plantilla: 'resumen', datos });
export const tarjetaLogro = (datos) => crearTarjeta({ plantilla: 'logro', datos });

// Abre el menú de compartir del teléfono (Instagram, WhatsApp...) o descarga la imagen
export async function compartirImagen(canvas, nombreArchivo, texto) {
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) return { ok: false, mensaje: 'No se pudo crear la imagen.' };
  const archivo = new File([blob], nombreArchivo, { type: 'image/png' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
      await navigator.share({ files: [archivo], text: texto });
      return { ok: true, compartido: true };
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return { ok: true, cancelado: true };
  }
  descargarImagen(blob, nombreArchivo);
  return { ok: true, descargado: true };
}

export function descargarImagen(blob, nombreArchivo) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreArchivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ---- Logros ----
export const HITOS_CLASES = [10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500];
export const HITOS_SEMANAS = [
  { n: 4, frase: '¡Un mes completo sin fallar! 🔥' },
  { n: 8, frase: '¡Dos meses sin fallar ni una semana! 🔥' },
  { n: 12, frase: '¡Tres meses de constancia! 🔥' },
  { n: 26, frase: '¡Medio año sin parar! 🏆' },
  { n: 52, frase: '¡Un año entero entrenando! 🏆' },
];

const pad = (n) => String(n).padStart(2, '0');
function lunesISO(iso) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function restarSemana(iso) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() - 7);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// A partir de las fechas en que entrenó (hasta hoy)
export function estadisticasDe(fechas, hoy) {
  const unicas = [...new Set(fechas.filter((f) => f && f <= hoy))].sort();
  const mes = hoy.slice(0, 7);
  const semanas = new Set(unicas.map(lunesISO));
  // Semanas seguidas: cuenta hacia atrás desde esta semana (si esta semana aún no viene, desde la anterior)
  let semana = lunesISO(hoy);
  if (!semanas.has(semana)) semana = restarSemana(semana);
  let racha = 0;
  while (semanas.has(semana)) {
    racha += 1;
    semana = restarSemana(semana);
  }
  const fechasMes = unicas.filter((f) => f.startsWith(mes));
  const [a, m] = mes.split('-').map(Number);
  const mesAnt = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
  return {
    mesAnterior: unicas.filter((f) => f.startsWith(mesAnt)).length,
    total: unicas.length,
    esteMes: fechasMes.length,
    fechasMes,
    semanasSeguidas: racha,
  };
}
