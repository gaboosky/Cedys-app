// Tarjetas para compartir en historias de Instagram / WhatsApp (imagen 1080x1920).
// Se dibujan en el teléfono con canvas, con la marca CED&S.
import { LOGO_CEDS_WORDMARK } from '../assets/logoWordmark';

const W = 1080;
const H = 1920;
const CYAN = '#03CDE6';
const INK = '#0A0A0A';
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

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

// Achica la letra hasta que el texto entre en el ancho (máximo 2 líneas)
// Con "arriba" se ubica por el borde superior del texto (si no, "y" es la línea base de la primera línea).
function textoAjustado(ctx, texto, { x, y, arriba, ancho, tamano, minimo = 70, fuente = 'Oswald', peso = 700, alto = 1.02 }) {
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
    const caben = lineas.length <= 2 && lineas.every((l) => ctx.measureText(l).width <= ancho);
    if (caben || t - 6 < minimo) {
      const base = arriba !== undefined ? arriba + t * 0.8 : y;
      lineas.slice(0, 2).forEach((l, i) => ctx.fillText(l, x, base + i * t * alto));
      return base + (Math.min(lineas.length, 2) - 1) * t * alto + t * 0.22;
    }
  }
  return y;
}

async function lienzoBase() {
  await prepararFuentes();
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Fondo con brillos cyan
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, H);
  let g = ctx.createRadialGradient(W * 0.95, 180, 0, W * 0.95, 180, 900);
  g.addColorStop(0, 'rgba(3,205,230,0.30)');
  g.addColorStop(1, 'rgba(3,205,230,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  g = ctx.createRadialGradient(0, H * 0.78, 0, 0, H * 0.78, 800);
  g.addColorStop(0, 'rgba(3,205,230,0.16)');
  g.addColorStop(1, 'rgba(3,205,230,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Franja diagonal sutil
  ctx.save();
  ctx.translate(W * 0.62, 0);
  ctx.rotate(0.32);
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  ctx.fillRect(0, -200, 170, H * 1.4);
  ctx.restore();

  // Logo
  const logo = await cargarImagen(LOGO_CEDS_WORDMARK);
  if (logo) {
    const lw = 470;
    ctx.drawImage(logo, 62, 120, lw, (lw * logo.height) / logo.width);
  }
  return { canvas, ctx };
}

function pie(ctx) {
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(80, 1560, W - 160, 2);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  espaciado(ctx, 2);
  ctx.font = '700 58px "Oswald", sans-serif';
  ctx.fillText('ENTRENA EN CED&S', 80, 1650);
  espaciado(ctx, 0);
  ctx.fillStyle = CYAN;
  ctx.font = '600 40px "Inter", sans-serif';
  ctx.fillText('@ce.cedys  ·  cedys.cl', 80, 1715);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '400 32px "Inter", sans-serif';
  ctx.fillText('Clase de prueba gratis · Puente Alto', 80, 1768);
}

// Tarjeta "Entrenamiento completado"
export async function tarjetaEntrenamiento({ nombre, titulo, subtitulo, stats }) {
  const { canvas, ctx } = await lienzoBase();
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = CYAN;
  espaciado(ctx, 8);
  ctx.font = '600 34px "Inter", sans-serif';
  ctx.fillText('ENTRENAMIENTO COMPLETADO', 80, 470);
  espaciado(ctx, 0);

  ctx.fillStyle = '#FFFFFF';
  const finTitulo = textoAjustado(ctx, String(titulo || 'Entrenamiento').toUpperCase(), {
    x: 80,
    arriba: 530,
    ancho: W - 160,
    tamano: 160,
  });

  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = '400 38px "Inter", sans-serif';
  ctx.fillText(subtitulo || '', 80, finTitulo + 60);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 50px "Inter", sans-serif';
  ctx.fillText(nombre || '', 80, finTitulo + 130);

  // Estadísticas 2 x 2 (debajo del nombre, sin pasar al pie)
  const cw = (W - 160 - 30) / 2;
  const ch = 220;
  const y0 = Math.min(finTitulo + 185, 1530 - (ch * 2 + 30));
  (stats || []).slice(0, 4).forEach((s, i) => {
    const x = 80 + (i % 2) * (cw + 30);
    const y = y0 + Math.floor(i / 2) * (ch + 30);
    rectRedondo(ctx, x, y, cw, ch, 36);
    ctx.fillStyle = i === 0 ? 'rgba(3,205,230,0.14)' : 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = i === 0 ? 'rgba(3,205,230,0.45)' : 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = i === 0 ? CYAN : '#FFFFFF';
    ctx.font = '700 112px "Oswald", sans-serif';
    ctx.fillText(String(s.valor), x + 40, y + 130);
    if (s.unidad) {
      const ancho = ctx.measureText(String(s.valor)).width;
      ctx.font = '600 44px "Oswald", sans-serif';
      ctx.fillText(s.unidad, x + 52 + ancho, y + 130);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '400 32px "Inter", sans-serif';
    ctx.fillText(s.etiqueta, x + 40, y + 182);
  });

  pie(ctx);
  return canvas;
}

// Tarjeta de logro ("25 clases", "4 semanas seguidas"...)
export async function tarjetaLogro({ nombre, numero, unidad, frase, fecha }) {
  const { canvas, ctx } = await lienzoBase();

  ctx.fillStyle = CYAN;
  espaciado(ctx, 8);
  ctx.font = '600 36px "Inter", sans-serif';
  ctx.fillText('LOGRO DESBLOQUEADO', 80, 470);
  espaciado(ctx, 0);

  // Número gigante
  ctx.fillStyle = CYAN;
  let t = 560;
  ctx.font = `700 ${t}px "Oswald", sans-serif`;
  while (ctx.measureText(String(numero)).width > W - 160 && t > 200) {
    t -= 20;
    ctx.font = `700 ${t}px "Oswald", sans-serif`;
  }
  ctx.fillText(String(numero), 70, 470 + t * 0.95);

  ctx.fillStyle = '#FFFFFF';
  const fin = textoAjustado(ctx, String(unidad).toUpperCase(), {
    x: 80,
    y: 470 + t * 0.95 + 130,
    ancho: W - 160,
    tamano: 120,
  });
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = '400 44px "Inter", sans-serif';
  ctx.fillText(frase || '', 80, fin + 80);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 50px "Inter", sans-serif';
  ctx.fillText(nombre || '', 80, fin + 170);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = '400 34px "Inter", sans-serif';
  ctx.fillText(fecha || fechaLarga(), 80, fin + 225);

  pie(ctx);
  return canvas;
}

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
  return {
    total: unicas.length,
    esteMes: unicas.filter((f) => f.startsWith(mes)).length,
    semanasSeguidas: racha,
  };
}
