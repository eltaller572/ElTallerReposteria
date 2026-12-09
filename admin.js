/* El Taller Repostería — Panel de Empleados y Administrador
   Conectado a Supabase. La seguridad real vive en la base de datos (RLS y
   funciones): esta pantalla solo muestra lo que cada rol tiene permitido. */
(function(){
'use strict';

/* ================= Configuración ================= */
var CFG = window.ET_CONFIG || {};
var SB_URL = CFG.url || 'https://kizywhlnahblwhapfznt.supabase.co';
var SB_KEY = CFG.key || 'sb_publishable_U1Ym5aJHk9akwOd4JTn2ZQ_z4T06bKB';
var BUCKET = 'productos';
var TZ = 'America/Mexico_City';

var sb = window.supabase.createClient(SB_URL, SB_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

/* ================= Estado ================= */
var S = {
  user: null, perfil: null, admin: false, tab: null,
  modo: 'login',          // login | alta | olvido | nueva
  msg: null,              // {t:'ok'|'err'|'info', x:'texto'}
  hoy: null,
  // datos
  dia: [], menu: [], opc: [], ajustes: {}, costosOk: {},
  // formularios abiertos
  abierto: null,          // clave del formulario/fila abierta
  filtroDia: 'todos', filtroCaja: 'dia', buscaCaja: '',
  ticket: [], pago: 'efectivo',
  ultimo: null,           // resultado de la última venta
  periodo: 'hoy', desde: '', hasta: '',
  ses: [], inv: [], perfiles: [], nom: {}, rv: [], rc: [], rp: [], vendido: [], costos: [], hist: [], ventas: [], pedidos: [], saldoPend: 0,
  // sucursales
  suc: null,              // sucursal en la que se está trabajando
  sucs: [], misSucs: [],  // todas las sucursales / las que puede usar esta persona
  rsuc: 'todas',          // filtro del Resumen
  pedl: [], nuevosEnLinea: 0, actEnLinea: null
};

/* ================= Utilidades ================= */
function $(id){ return document.getElementById(id); }
function esc(v){
  return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function fm(n){
  if(n == null || n === '' || isNaN(n)) return '—';
  return '$' + Number(n).toLocaleString('es-MX', {minimumFractionDigits:0, maximumFractionDigits:2});
}
function num(v){
  if(v == null) return NaN;
  var s = String(v).replace(/[$,\s]/g,'');
  if(s === '') return NaN;
  var n = Number(s);
  return isFinite(n) ? Math.round(n*100)/100 : NaN;
}
function fechaMX(d){
  return new Intl.DateTimeFormat('en-CA', {timeZone:TZ, year:'numeric', month:'2-digit', day:'2-digit'}).format(d || new Date());
}
function sumarDias(iso, n){
  var p = iso.split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1]-1, p[2] + n));
  return d.toISOString().slice(0,10);
}
function fechaLarga(iso){
  var p = iso.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1]-1, p[2], 12)).toLocaleDateString('es-MX', {weekday:'long', day:'numeric', month:'long', timeZone:'UTC'});
}
function horaMX(ts){
  return new Date(ts).toLocaleTimeString('es-MX', {hour:'2-digit', minute:'2-digit', timeZone:TZ});
}
function fechaHoraMX(ts){
  return new Date(ts).toLocaleString('es-MX', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', timeZone:TZ});
}
var FOTO_OK = /^(dia|menu|sitio)\/[A-Za-z0-9._\/-]+\.(jpg|jpeg|png|webp)$/;
function fotoUrl(path){
  if(!path || !FOTO_OK.test(path)) return '';
  return SB_URL + '/storage/v1/object/public/' + BUCKET + '/' + path;
}
function phHTML(nombre, path){
  var u = fotoUrl(path);
  return u ? '<div class="ph" style="background-image:url(\'' + u + '\')" aria-hidden="true"></div>'
           : '<div class="ph" aria-hidden="true">' + esc(String(nombre || '?').charAt(0).toUpperCase()) + '</div>';
}
function amigable(e){
  var m = (e && (e.message || e.msg || e.error_description)) || String(e || '');
  if(/Invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
  if(/Email not confirmed/i.test(m)) return 'Falta confirmar tu correo. Revisa tu bandeja de entrada.';
  if(/Database error saving new user/i.test(m)) return 'El código de invitación no es válido o ya venció.';
  if(/already registered|already exists/i.test(m)) return 'Ese correo ya tiene una cuenta. Inicia sesión.';
  if(/Password should be/i.test(m)) return 'La contraseña es muy corta (mínimo 8 caracteres).';
  if(/rate limit|too many/i.test(m)) return 'Demasiados intentos. Espera unos minutos.';
  if(/row-level security|permission denied|Sin permiso/i.test(m)) return 'No tienes permiso para hacer eso.';
  if(/Failed to fetch|NetworkError|network/i.test(m)) return 'Sin conexión. Revisa el internet e intenta otra vez.';
  if(/JWT|session/i.test(m)) return 'Tu sesión venció. Vuelve a iniciar sesión.';
  return m.replace(/^.*?ERROR:\s*/,'');
}
function ok(t){ S.msg = {t:'ok', x:t}; }
function fallo(e){ S.msg = {t:'err', x:amigable(e)}; }
function msgHTML(){
  if(!S.msg) return '';
  var h = '<div class="msg ' + S.msg.t + '" role="status">' + esc(S.msg.x) + '</div>';
  return h;
}
function val(id){ var e = $(id); return e ? e.value : ''; }
function checked(id){ var e = $(id); return !!(e && e.checked); }

/* Reduce la foto en el teléfono antes de subirla (máx. 1000 px; WebP si el teléfono puede, si no JPG) */
function reducirFoto(file, maxLado){
  return new Promise(function(res, rej){
    if(!file || !/^image\//.test(file.type)) return rej(new Error('El archivo no es una imagen.'));
    if(file.size > 15 * 1024 * 1024) return rej(new Error('La foto es demasiado grande.'));
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onerror = function(){ URL.revokeObjectURL(url); rej(new Error('No se pudo leer la foto.')); };
    img.onload = function(){
      var max = maxLado || 1000, w = img.naturalWidth, h = img.naturalHeight;
      var k = Math.min(1, max / Math.max(w, h));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w*k)); c.height = Math.max(1, Math.round(h*k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(function(b){
        if(b && b.type === 'image/webp') return res(b);
        c.toBlob(function(j){ j ? res(j) : rej(new Error('No se pudo procesar la foto.')); }, 'image/jpeg', 0.8);
      }, 'image/webp', 0.8);
    };
    img.src = url;
  });
}
function uid(){
  if(window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
async function subirFoto(inputId, carpeta, maxLado){
  var inp = $(inputId);
  if(!inp || !inp.files || !inp.files[0]) return null;
  var blob = await reducirFoto(inp.files[0], maxLado);
  var webp = blob.type === 'image/webp';
  var path = carpeta + '/' + uid() + (webp ? '.webp' : '.jpg');
  // nombre único → se puede guardar en caché un año (menos descargas)
  var r = await sb.storage.from(BUCKET).upload(path, blob, {contentType: webp ? 'image/webp' : 'image/jpeg', cacheControl:'31536000', upsert:false});
  if(r.error) throw r.error;
  return path;
}

/* ================= Promociones ================= */
function promoTexto(x){
  if(!x || !x.promo_tipo) return '';
  if(x.promo_tipo === 'nxm') return x.promo_n + 'x' + x.promo_m;
  if(x.promo_tipo === 'porcentaje') return Number(x.promo_valor) + '% de descuento';
  if(x.promo_tipo === 'precio') return 'Precio especial ' + fm(x.promo_valor);
  return '';
}
/* Descuento de un renglón (igual que en la base de datos, solo para mostrar) */
function promoDescuento(x, pu, q, tam){
  if(!x || !x.promo_tipo) return 0;
  if(x.promo_tipo === 'nxm' && q >= x.promo_n) return pu * (Math.floor(q / x.promo_n) * (x.promo_n - x.promo_m));
  if(x.promo_tipo === 'porcentaje') return Math.round(pu * q * x.promo_valor) / 100;
  if(x.promo_tipo === 'precio' && tam !== 'g' && x.promo_valor < pu) return (pu - x.promo_valor) * q;
  return 0;
}
function promoCampos(e){
  e = e || {};
  var sel = !e.promo_tipo ? '' : (e.promo_tipo === 'nxm' ? (e.promo_n === 2 && e.promo_m === 1 ? '2x1' : (e.promo_n === 3 && e.promo_m === 2 ? '3x2' : 'nxm')) : e.promo_tipo);
  var op = [['','Sin promoción'],['2x1','2x1'],['3x2','3x2'],['nxm','Otra: lleva / paga'],['porcentaje','% de descuento'],['precio','Precio especial']];
  return '<div class="fld"><label for="prT">Promoción</label><select id="prT" data-a="prTipo">' + op.map(function(o){ return '<option value="' + o[0] + '"' + (sel === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
    '<div class="note">Aparece anunciada en el sitio.</div></div>' +
    '<div class="grid2' + (sel === 'nxm' ? '' : ' hidden') + '" id="prNxm"><div class="fld"><label for="prN">Lleva</label><input id="prN" type="number" min="2" max="10" value="' + esc(e.promo_n || 4) + '"></div><div class="fld"><label for="prM">Paga</label><input id="prM" type="number" min="1" max="9" value="' + esc(e.promo_m || 3) + '"></div></div>' +
    '<div class="fld' + (sel === 'porcentaje' || sel === 'precio' ? '' : ' hidden') + '" id="prVal"><label for="prV" id="prVl">' + (sel === 'precio' ? 'Precio especial' : 'Porcentaje de descuento') + '</label><input id="prV" type="text" inputmode="decimal" value="' + esc(e.promo_valor) + '"></div>';
}
function promoTipoCambio(){
  var v = val('prT'), n = $('prNxm'), w = $('prVal'), l = $('prVl');
  if(n) n.classList.toggle('hidden', v !== 'nxm');
  if(w) w.classList.toggle('hidden', !(v === 'porcentaje' || v === 'precio'));
  if(l) l.textContent = v === 'precio' ? 'Precio especial' : 'Porcentaje de descuento';
}
function leerPromo(precio){
  var v = val('prT');
  var r = {promo_tipo:null, promo_n:null, promo_m:null, promo_valor:null};
  if(!v) return r;
  if(v === '2x1'){ r.promo_tipo = 'nxm'; r.promo_n = 2; r.promo_m = 1; return r; }
  if(v === '3x2'){ r.promo_tipo = 'nxm'; r.promo_n = 3; r.promo_m = 2; return r; }
  if(v === 'nxm'){
    var n = parseInt(val('prN'), 10), m = parseInt(val('prM'), 10);
    if(!(n >= 2 && n <= 10) || !(m >= 1 && m < n)) throw new Error('En la promoción, "lleva" debe ser mayor que "paga" (por ejemplo, lleva 4 y paga 3).');
    r.promo_tipo = 'nxm'; r.promo_n = n; r.promo_m = m; return r;
  }
  var x = num(val('prV'));
  if(v === 'porcentaje'){ if(!(x > 0 && x < 100)) throw new Error('El descuento debe ser entre 1 y 99%.'); }
  if(v === 'precio'){ if(!(x > 0)) throw new Error('Escribe el precio especial.'); if(precio && x >= precio) throw new Error('El precio especial debe ser menor que el precio normal.'); }
  r.promo_tipo = v; r.promo_valor = x; return r;
}
function promoTag(x){
  var t = promoTexto(x); if(!t) return '';
  var quien = (S.admin && x.promo_por && S.nom && S.nom[x.promo_por]) ? ' · puesta por ' + S.nom[x.promo_por] : '';
  return '<span class="tag r">Promo ' + esc(t) + '</span>' + (quien ? ' <span style="font-size:12px">' + esc(quien.slice(3)) + '</span>' : '');
}
/* ================= Sucursales ================= */
function sucNombre(id){ var s = S.sucs.filter(function(x){ return x.id === id; })[0]; return s ? s.nombre : (id || ''); }
function sucActual(){ return S.sucs.filter(function(x){ return x.id === S.suc; })[0] || null; }
async function cargarSucursales(){
  var r = await sb.from('sucursales').select('*').order('orden');
  if(r.error) throw new Error('Falta actualizar la base de datos (sucursales). Avisa al desarrollador.');
  S.sucs = r.data || [];
  var mia = S.perfil && S.perfil.sucursal;
  S.misSucs = (S.admin || !mia) ? S.sucs.map(function(s){ return s.id; }) : [mia];
  if(S.misSucs.indexOf(S.suc) < 0){
    var g = null; try{ g = localStorage.getItem('et_panel_suc'); }catch(e){}
    S.suc = S.misSucs.indexOf(g) >= 0 ? g : S.misSucs[0];
  }
}
function cambiarSucursal(id){
  if(S.misSucs.indexOf(id) < 0) return;
  S.suc = id; S.ticket = []; S.abierto = null; S.ultimo = null; S.msg = null; S.nuevosEnLinea = 0;
  try{ localStorage.setItem('et_panel_suc', id); }catch(e){}
}

async function cargarNombres(){
  if(!S.admin) return;
  var r = await sb.from('perfiles').select('id,nombre');
  if(!r.error){ S.nom = {}; (r.data || []).forEach(function(p){ S.nom[p.id] = p.nombre; }); }
}

/* ================= Sesión ================= */
async function iniciar(){
  S.hoy = fechaMX();
  $('hoyTxt').textContent = fechaLarga(S.hoy).replace(/^./, function(c){ return c.toUpperCase(); });
  sb.auth.onAuthStateChange(function(ev, session){
    if(ev === 'PASSWORD_RECOVERY'){ S.modo = 'nueva'; S.user = null; pintar(); return; }
    if(ev === 'SIGNED_OUT'){ S.user = null; S.perfil = null; S.tab = null; S.modo = 'login'; pintar(); }
  });
  var r = await sb.auth.getSession();
  if(r.data && r.data.session && S.modo !== 'nueva'){ await entrar(); }
  else pintar();
  // Si el administrador cerró esta sesión, se detecta aquí
  setInterval(async function(){
    if(!S.user) return;
    var u = await sb.auth.getUser();
    if(u.error || !u.data.user){ await salir('Tu sesión fue cerrada. Vuelve a iniciar sesión.'); }
  }, 5 * 60 * 1000);
}

async function entrar(){
  var u = await sb.auth.getUser();
  if(u.error || !u.data.user){ await sb.auth.signOut(); S.modo = 'login'; pintar(); return; }
  S.user = u.data.user;
  var p = await sb.from('perfiles').select('id,nombre,rol,activo,sucursal').eq('id', S.user.id).maybeSingle();
  if(p.error){ fallo(p.error); S.perfil = null; pintar(); return; }
  S.perfil = p.data;
  if(!S.perfil || !S.perfil.activo){ pintar(); return; }
  S.admin = (S.perfil.rol === 'dueno' || S.perfil.rol === 'developer');
  if(S.admin && inactivoDemasiado()){ await salir(MSG_INACT); return; }
  marcarActividad();
  try{ await cargarSucursales(); }catch(e){ fallo(e); }
  if(!S.tab || !tabsVisibles().some(function(t){ return t[0] === S.tab; })) S.tab = 'enlinea';
  await cargarTab();
}

/* Administrador: la sesión se cierra sola tras 30 minutos sin usar el panel
   (en cualquier pestaña). Los empleados en caja no se ven afectados. */
var INACT_MS = 30 * 60 * 1000;
var MSG_INACT = 'Por seguridad cerramos tu sesión después de 30 minutos sin actividad.';
function marcarActividad(){ try{ localStorage.setItem('et_act', String(Date.now())); }catch(e){} }
function ultimaActividad(){ try{ return Number(localStorage.getItem('et_act')) || 0; }catch(e){ return 0; } }
function inactivoDemasiado(){ var u = ultimaActividad(); return !!u && Date.now() - u > INACT_MS; }
(function(){
  var ult = 0;
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function(ev){
    document.addEventListener(ev, function(){ var n = Date.now(); if(S.user && n - ult > 15000){ ult = n; marcarActividad(); } }, {passive:true});
  });
  setInterval(function(){ if(S.user && S.admin && inactivoDemasiado()) salir(MSG_INACT); }, 60 * 1000);
})();

async function salir(motivo){
  await sb.auth.signOut();
  S.user = null; S.perfil = null; S.tab = null; S.modo = 'login';
  S.msg = motivo ? {t:'info', x:motivo} : null;
  pintar();
}

function loginHTML(){
  var h = '<div class="login">' + msgHTML();
  if(S.modo === 'login'){
    h += '<h2>Entrar al panel</h2><p>Solo para el equipo de El Taller.</p>' +
      '<div class="fld"><label for="lgE">Correo</label><input id="lgE" type="email" autocomplete="username" inputmode="email"></div>' +
      '<div class="fld"><label for="lgP">Contraseña</label><input id="lgP" type="password" autocomplete="current-password"></div>' +
      '<div class="acts"><button class="btn-r" data-a="login">Entrar</button></div>' +
      '<div class="links"><button data-a="modo" data-m="alta">Soy nuevo: tengo un código</button><button data-a="modo" data-m="olvido">Olvidé mi contraseña</button></div>';
  } else if(S.modo === 'alta'){
    h += '<h2>Crear mi cuenta</h2><p>Pide el código de invitación al Administrador.</p>' +
      '<div class="fld"><label for="alN">Tu nombre</label><input id="alN" type="text" maxlength="60" autocomplete="name"></div>' +
      '<div class="fld"><label for="alE">Correo</label><input id="alE" type="email" autocomplete="username"></div>' +
      '<div class="fld"><label for="alP">Contraseña (mínimo 8)</label><input id="alP" type="password" autocomplete="new-password"></div>' +
      '<div class="fld"><label for="alC">Código de invitación</label><input id="alC" type="text" maxlength="12" autocapitalize="characters" autocomplete="off"></div>' +
      '<div class="acts"><button class="btn-r" data-a="alta">Crear cuenta</button></div>' +
      '<div class="links"><button data-a="modo" data-m="login">Ya tengo cuenta</button></div>';
  } else if(S.modo === 'olvido'){
    h += '<h2>Recuperar contraseña</h2><p>Te mandamos un enlace a tu correo.</p>' +
      '<div class="fld"><label for="olE">Correo</label><input id="olE" type="email" autocomplete="username"></div>' +
      '<div class="acts"><button class="btn-r" data-a="olvido">Enviar enlace</button></div>' +
      '<div class="links"><button data-a="modo" data-m="login">Volver</button></div>';
  } else if(S.modo === 'nueva'){
    h += '<h2>Nueva contraseña</h2>' +
      '<div class="fld"><label for="nvP">Nueva contraseña (mínimo 8)</label><input id="nvP" type="password" autocomplete="new-password"></div>' +
      '<div class="acts"><button class="btn-r" data-a="nueva">Guardar</button></div>';
  }
  return h + '</div>';
}

async function accionLogin(a){
  S.msg = null;
  try{
    if(a === 'login'){
      var e = val('lgE').trim(), p = val('lgP');
      if(!e || !p){ S.msg = {t:'err', x:'Escribe tu correo y contraseña.'}; return pintar(); }
      var r = await sb.auth.signInWithPassword({email:e, password:p});
      if(r.error) throw r.error;
      marcarActividad();
      await entrar(); return;
    }
    if(a === 'alta'){
      var n = val('alN').trim(), em = val('alE').trim(), pw = val('alP'), c = val('alC').trim().toUpperCase();
      if(n.length < 2) throw new Error('Escribe tu nombre.');
      if(!/^\S+@\S+\.\S+$/.test(em)) throw new Error('Escribe un correo válido.');
      if(pw.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
      if(c.length < 6) throw new Error('Escribe el código de invitación.');
      var s = await sb.auth.signUp({email:em, password:pw, options:{data:{nombre:n, codigo:c}}});
      if(s.error) throw s.error;
      if(s.data && s.data.session){ await entrar(); return; }
      S.modo = 'login'; ok('Cuenta creada. Revisa tu correo para confirmarla y después inicia sesión.');
      return pintar();
    }
    if(a === 'olvido'){
      var eo = val('olE').trim();
      if(!/^\S+@\S+\.\S+$/.test(eo)) throw new Error('Escribe un correo válido.');
      var ro = await sb.auth.resetPasswordForEmail(eo, {redirectTo: location.origin + location.pathname});
      if(ro.error) throw ro.error;
      S.modo = 'login'; ok('Si el correo existe, te llegará un enlace para cambiar la contraseña.');
      return pintar();
    }
    if(a === 'nueva'){
      var np = val('nvP');
      if(np.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
      var rn = await sb.auth.updateUser({password:np});
      if(rn.error) throw rn.error;
      S.modo = 'login'; ok('Contraseña actualizada.');
      await entrar(); return;
    }
  }catch(err){ fallo(err); pintar(); }
}

/* ================= Pestañas ================= */
/* Pestañas agrupadas: arriba van los grupos y, debajo, las partes de cada grupo.
   [id de la vista, nombre, solo Administrador] */
var GRUPOS_TAB = [
  ['Pedidos',  [['enlinea','En línea'],['pedidos','Pedidos de pastel'],['vendido','Vendido hoy']]],
  ['Menú',     [['dia','Menú del día'],['bebidas','Bebidas'],['desayunos','Desayunos'],['bowls','Bowls']]],
  ['Pasteles', [['catalogo','Catálogo',1],['pasteles','Personalizador']]],
  ['Merch',    [['merch','Merch',1]]],
  ['Página',   [['pagina','Textos y fotos',1],['experiencias','Experiencias',1],['apariencia','Apariencia',1]]],
  ['Resumen',  [['resumen','Resumen',1],['historial','Historial de cambios',1]]],
  ['Ajustes',  [['equipo','Equipo',1],['sucursales','Sucursales',1],['banco','Datos bancarios',1],['espacio','Espacio',1]]]
];
function gruposVisibles(){
  return GRUPOS_TAB.map(function(g){ return [g[0], g[1].filter(function(t){ return S.admin || !t[2]; })]; })
    .filter(function(g){ return g[1].length; });
}
function tabsVisibles(){ return [].concat.apply([], gruposVisibles().map(function(g){ return g[1]; })); }

function pintarBarra(){
  var who = $('who'), tabs = $('tabs'), tin = $('tabsIn');
  if(!S.user || !S.perfil || !S.perfil.activo){
    who.innerHTML = S.user ? '<button data-a="salir">Salir</button>' : '';
    tabs.classList.add('hidden'); if($('subBar')) $('subBar').classList.add('hidden'); return;
  }
  var selSuc = S.misSucs.length > 1
    ? '<label class="suc-sel"><span>Sucursal</span><select id="sucSel" aria-label="Sucursal en la que trabajas">' + S.misSucs.map(function(id){ return '<option value="' + esc(id) + '"' + (id === S.suc ? ' selected' : '') + '>' + esc(sucNombre(id)) + '</option>'; }).join('') + '</select></label>'
    : (S.suc ? '<span class="suc-fija">' + esc(sucNombre(S.suc)) + '</span>' : '');
  who.innerHTML = selSuc + '<span>' + esc(S.perfil.nombre || '') + ' · <b>' + (S.admin ? 'Administrador' : 'Empleado') + '</b></span><button data-a="salir">Salir</button>';
  var grupos = gruposVisibles(), actual = null;
  tin.innerHTML = grupos.map(function(g){
    var dentro = g[1].some(function(t){ return t[0] === S.tab; });
    if(dentro) actual = g;
    var destino = dentro ? S.tab : g[1][0][0];
    var tieneLinea = g[1].some(function(t){ return t[0] === 'enlinea'; });
    var badge = (tieneLinea && S.nuevosEnLinea) ? ' <span class="nbadge" aria-label="' + S.nuevosEnLinea + ' nuevos">' + S.nuevosEnLinea + '</span>' : '';
    return '<button data-a="tab" data-t="' + destino + '" data-l="' + esc(g[0]) + '" class="' + (dentro ? 'on' : '') + '"' + (dentro ? ' aria-current="page"' : '') + '>' + esc(g[0]) + badge + '</button>'; }).join('');
  var sub = $('subTabs'), bar = $('subBar');
  if(!sub){   // sub-pestañas en su propia franja, debajo de la barra fija
    bar = document.createElement('div'); bar.id = 'subBar'; bar.className = 'subbar hidden';
    sub = document.createElement('div'); sub.id = 'subTabs'; sub.className = 'wrap'; bar.appendChild(sub);
    tabs.parentNode.insertBefore(bar, tabs.nextSibling);
  }
  if(actual && actual[1].length > 1){
    sub.innerHTML = actual[1].map(function(t){
      var badge = (t[0] === 'enlinea' && S.nuevosEnLinea) ? ' <span class="nbadge">' + S.nuevosEnLinea + '</span>' : '';
      return '<button data-a="tab" data-t="' + t[0] + '" data-l="' + esc(t[1]) + '" class="' + (S.tab === t[0] ? 'on' : '') + '">' + esc(t[1]) + badge + '</button>'; }).join('');
    bar.classList.remove('hidden');
  } else { sub.innerHTML = ''; bar.classList.add('hidden'); }
  var on = tin.querySelector('.on');   // en el celular, que el grupo actual siempre se vea
  if(on && (on.offsetLeft < tin.scrollLeft || on.offsetLeft + on.offsetWidth > tin.scrollLeft + tin.clientWidth)) tin.scrollLeft = Math.max(0, on.offsetLeft - 16);
  document.title = (S.nuevosEnLinea ? '(' + S.nuevosEnLinea + ') ' : '') + 'Panel · El Taller Repostería';
  tabs.classList.remove('hidden');
}

function pintar(){
  pintarBarra();
  var app = $('app');
  app.removeAttribute('aria-busy');
  if(!S.user){ app.innerHTML = loginHTML(); return; }
  if(!S.perfil || !S.perfil.activo){
    app.innerHTML = '<div class="login">' + msgHTML() + '<h2>Sin acceso</h2><p>Tu cuenta no está activa en el panel. Pide al Administrador que la revise.</p><div class="acts"><button class="btn-o" data-a="salir">Salir</button></div></div>';
    return;
  }
  var v = VISTAS[S.tab];
  // Si hubo un error, se conservan los datos que la persona ya escribió
  var prev = null;
  if(S.msg && S.msg.t === 'err'){
    prev = {};
    app.querySelectorAll('input[id],select[id],textarea[id]').forEach(function(el){
      if(el.type === 'file') return;
      prev[el.id] = (el.type === 'checkbox') ? el.checked : el.value;
    });
  }
  var aviso = (S.admin && S.alertaEspacio && S.tab !== 'espacio') ? '<div class="msg err" role="status">' + esc(S.alertaEspacio) + '</div>' : '';
  app.innerHTML = msgHTML() + aviso + (v ? v() : '');
  if(prev) Object.keys(prev).forEach(function(id){
    var el = document.getElementById(id); if(!el) return;
    if(el.type === 'checkbox') el.checked = prev[id]; else el.value = prev[id];
  });
}

async function cargarTab(){
  S.hoy = fechaMX();
  var f = CARGAS[S.tab];
  try{ if(f) await f(); }catch(e){ fallo(e); }
  pintar();
  if(S.admin && !S.espacioRev && window.__ET.revisarEspacio){ S.espacioRev = true; window.__ET.revisarEspacio(); }   // una vez por sesión
}

async function cargarCostosOk(){ S.costosOk = {}; }   // Costos se quitó del panel (los datos siguen guardados)
function claveDia(nombre){ return 'dia:' + String(nombre).trim().toLowerCase(); }
function costoTag(clave){
  return '';
}
function costoForm(clave, nombre, conGrande){
  return '<div class="inline"><b>Costo de materiales de ' + esc(nombre) + '</b>' +
    '<div class="' + (conGrande ? 'grid2' : '') + '">' +
    '<div class="fld"><label for="csC">' + (conGrande ? 'Costo chico' : 'Costo por pieza') + '</label><input id="csC" type="text" inputmode="decimal" placeholder="0.00"></div>' +
    (conGrande ? '<div class="fld"><label for="csG">Costo grande</label><input id="csG" type="text" inputmode="decimal" placeholder="0.00"></div>' : '') +
    '</div><div class="fld"><div class="note">Solo el Administrador ve este dato. Si ya había uno, se reemplaza.</div></div>' +
    '<div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="costoSave" data-k="' + esc(clave) + '" data-n="' + esc(nombre) + '" data-g="' + (conGrande ? 1 : 0) + '">Guardar costo</button></div></div>';
}
async function guardarCosto(clave, nombre, conGrande){
  var c = num(val('csC')), g = conGrande ? num(val('csG')) : NaN;
  if(isNaN(c) || c < 0) throw new Error('Escribe un costo válido (0 o más).');
  if(conGrande && val('csG') !== '' && (isNaN(g) || g < 0)) throw new Error('Costo grande inválido.');
  var r = await sb.rpc('et_capturar_costo', {p_clave: clave, p_nombre: nombre, p_costo: c, p_costo_grande: isNaN(g) ? null : g});
  if(r.error) throw r.error;
  S.costosOk[clave] = true; S.abierto = null;
  ok('Costo guardado para ' + nombre + '.');
}

/* ================= Menú del día ================= */
var CAT_DIA = [['pan','Pan'],['galletas','Galletas'],['especiales','Especiales']];
function catNombre(c){ var x = CAT_DIA.filter(function(z){ return z[0] === c; })[0]; return x ? x[1] : c; }

async function cargarDia(){
  var r = await sb.from('productos_dia').select('*').eq('fecha', S.hoy).eq('sucursal', S.suc).order('categoria').order('creado');
  if(r.error) throw r.error;
  S.dia = r.data || [];
  await cargarCostosOk();
  await cargarNombres();
}

function diaForm(p){
  var e = p || {};
  var k = p ? 'edDia' : 'nuevoDia';
  return '<div class="' + (p ? 'inline' : 'form') + '">' + (p ? '' : '<h3>Agregar producto de hoy</h3>') +
    '<div class="grid2">' +
    '<div class="fld"><label for="dCat">Categoría</label><select id="dCat">' + CAT_DIA.map(function(c){ return '<option value="' + c[0] + '"' + (e.categoria === c[0] ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('') + '</select></div>' +
    '<div class="fld"><label for="dNom">Nombre</label><input id="dNom" type="text" maxlength="80" value="' + esc(e.nombre) + '"></div>' +
    '<div class="fld"><label for="dPre">Precio</label><input id="dPre" type="text" inputmode="decimal" value="' + esc(e.precio) + '"></div>' +
    (p ? '' : '<div class="fld"><label for="dCan">Piezas de hoy</label><input id="dCan" type="number" min="0" step="1" inputmode="numeric" value=""></div>') +
    '</div>' +
    '<div class="fld"><label for="dDes">Descripción (opcional)</label><input id="dDes" type="text" maxlength="300" value="' + esc(e.descripcion) + '"></div>' +
    '<div class="fld"><label for="dFoto">' + (p && p.foto_path ? 'Cambiar foto' : 'Foto') + ' (opcional)</label><input id="dFoto" type="file" accept="image/*" capture="environment"><div class="note">Se reduce sola antes de subirla. "Traer productos de ayer" conserva la foto.</div></div>' +
    promoCampos(e) +
    '<div class="err-t" id="fErr"></div>' +
    '<div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="' + (p ? 'diaEdit' : 'diaNuevo') + '"' + (p ? ' data-id="' + p.id + '"' : '') + '>Guardar</button></div></div>';
}

function vistaDia(){
  var h = '<h2 style="margin-bottom:12px">Menú del día</h2>';
  h += '<div class="chips">' + [['todos','Todos']].concat(CAT_DIA).map(function(c){
    var n = c[0] === 'todos' ? S.dia.length : S.dia.filter(function(p){ return p.categoria === c[0]; }).length;
    return '<button data-a="fDia" data-c="' + c[0] + '" class="' + (S.filtroDia === c[0] ? 'on' : '') + '">' + c[1] + ' (' + n + ')</button>';
  }).join('') + '</div>';
  h += '<div class="ctl" style="margin-bottom:14px"><button class="btn-y" data-a="abrir" data-k="nuevoDia">+ Agregar producto</button><button class="btn-p" data-a="copiarAyer">Traer productos de ayer</button></div>';
  if(S.abierto === 'nuevoDia') h += diaForm(null);
  var items = S.dia.filter(function(p){ return S.filtroDia === 'todos' || p.categoria === S.filtroDia; });
  h += '<div class="box">';
  if(!items.length) h += '<div class="empty">Todavía no hay productos de hoy en esta categoría. Agrega el primero con su foto y cantidad.</div>';
  items.forEach(function(p){
    var ago = p.cantidad === 0;
    h += '<div class="row' + (p.disponible ? '' : ' off') + '">' + phHTML(p.nombre, p.foto_path) +
      '<div class="nm"><b>' + esc(p.nombre) + '</b><small>' + catNombre(p.categoria) + ' · ' + fm(p.precio) + '</small><small>' + costoTag(claveDia(p.nombre)) + ' ' + promoTag(p) + '</small></div>' +
      '<div class="ctl">' +
      '<button class="' + (p.disponible ? 'btn-r' : 'btn-o') + '" data-a="diaTog" data-id="' + p.id + '">' + (p.disponible ? 'Disponible' : 'No disponible') + '</button>';
    if(p.disponible){
      h += '<button class="st" data-a="diaMenos" data-id="' + p.id + '" aria-label="Quitar una pieza">−</button>' +
        '<input class="qty" type="number" min="0" step="1" inputmode="numeric" value="' + p.cantidad + '" data-a="diaQty" data-id="' + p.id + '" aria-label="Piezas de ' + esc(p.nombre) + '">' +
        '<button class="st" data-a="diaMas" data-id="' + p.id + '" aria-label="Agregar una pieza">+</button>' +
        (ago ? '<span class="tag r">Agotado</span>' : '<button class="btn-y" data-a="diaAgo" data-id="' + p.id + '">Agotado</button>');
    }
    if(p.promo_tipo) h += '<button class="btn-o btn-s" data-a="promoOff" data-t="productos_dia" data-id="' + p.id + '">Quitar promo</button>';
    h += '<button class="btn-p btn-s" data-a="abrir" data-k="ed:' + p.id + '">Editar</button>' +
      '<button class="btn-o btn-s" data-a="abrir" data-k="bo:' + p.id + '">Borrar</button></div>';
    if(S.abierto === 'ed:' + p.id) h += diaForm(p);
    if(S.abierto === 'co:' + p.id) h += costoForm(claveDia(p.nombre), p.nombre, false);
    if(S.abierto === 'bo:' + p.id) h += '<div class="inline">¿Borrar <b>' + esc(p.nombre) + '</b> del menú de hoy?<div class="acts"><button class="btn-o" data-a="cerrar">No</button><button class="btn-r" data-a="diaBorrar" data-id="' + p.id + '">Sí, borrar</button></div></div>';
    h += '</div>';
  });
  return h + '</div>';
}

function diaPorId(id){ return S.dia.filter(function(p){ return String(p.id) === String(id); })[0]; }
async function diaUpdate(id, cambios){
  var r = await sb.from('productos_dia').update(cambios).eq('id', id).select().single();
  if(r.error) throw r.error;
  var i = S.dia.findIndex(function(p){ return String(p.id) === String(id); });
  if(i >= 0) S.dia[i] = r.data;
}
async function diaNuevo(){
  var nombre = val('dNom').replace(/\s+/g,' ').trim(), precio = num(val('dPre')), cant = parseInt(val('dCan'), 10);
  var costo = val('dCos').trim() === '' ? null : num(val('dCos'));
  if(!nombre) throw new Error('Escribe el nombre.');
  if(!(precio > 0)) throw new Error('Escribe un precio mayor a cero.');
  if(!(cant >= 0)) throw new Error('Escribe cuántas piezas hay hoy.');
  if(costo !== null && (isNaN(costo) || costo < 0)) throw new Error('Costo inválido.');
  var promo = leerPromo(precio);
  var foto = await subirFoto('dFoto', 'dia/' + S.hoy);
  var r = await sb.from('productos_dia').insert(Object.assign({fecha:S.hoy, sucursal:S.suc, categoria:val('dCat'), nombre:nombre, precio:precio, cantidad:cant,
    descripcion: val('dDes').trim() || null, foto_path: foto, disponible:true}, promo)).select().single();
  if(r.error) throw r.error;
  S.dia.push(r.data);
  if(costo !== null){
    var c = await sb.rpc('et_capturar_costo', {p_clave:claveDia(nombre), p_nombre:nombre, p_costo:costo, p_costo_grande:null});
    if(c.error) throw c.error;
    S.costosOk[claveDia(nombre)] = true;
  }
  S.abierto = null; ok(nombre + ' ya aparece en el menú del día.');
}
async function diaEdit(id){
  var nombre = val('dNom').replace(/\s+/g,' ').trim(), precio = num(val('dPre'));
  if(!nombre) throw new Error('Escribe el nombre.');
  if(!(precio > 0)) throw new Error('Escribe un precio mayor a cero.');
  var cambios = Object.assign({categoria:val('dCat'), nombre:nombre, precio:precio, descripcion: val('dDes').trim() || null}, leerPromo(precio));
  var foto = await subirFoto('dFoto', 'dia/' + S.hoy);
  if(foto) cambios.foto_path = foto;
  await diaUpdate(id, cambios);
  S.abierto = null; ok('Cambios guardados.');
}
async function copiarAyer(){
  var ayer = sumarDias(S.hoy, -1);
  var r = await sb.from('productos_dia').select('categoria,nombre,descripcion,precio,foto_path').eq('fecha', ayer).eq('sucursal', S.suc);
  if(r.error) throw r.error;
  var hoyN = {}; S.dia.forEach(function(p){ hoyN[p.nombre.toLowerCase()] = 1; });
  var nuevos = (r.data || []).filter(function(p){ return !hoyN[p.nombre.toLowerCase()]; })
    .map(function(p){ return {fecha:S.hoy, sucursal:S.suc, categoria:p.categoria, nombre:p.nombre, descripcion:p.descripcion, precio:p.precio, foto_path:p.foto_path || null, cantidad:0, disponible:false}; });
  if(!nuevos.length){ ok('No hay productos de ayer para traer (o ya están todos).'); return; }
  var ins = await sb.from('productos_dia').insert(nuevos).select();
  if(ins.error) throw ins.error;
  S.dia = S.dia.concat(ins.data || []);
  ok('Se trajeron ' + nuevos.length + ' productos de ayer como "No disponible". Pon la cantidad y actívalos.');
}

/* Exponer para los demás bloques */
window.__ET = { sb:sb, S:S, $:$, esc:esc, fm:fm, num:num, val:val, checked:checked, fechaMX:fechaMX, sumarDias:sumarDias,
  fechaLarga:fechaLarga, horaMX:horaMX, fechaHoraMX:fechaHoraMX, fotoUrl:fotoUrl, phHTML:phHTML, amigable:amigable,
  ok:ok, fallo:fallo, subirFoto:subirFoto, costoTag:costoTag, costoForm:costoForm, guardarCosto:guardarCosto,
  cargarCostosOk:cargarCostosOk, claveDia:claveDia, catNombre:catNombre, CAT_DIA:CAT_DIA, pintar:pintar, cargarTab:cargarTab,
  pintarBarra:pintarBarra, cargarDia:cargarDia, diaPorId:diaPorId, diaUpdate:diaUpdate, diaNuevo:diaNuevo, diaEdit:diaEdit, copiarAyer:copiarAyer,
  accionLogin:accionLogin, salir:salir, iniciar:iniciar, vistaDia:vistaDia,
  sucNombre:sucNombre, sucActual:sucActual, cargarSucursales:cargarSucursales, cambiarSucursal:cambiarSucursal,
  promoTexto:promoTexto, promoDescuento:promoDescuento, promoCampos:promoCampos, promoTipoCambio:promoTipoCambio, leerPromo:leerPromo, promoTag:promoTag, cargarNombres:cargarNombres };
var VISTAS = {}, CARGAS = {};
window.__ET.VISTAS = VISTAS; window.__ET.CARGAS = CARGAS;
VISTAS.dia = vistaDia; CARGAS.dia = cargarDia;
})();

/* ================= Bloque 2: bebidas, pasteles, caja, pedidos, ventas y corte ================= */
(function(){
'use strict';
var E = window.__ET, sb = E.sb, S = E.S, esc = E.esc, fm = E.fm, num = E.num, val = E.val;

/* ---------- Menú de bebidas ---------- */
async function cargarMenu(){
  var r = await sb.from('menu_items').select('*').eq('sucursal', S.suc).order('orden').order('id');
  if(r.error) throw r.error;
  S.menu = r.data || [];
  await E.cargarCostosOk();
  await E.cargarNombres();
}
/* Cada producto del menú pertenece a un apartado: Bebidas, Desayunos o Bowls */
function grupoDe(m){ return (m.tipo === 'comida' || m.seccion === 'Desayunos') ? 'desayunos' : (m.tipo === 'bowl' || m.seccion === 'Bowls') ? 'bowls' : 'bebidas'; }
function grupoTab(){ return S.tab === 'desayunos' || S.tab === 'bowls' ? S.tab : 'bebidas'; }
var GRUPO_MENU = {
  bebidas:   {t:'Bebidas',   tipo:'bebida', sec:'',          ayuda:'Café, matcha, frappés, smoothies… Se ven en el apartado "Bebidas" de la página, separadas por sección.'},
  desayunos: {t:'Desayunos', tipo:'comida', sec:'Desayunos', ayuda:'Se ven en el apartado "Desayunos" de la página. Los que tienen foto también salen en "Recién salido del horno".'},
  bowls:     {t:'Bowls',     tipo:'bowl',   sec:'Bowls',     ayuda:'Se ven en el apartado "Bowls" de la página. Los que tienen foto también salen en "Recién salido del horno".'}
};
function menuDelGrupo(){ var g = grupoTab(); return S.menu.filter(function(m){ return grupoDe(m) === g; }); }
function secciones(){
  var s = []; menuDelGrupo().forEach(function(m){ if(s.indexOf(m.seccion) < 0) s.push(m.seccion); }); return s;
}
function menuForm(m){
  var G = GRUPO_MENU[grupoTab()], e = m || {seccion:G.sec, tipo:G.tipo};
  return '<div class="' + (m ? 'inline' : 'form') + '">' + (m ? '' : '<h3>Agregar a ' + G.t + '</h3>') +
    '<div class="grid2">' +
    '<div class="fld"><label for="mSec">Sección</label><input id="mSec" type="text" list="mSecL" maxlength="40" value="' + esc(e.seccion) + '"><datalist id="mSecL">' + secciones().map(function(s){ return '<option value="' + esc(s) + '">'; }).join('') + '</datalist></div>' +
    '<div class="fld"><label for="mNom">Nombre</label><input id="mNom" type="text" maxlength="80" value="' + esc(e.nombre) + '"></div>' +
    '<div class="fld"><label for="mPre">Precio (chico o único)</label><input id="mPre" type="text" inputmode="decimal" value="' + esc(e.precio) + '"></div>' +
    '<div class="fld"><label for="mPg">Precio grande (opcional)</label><input id="mPg" type="text" inputmode="decimal" value="' + esc(e.precio_grande) + '"></div>' +
    '<div class="fld"><label for="mTip">Tipo</label><select id="mTip"><option value="bebida"' + (e.tipo !== 'bowl' && e.tipo !== 'comida' ? ' selected' : '') + '>Bebida</option><option value="bowl"' + (e.tipo === 'bowl' ? ' selected' : '') + '>Bowl</option><option value="comida"' + (e.tipo === 'comida' ? ' selected' : '') + '>Desayuno / comida</option></select></div>' +
    '</div>' +
    '<div class="fld"><label for="mDes">Descripción (opcional)</label><input id="mDes" type="text" maxlength="300" value="' + esc(e.descripcion) + '"></div>' +
    '<div class="fld"><label for="mFoto">' + (m && m.foto_path ? 'Cambiar foto' : 'Foto') + ' (opcional)</label><input id="mFoto" type="file" accept="image/*"></div>' +
    E.promoCampos(e) + '<div class="fld"><div class="note">Con "Precio especial", el precio grande no cambia.</div></div>' +
    '<div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="' + (m ? 'menuEdit' : 'menuNuevo') + '"' + (m ? ' data-id="' + m.id + '"' : '') + '>Guardar</button></div></div>';
}
function vistaBebidas(){
  var G = GRUPO_MENU[grupoTab()], lista = menuDelGrupo();
  var h = '<h2 style="margin-bottom:6px">' + G.t + '</h2><p style="margin:0 0 14px;color:#5c4f4c">' + G.ayuda + ' Para mover un producto a otro apartado, cambia su "Tipo".</p>' +
    '<div class="ctl" style="margin-bottom:14px"><button class="btn-y" data-a="abrir" data-k="nuevoMenu">+ Agregar producto</button></div>';
  if(S.abierto === 'nuevoMenu') h += menuForm(null);
  secciones().forEach(function(sec){
    h += '<div class="box"><h3>' + esc(sec) + '</h3>';
    lista.filter(function(m){ return m.seccion === sec; }).forEach(function(m){
      var k = 'menu:' + m.id;
      h += '<div class="row' + (m.activo ? '' : ' off') + '">' + E.phHTML(m.nombre, m.foto_path) +
        '<div class="nm"><b>' + esc(m.nombre) + '</b><small>' + fm(m.precio) + (m.precio_grande ? ' · grande ' + fm(m.precio_grande) : '') + '</small><small>' + E.costoTag(k) + ' ' + E.promoTag(m) + '</small></div>' +
        '<div class="ctl"><button class="' + (m.activo ? 'btn-r' : 'btn-o') + ' btn-s" data-a="menuTog" data-id="' + m.id + '">' + (m.activo ? 'En el menú' : 'Oculto') + '</button>' +
        (m.promo_tipo ? '<button class="btn-o btn-s" data-a="promoOff" data-t="menu_items" data-id="' + m.id + '">Quitar promo</button>' : '') +
        '<button class="btn-p btn-s" data-a="abrir" data-k="me:' + m.id + '">Editar</button></div>';
      if(S.abierto === 'me:' + m.id) h += menuForm(m);
      if(S.abierto === 'mc:' + m.id) h += E.costoForm(k, m.nombre, !!m.precio_grande);
      h += '</div>';
    });
    h += '</div>';
  });
  if(!lista.length) h += '<div class="box"><div class="empty">' + G.t + ' de ' + esc(E.sucNombre(S.suc)) + ': todavía no hay productos.' + (S.admin ? ' En la pestaña Sucursales puedes copiar el menú de otra sucursal.' : ' Pide al Administrador que lo copie de otra sucursal, o agrega los productos.') + '</div></div>';
  return h;
}
function menuDatos(){
  var sec = val('mSec').replace(/\s+/g,' ').trim(), nom = val('mNom').replace(/\s+/g,' ').trim();
  var p = num(val('mPre')), g = val('mPg').trim() === '' ? null : num(val('mPg'));
  if(!sec) throw new Error('Escribe la sección (por ejemplo: Café caliente o Desayunos).');
  if(!nom) throw new Error('Escribe el nombre.');
  if(!(p > 0)) throw new Error('Escribe un precio mayor a cero.');
  if(g !== null && !(g > 0)) throw new Error('El precio grande debe ser mayor a cero o quedar vacío.');
  return Object.assign({seccion:sec, nombre:nom, precio:p, precio_grande:g, tipo:val('mTip'), descripcion: val('mDes').trim() || null}, E.leerPromo(p));
}
async function menuNuevo(){
  var d = menuDatos();
  var foto = await E.subirFoto('mFoto', 'menu/items');
  if(foto) d.foto_path = foto;
  d.orden = S.menu.length + 1; d.sucursal = S.suc;
  var r = await sb.from('menu_items').insert(d).select().single();
  if(r.error) throw (/duplicate/i.test(r.error.message) ? new Error('Ya existe ' + d.nombre + ' en ' + d.seccion + '.') : r.error);
  S.menu.push(r.data); S.abierto = null; E.ok(d.nombre + ' agregado al menú.');
}
async function menuEdit(id){
  var d = menuDatos();
  var foto = await E.subirFoto('mFoto', 'menu/items');
  if(foto) d.foto_path = foto;
  var r = await sb.from('menu_items').update(d).eq('id', id).select().single();
  if(r.error) throw r.error;
  S.menu = S.menu.map(function(m){ return m.id === r.data.id ? r.data : m; });
  S.abierto = null; E.ok('Cambios guardados.');
}
async function menuTog(id){
  var m = S.menu.filter(function(x){ return String(x.id) === String(id); })[0]; if(!m) return;
  var r = await sb.from('menu_items').update({activo: !m.activo}).eq('id', id).select().single();
  if(r.error) throw r.error;
  S.menu = S.menu.map(function(x){ return x.id === r.data.id ? r.data : x; });
}

/* ---------- Pasteles (personalizador) ---------- */
var PASOS = [['base','Bizcochos'],['relleno','Rellenos'],['cobertura','Coberturas'],['tamano','Tamaños'],['decoracion','Decoración'],['color','Colores'],['extras','Extras y toppings']];
async function cargarPasteles(){
  var r = await sb.from('pastel_opciones').select('*').order('paso').order('orden').order('id');
  if(r.error) throw r.error;
  S.opc = r.data || [];
  var a = await sb.from('ajustes').select('clave,valor');
  if(a.error) throw a.error;
  S.ajustes = {}; (a.data || []).forEach(function(x){ S.ajustes[x.clave] = x.valor; });
  await E.cargarCostosOk();
}
function opcForm(o, paso){
  var e = o || {};
  return '<div class="' + (o ? 'inline' : 'form') + '">' + (o ? '' : '<h3>Agregar a ' + esc(PASOS.filter(function(p){ return p[0] === paso; })[0][1]) + '</h3>') +
    '<div class="grid2">' +
    '<div class="fld"><label for="oNom">Nombre</label><input id="oNom" type="text" maxlength="80" value="' + esc(e.nombre) + '"></div>' +
    '<div class="fld"><label for="oPre">Precio que se suma (vacío = a cotizar)</label><input id="oPre" type="text" inputmode="decimal" value="' + esc(e.precio) + '"></div>' +
    '</div>' +
    '<div class="fld"><label for="oDes">Descripción (opcional)</label><input id="oDes" type="text" maxlength="300" value="' + esc(e.descripcion) + '"></div>' +
    '<div class="fld"><label><input id="oTem" type="checkbox"' + (e.temporada ? ' checked' : '') + '> De temporada</label></div>' +
    '<div class="fld"><label for="oFoto">' + (o && o.foto_path ? 'Cambiar foto' : 'Foto') + ' (opcional)</label><input id="oFoto" type="file" accept="image/*"></div>' +
    '<div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="' + (o ? 'opcEdit' : 'opcNuevo') + '" ' + (o ? 'data-id="' + o.id + '"' : 'data-p="' + paso + '"') + '>Guardar</button></div></div>';
}
function vistaPasteles(){
  var base = S.ajustes.pastel_base;
  var h = '<h2 style="margin-bottom:6px">Personalizador de pasteles</h2><p style="margin:0 0 14px;color:#5c4f4c">Estas opciones arman el personalizador del sitio. El precio de un pastel = precio base + lo que suma cada opción elegida. Si falta algún precio, el sitio pide cotizar por WhatsApp.</p>';
  h += '<div class="box"><div class="row"><div class="nm"><b>Precio base del pastel</b><small>Se suma siempre</small></div><span class="money">' + (base == null ? 'Sin precio' : fm(base)) + '</span>' +
    '<button class="btn-p btn-s" data-a="abrir" data-k="base">Cambiar</button></div>';
  if(S.abierto === 'base') h += '<div class="inline"><div class="fld"><label for="bPre">Precio base</label><input id="bPre" type="text" inputmode="decimal" value="' + esc(base) + '"></div><div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="baseSave">Guardar</button></div></div>';
  h += '</div>';
  PASOS.forEach(function(p){
    var ops = S.opc.filter(function(o){ return o.paso === p[0]; });
    h += '<div class="box"><h3>' + p[1] + ' <span class="tag">' + ops.length + '</span></h3>' +
      '<div class="in" style="padding-top:6px"><button class="btn-y btn-s" data-a="abrir" data-k="no:' + p[0] + '">+ Agregar</button></div>';
    if(S.abierto === 'no:' + p[0]) h += '<div style="padding:0 16px 12px">' + opcForm(null, p[0]) + '</div>';
    ops.forEach(function(o){
      var k = 'opcion:' + o.id;
      h += '<div class="row' + (o.activo ? '' : ' off') + '">' + E.phHTML(o.nombre, o.foto_path) +
        '<div class="nm"><b>' + esc(o.nombre) + (o.temporada ? ' <span class="tag y">De temporada</span>' : '') + '</b><small>' + (o.precio == null ? 'Sin precio' : '+' + fm(o.precio)) + '</small><small>' + E.costoTag(k) + '</small></div>' +
        '<div class="ctl"><button class="' + (o.activo ? 'btn-r' : 'btn-o') + ' btn-s" data-a="opcTog" data-id="' + o.id + '">' + (o.activo ? 'Visible' : 'Apagado') + '</button>' +
        '<button class="btn-p btn-s" data-a="abrir" data-k="oe:' + o.id + '">Editar</button></div>';
      if(S.abierto === 'oe:' + o.id) h += opcForm(o);
      if(S.abierto === 'oc:' + o.id) h += E.costoForm(k, o.nombre, false);
      h += '</div>';
    });
    h += '</div>';
  });
  return h;
}
function opcDatos(){
  var nom = val('oNom').replace(/\s+/g,' ').trim();
  var p = val('oPre').trim() === '' ? null : num(val('oPre'));
  if(!nom) throw new Error('Escribe el nombre.');
  if(p !== null && (isNaN(p) || p < 0)) throw new Error('El precio debe ser 0 o más, o quedar vacío.');
  return {nombre:nom, precio:p, descripcion: val('oDes').trim() || null, temporada: E.checked('oTem')};
}
async function opcNuevo(paso){
  var d = opcDatos(); d.paso = paso;
  var costo = val('oCos').trim() === '' ? null : num(val('oCos'));
  if(costo !== null && (isNaN(costo) || costo < 0)) throw new Error('Costo inválido.');
  var foto = await E.subirFoto('oFoto', 'menu/opciones'); if(foto) d.foto_path = foto;
  d.orden = S.opc.filter(function(o){ return o.paso === paso; }).length + 1;
  var r = await sb.from('pastel_opciones').insert(d).select().single();
  if(r.error) throw (/duplicate/i.test(r.error.message) ? new Error('Ya existe "' + d.nombre + '" en ese paso.') : r.error);
  S.opc.push(r.data);
  if(costo !== null){
    var c = await sb.rpc('et_capturar_costo', {p_clave:'opcion:' + r.data.id, p_nombre:d.nombre, p_costo:costo, p_costo_grande:null});
    if(c.error) throw c.error; S.costosOk['opcion:' + r.data.id] = true;
  }
  S.abierto = null; E.ok(d.nombre + ' agregado al personalizador.');
}
async function opcEdit(id){
  var d = opcDatos();
  var foto = await E.subirFoto('oFoto', 'menu/opciones'); if(foto) d.foto_path = foto;
  var r = await sb.from('pastel_opciones').update(d).eq('id', id).select().single();
  if(r.error) throw r.error;
  S.opc = S.opc.map(function(o){ return o.id === r.data.id ? r.data : o; });
  S.abierto = null; E.ok('Cambios guardados.');
}
async function opcTog(id){
  var o = S.opc.filter(function(x){ return String(x.id) === String(id); })[0]; if(!o) return;
  var r = await sb.from('pastel_opciones').update({activo: !o.activo}).eq('id', id).select().single();
  if(r.error) throw r.error;
  S.opc = S.opc.map(function(x){ return x.id === r.data.id ? r.data : x; });
}
async function baseSave(){
  var v = val('bPre').trim() === '' ? null : num(val('bPre'));
  if(v !== null && !(v >= 0)) throw new Error('Precio inválido.');
  var r = await sb.from('ajustes').update({valor:v}).eq('clave','pastel_base').select();
  if(r.error) throw r.error;
  if(!r.data || !r.data.length) throw new Error('No tienes permiso para cambiarlo.');
  S.ajustes.pastel_base = v; S.abierto = null; E.ok('Precio base guardado.');
}

/* ---------- Caja ---------- */
async function cargarCaja(){
  var a = await sb.from('productos_dia').select('*').eq('fecha', S.hoy).eq('sucursal', S.suc).eq('disponible', true).order('categoria').order('nombre');
  if(a.error) throw a.error;
  var b = await sb.from('menu_items').select('*').eq('sucursal', S.suc).eq('activo', true).order('orden');
  if(b.error) throw b.error;
  var c = await sb.rpc('et_dia_cerrado', {p_fecha: S.hoy, p_suc: S.suc});
  S.dia = a.data || []; S.menu = b.data || []; S.cerrado = !c.error && c.data === true;
}
function precioLinea(l){
  if(l.origen === 'dia'){ var d = E.diaPorId(l.id); return d ? d.precio : 0; }
  var m = S.menu.filter(function(x){ return x.id === l.id; })[0];
  if(!m) return 0;
  return l.tamano === 'g' && m.precio_grande ? m.precio_grande : m.precio;
}
function prodLinea(l){ return l.origen === 'dia' ? E.diaPorId(l.id) : S.menu.filter(function(x){ return x.id === l.id; })[0]; }
function subLinea(l){ var pu = precioLinea(l); return pu * l.cantidad - E.promoDescuento(prodLinea(l), pu, l.cantidad, l.tamano); }
function totalTicket(){ return S.ticket.reduce(function(s, l){ return s + subLinea(l); }, 0); }
function vistaCaja(){
  var h = '<h2 style="margin-bottom:12px">Caja</h2>';
  if(S.cerrado) h += '<div class="msg info">El día ya se cerró con el corte de caja. No se pueden registrar más ventas hoy.</div>';
  if(S.ultimo) h += '<div class="msg ok">Venta #' + S.ultimo.id + ' cobrada: <b>' + fm(S.ultimo.total) + '</b> en ' + esc(S.ultimo.metodo) + '.</div>';
  h += '<div class="caja"><div class="box">' +
    '<div class="in" style="padding-bottom:0"><div class="chips" style="margin-bottom:10px">' +
    '<button data-a="fCaja" data-c="dia" class="' + (S.filtroCaja === 'dia' ? 'on' : '') + '">Menú del día</button>' +
    '<button data-a="fCaja" data-c="menu" class="' + (S.filtroCaja === 'menu' ? 'on' : '') + '">Bebidas y bowls</button></div>' +
    '<div class="fld" style="margin-top:0"><input id="cBus" type="search" placeholder="Buscar producto" value="' + esc(S.buscaCaja) + '" aria-label="Buscar producto"></div></div>' +
    '<div class="prods" id="cProds">' + prodsHTML() + '</div></div>';
  h += '<div class="ticket" id="cTicket">' + ticketHTML() + '</div></div>';
  return h;
}
function prodsHTML(){
  var q = S.buscaCaja.trim().toLowerCase(), h = '';
  if(S.filtroCaja === 'dia'){
    var ds = S.dia.filter(function(p){ return !q || p.nombre.toLowerCase().indexOf(q) >= 0; });
    if(!ds.length) return '<div class="empty">No hay productos del día disponibles.</div>';
    ds.forEach(function(p){
      var z = p.cantidad === 0;
      h += '<button class="pb' + (z ? ' z' : '') + '" data-a="add" data-o="dia" data-id="' + p.id + '"' + (z || S.cerrado ? ' disabled' : '') + '><b>' + esc(p.nombre) + '</b><span class="p">' + fm(p.precio) + '</span>' + (p.promo_tipo ? '<span class="tag r">' + esc(E.promoTexto(p)) + '</span>' : '') + '<small>' + (z ? 'Agotado' : 'Quedan ' + p.cantidad) + '</small></button>';
    });
  } else {
    var ms = S.menu.filter(function(m){ return !q || m.nombre.toLowerCase().indexOf(q) >= 0 || m.seccion.toLowerCase().indexOf(q) >= 0; });
    if(!ms.length) return '<div class="empty">Sin resultados.</div>';
    ms.forEach(function(m){
      if(m.precio_grande){
        h += '<div class="pb"><b>' + esc(m.nombre) + '</b><small>' + esc(m.seccion) + '</small>' + (m.promo_tipo ? '<span class="tag r">' + esc(E.promoTexto(m)) + '</span>' : '') + '<div class="pb-sz">' +
          '<button data-a="add" data-o="menu" data-t="ch" data-id="' + m.id + '"' + (S.cerrado ? ' disabled' : '') + '>Ch ' + fm(m.precio) + '</button>' +
          '<button data-a="add" data-o="menu" data-t="g" data-id="' + m.id + '"' + (S.cerrado ? ' disabled' : '') + '>G ' + fm(m.precio_grande) + '</button></div></div>';
      } else {
        h += '<button class="pb" data-a="add" data-o="menu" data-id="' + m.id + '"' + (S.cerrado || m.precio == null ? ' disabled' : '') + '><b>' + esc(m.nombre) + '</b><span class="p">' + fm(m.precio) + '</span>' + (m.promo_tipo ? '<span class="tag r">' + esc(E.promoTexto(m)) + '</span>' : '') + '<small>' + esc(m.seccion) + '</small></button>';
      }
    });
  }
  return h;
}
function nombreLinea(l){
  if(l.origen === 'dia'){ var d = E.diaPorId(l.id); return d ? d.nombre : '?'; }
  var m = S.menu.filter(function(x){ return x.id === l.id; })[0];
  return (m ? m.nombre : '?') + (m && m.precio_grande ? (l.tamano === 'g' ? ' (G)' : ' (Ch)') : '');
}
function ticketHTML(){
  var h = '<h3 style="margin-bottom:6px">Ticket</h3>';
  if(!S.ticket.length) h += '<p style="color:#5c4f4c;font-size:14px">Toca un producto para agregarlo.</p>';
  S.ticket.forEach(function(l, i){
    var pr = prodLinea(l), des = E.promoDescuento(pr, precioLinea(l), l.cantidad, l.tamano);
    h += '<div class="tl"><span class="n">' + esc(nombreLinea(l)) + (pr && pr.promo_tipo ? '<br><small style="color:#8f1c21">Promo ' + esc(E.promoTexto(pr)) + (des > 0 ? ': −' + fm(des) : ' (aún no aplica)') + '</small>' : '') + '</span><button data-a="tMenos" data-i="' + i + '" aria-label="Quitar uno">−</button><b>' + l.cantidad + '</b><button data-a="tMas" data-i="' + i + '" aria-label="Agregar uno">+</button><span class="m">' + fm(subLinea(l)) + '</span></div>';
  });
  h += '<div class="tot"><span>Total</span><span>' + fm(totalTicket()) + '</span></div>' +
    '<div class="pay">' + [['efectivo','Efectivo'],['tarjeta','Tarjeta'],['transferencia','Transferencia']].map(function(p){
      return '<button data-a="pago" data-p="' + p[0] + '" class="' + (S.pago === p[0] ? 'on' : '') + '">' + p[1] + '</button>'; }).join('') + '</div>' +
    '<div class="err-t" id="cErr"></div>' +
    '<div class="acts"><button class="btn-o" data-a="tVaciar"' + (S.ticket.length ? '' : ' disabled') + '>Vaciar</button><button class="btn-r" data-a="cobrar"' + (S.ticket.length && !S.cerrado ? '' : ' disabled') + '>Cobrar ' + fm(totalTicket()) + '</button></div>';
  return h;
}
function repintarCaja(){ var p = E.$('cProds'), t = E.$('cTicket'); if(p) p.innerHTML = prodsHTML(); if(t) t.innerHTML = ticketHTML(); }
function agregar(origen, id, tamano){
  id = Number(id);
  var l = S.ticket.filter(function(x){ return x.origen === origen && x.id === id && (x.tamano || null) === (tamano || null); })[0];
  if(origen === 'dia'){
    var d = E.diaPorId(id); var ya = l ? l.cantidad : 0;
    if(!d || ya >= d.cantidad){ var e = E.$('cErr'); if(e) e.textContent = 'Solo quedan ' + (d ? d.cantidad : 0) + ' de ' + (d ? d.nombre : 'ese producto') + '.'; return; }
  }
  if(l) l.cantidad++; else S.ticket.push({origen:origen, id:id, tamano: tamano || null, cantidad:1});
  S.ultimo = null; repintarCaja();
}
async function cobrar(){
  var items = S.ticket.map(function(l){ var o = {origen:l.origen, id:l.id, cantidad:l.cantidad}; if(l.tamano) o.tamano = l.tamano; return o; });
  var r = await sb.rpc('et_registrar_venta', {p_items: items, p_metodo: S.pago, p_suc: S.suc});
  if(r.error) throw r.error;
  var row = Array.isArray(r.data) ? r.data[0] : r.data;
  S.ultimo = {id: row.venta_id, total: row.total, metodo: S.pago};
  S.ticket = [];
  await cargarCaja();
}

/* ---------- Pedidos de pastel ---------- */
async function cargarPedidos(){
  var r = await sb.from('pedidos_pastel').select('*').eq('estado','pendiente').eq('sucursal', S.suc).order('fecha_entrega');
  if(r.error) throw r.error;
  S.pedidos = r.data || [];
}
function vistaPedidos(){
  var h = '<h2 style="margin-bottom:12px">Pedidos de pastel</h2>' +
    '<div class="ctl" style="margin-bottom:14px"><button class="btn-y" data-a="abrir" data-k="nuevoPed">+ Nuevo pedido con anticipo</button></div>';
  if(S.abierto === 'nuevoPed'){
    h += '<div class="form"><h3>Nuevo pedido</h3><div class="grid2">' +
      '<div class="fld"><label for="pCli">Cliente</label><input id="pCli" type="text" maxlength="80"></div>' +
      '<div class="fld"><label for="pTel">Teléfono (opcional)</label><input id="pTel" type="tel" maxlength="20" inputmode="tel"></div>' +
      '<div class="fld"><label for="pEnt">Fecha de entrega</label><input id="pEnt" type="date" min="' + S.hoy + '"></div>' +
      '<div class="fld"><label for="pTot">Total del pedido</label><input id="pTot" type="text" inputmode="decimal"></div>' +
      '<div class="fld"><label for="pAnt">Anticipo que deja hoy</label><input id="pAnt" type="text" inputmode="decimal"></div>' +
      '<div class="fld"><label for="pMet">Pagó con</label><select id="pMet"><option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option><option value="transferencia">Transferencia</option></select></div>' +
      '</div><div class="fld"><label for="pDes">Pastel (sabor, tamaño, decoración)</label><textarea id="pDes" maxlength="300"></textarea></div>' +
      '<div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="pedNuevo">Registrar pedido</button></div></div>';
  }
  h += '<div class="box"><h3>Con saldo pendiente</h3>';
  if(!S.pedidos || !S.pedidos.length) h += '<div class="empty">No hay pedidos pendientes.</div>';
  (S.pedidos || []).forEach(function(p){
    var saldo = p.total - p.pagado;
    h += '<div class="row"><div class="nm"><b>' + esc(p.cliente) + (p.telefono ? ' · ' + esc(p.telefono) : '') + '</b><small>' + esc(p.descripcion) + '</small><small>Entrega: ' + E.fechaLarga(p.fecha_entrega) + ' · Total ' + fm(p.total) + ' · Pagado ' + fm(p.pagado) + '</small></div>' +
      '<span class="money">Saldo ' + fm(saldo) + '</span><button class="btn-y btn-s" data-a="abrir" data-k="sal:' + p.id + '">Cobrar saldo</button></div>';
    if(S.abierto === 'sal:' + p.id){
      h += '<div class="inline">Cobrar <b>' + fm(saldo) + '</b> a ' + esc(p.cliente) + ' con: <div class="pay" style="margin-top:8px">' +
        [['efectivo','Efectivo'],['tarjeta','Tarjeta'],['transferencia','Transferencia']].map(function(m){ return '<button data-a="salCobrar" data-id="' + p.id + '" data-p="' + m[0] + '">' + m[1] + '</button>'; }).join('') +
        '</div><div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button></div></div>';
    }
  });
  return h + '</div>';
}
async function pedNuevo(){
  var cli = val('pCli').trim(), tot = num(val('pTot')), ant = num(val('pAnt')), ent = val('pEnt'), des = val('pDes').trim();
  if(!cli) throw new Error('Escribe el nombre del cliente.');
  if(!des) throw new Error('Describe el pastel.');
  if(!ent) throw new Error('Elige la fecha de entrega.');
  if(!(tot > 0)) throw new Error('Escribe el total del pedido.');
  if(!(ant > 0) || ant > tot) throw new Error('El anticipo debe ser mayor a cero y no pasar del total.');
  var r = await sb.rpc('et_registrar_pedido', {p_cliente:cli, p_telefono:val('pTel').trim(), p_descripcion:des, p_entrega:ent, p_total:tot, p_anticipo:ant, p_metodo:val('pMet'), p_suc:S.suc});
  if(r.error) throw r.error;
  S.abierto = null; E.ok('Pedido registrado con anticipo de ' + fm(ant) + '.');
  await cargarPedidos();
}
async function salCobrar(id, metodo){
  var r = await sb.rpc('et_cobrar_saldo', {p_pedido: Number(id), p_metodo: metodo});
  if(r.error) throw r.error;
  S.abierto = null; E.ok('Saldo cobrado: ' + fm(r.data) + '.');
  await cargarPedidos();
}

/* ---------- Ventas de hoy ---------- */
async function cargarVentas(){
  var r = await sb.from('ventas').select('*, venta_items(nombre,cantidad,tamano,subtotal,promo)').eq('fecha', S.hoy).eq('sucursal', S.suc).order('id', {ascending:false});
  if(r.error) throw r.error;
  S.ventas = r.data || [];
  var c = await sb.rpc('et_dia_cerrado', {p_fecha: S.hoy, p_suc: S.suc});
  S.cerrado = !c.error && c.data === true;
}
var TIPO = {venta:'Venta', anticipo:'Anticipo de pastel', saldo:'Saldo de pastel'};
function vistaVentas(){
  var h = '<h2 style="margin-bottom:12px">Ventas de hoy</h2>';
  if(S.cerrado) h += '<div class="msg info">El día ya se cerró: los tickets están bloqueados.</div>';
  h += '<div class="box">';
  if(!S.ventas.length) h += '<div class="empty">Todavía no hay ventas hoy.</div>';
  S.ventas.forEach(function(v){
    var can = v.estado === 'cancelada';
    var det = v.tipo === 'venta' ? (v.venta_items || []).map(function(i){ return i.cantidad + ' ' + i.nombre + (i.tamano === 'g' ? ' (G)' : i.tamano === 'ch' ? ' (Ch)' : '') + (i.promo ? ' [' + i.promo + ']' : ''); }).join(', ') : TIPO[v.tipo];
    h += '<div class="row' + (can ? ' off' : '') + '"><div class="nm"><b>#' + v.id + ' · ' + E.horaMX(v.creada) + ' <span class="tag ' + (can ? 'g' : 'y') + '">' + (can ? 'Cancelada' : 'Cobrada') + '</span></b><small>' + esc(det) + '</small>' +
      (can ? '<small>Motivo: ' + esc(v.motivo_cancel) + '</small>' : '') + '</div>' +
      '<span class="money" style="' + (can ? 'text-decoration:line-through;color:#6b5f5c' : '') + '">' + fm(v.total) + '</span><small>' + esc(v.metodo) + '</small>' +
      (!can && !S.cerrado ? '<button class="btn-o btn-s" data-a="abrir" data-k="cv:' + v.id + '">Cancelar</button>' : '') + '</div>';
    if(S.abierto === 'cv:' + v.id){
      h += '<div class="inline"><div class="fld"><label for="cvM">Motivo de la cancelación</label><select id="cvM"><option value="">Elige un motivo</option><option>Me equivoqué de producto</option><option>El cliente se arrepintió</option><option>Error en el cobro</option><option value="otro">Otro</option></select></div>' +
        '<div class="fld"><label for="cvO">Detalle (si elegiste "Otro")</label><input id="cvO" type="text" maxlength="200"></div>' +
        '<div class="fld"><div class="note">Para corregir: cancela y vuelve a cobrar en Caja. Las piezas regresan al menú del día. Todo queda registrado.</div></div>' +
        '<div class="acts"><button class="btn-o" data-a="cerrar">Volver</button><button class="btn-r" data-a="cvOk" data-id="' + v.id + '">Cancelar venta</button></div></div>';
    }
  });
  return h + '</div>';
}
async function cvOk(id){
  var m = val('cvM'); if(m === 'otro') m = val('cvO').trim();
  if(!m || m.length < 3) throw new Error('Elige o escribe el motivo.');
  var r = await sb.rpc('et_cancelar_venta', {p_venta: Number(id), p_motivo: m});
  if(r.error) throw r.error;
  S.abierto = null; E.ok('Venta #' + id + ' cancelada.');
  await cargarVentas();
}

/* ---------- Corte de caja ---------- */
async function cargarCorte(){
  var r = await sb.rpc('et_resumen_caja', {p_suc: S.suc});
  if(r.error) throw r.error;
  S.caja = Array.isArray(r.data) ? r.data[0] : r.data;
  S.corteHoy = null;
  if(S.caja && S.caja.cerrado){
    var c = await sb.from('cortes').select('*').eq('fecha', S.hoy).eq('sucursal', S.suc).maybeSingle();
    if(!c.error) S.corteHoy = c.data;
  }
}
function vistaCorte(){
  var c = S.caja || {efectivo:0, tarjeta:0, transferencia:0, fondo:0, cerrado:false};
  var h = '<h2 style="margin-bottom:12px">Corte de caja · ' + esc(E.sucNombre(S.suc)) + '</h2>';
  if(c.cerrado && S.corteHoy){
    var d = Number(S.corteHoy.diferencia);
    h += '<div class="box"><div class="in"><h3>Día cerrado</h3>' +
      '<p>Esperado: <b>' + fm(S.corteHoy.esperado) + '</b> · Contado: <b>' + fm(S.corteHoy.contado) + '</b></p>' +
      '<p class="money">' + (d === 0 ? 'Cuadra, sin diferencia' : (d > 0 ? 'Sobran ' + fm(d) : 'Faltan ' + fm(-d))) + '</p>' +
      (S.corteHoy.nota ? '<p>Nota: ' + esc(S.corteHoy.nota) + '</p>' : '') +
      '<p style="color:#5c4f4c">Solo el Administrador puede reabrir el día.</p></div></div>';
    return h;
  }
  h += '<div class="box"><div class="in">' +
    '<table><tr><td>Fondo inicial</td><td><b>' + fm(c.fondo) + '</b></td></tr>' +
    '<tr><td>Ventas y cobros en efectivo</td><td><b>+ ' + fm(c.efectivo) + '</b></td></tr>' +
    '<tr><td>Tarjeta (no va en la caja)</td><td>' + fm(c.tarjeta) + '</td></tr>' +
    '<tr><td>Transferencia (no va en la caja)</td><td>' + fm(c.transferencia) + '</td></tr></table>' +
    '<div class="grid2"><div class="fld"><label for="coR">Retiros o gastos pagados de la caja</label><input id="coR" type="text" inputmode="decimal" value="0"></div>' +
    '<div class="fld"><label for="coC">Efectivo que contaste</label><input id="coC" type="text" inputmode="decimal"></div></div>' +
    '<p class="money" id="coEsp"></p>' +
    '<div class="fld"><label for="coN">Nota (obligatoria si hay diferencia)</label><input id="coN" type="text" maxlength="300"></div>' +
    '<div class="acts"><button class="btn-r" data-a="corteOk">Confirmar y cerrar el día</button></div>' +
    '<div class="fld"><div class="note">Al cerrar, ya no se pueden cobrar ni cancelar ventas de hoy.</div></div></div></div>';
  return h;
}
function actualizarEsperado(){
  var c = S.caja || {}; var r = num(E.val('coR')); if(isNaN(r)) r = 0;
  var esp = Number(c.fondo || 0) + Number(c.efectivo || 0) - r;
  var el = E.$('coEsp'); if(!el) return;
  var cont = num(E.val('coC'));
  var t = 'Debería haber ' + fm(esp);
  if(!isNaN(cont)){ var d = Math.round((cont - esp) * 100) / 100; t += d === 0 ? ' · Cuadra' : (d > 0 ? ' · Sobran ' + fm(d) : ' · Faltan ' + fm(-d)); }
  el.textContent = t;
}
async function corteOk(){
  var r = num(val('coR')), c = num(val('coC'));
  if(isNaN(r) || r < 0) throw new Error('Retiros inválidos.');
  if(isNaN(c) || c < 0) throw new Error('Escribe el efectivo que contaste.');
  var x = await sb.rpc('et_registrar_corte', {p_retiros:r, p_contado:c, p_nota: val('coN').trim(), p_suc: S.suc});
  if(x.error) throw x.error;
  E.ok('Día cerrado. El corte quedó guardado.');
  await cargarCorte();
}

Object.assign(E.VISTAS, {bebidas:vistaBebidas, desayunos:vistaBebidas, bowls:vistaBebidas, pasteles:vistaPasteles, caja:vistaCaja, pedidos:vistaPedidos, ventas:vistaVentas, corte:vistaCorte});
Object.assign(E.CARGAS, {bebidas:cargarMenu, desayunos:cargarMenu, bowls:cargarMenu, pasteles:cargarPasteles, caja:cargarCaja, pedidos:cargarPedidos, ventas:cargarVentas, corte:cargarCorte});
Object.assign(E, {menuNuevo:menuNuevo, menuEdit:menuEdit, menuTog:menuTog, opcNuevo:opcNuevo, opcEdit:opcEdit, opcTog:opcTog, baseSave:baseSave,
  agregar:agregar, cobrar:cobrar, repintarCaja:repintarCaja, pedNuevo:pedNuevo, salCobrar:salCobrar, cvOk:cvOk, corteOk:corteOk,
  actualizarEsperado:actualizarEsperado, cargarCaja:cargarCaja});
})();

/* ================= Bloque 3: Administrador (resumen, costos, historial, equipo) ================= */
(function(){
'use strict';
var E = window.__ET, sb = E.sb, S = E.S, esc = E.esc, fm = E.fm, num = E.num, val = E.val;

async function todo(fabrica){
  var out = [], de = 0, paso = 1000;
  for(;;){
    var r = await fabrica().range(de, de + paso - 1);
    if(r.error) throw r.error;
    out = out.concat(r.data || []);
    if(!r.data || r.data.length < paso) break;
    de += paso;
  }
  return out;
}
function rango(){
  var h = S.hoy;
  if(S.periodo === 'hoy') return [h, h];
  if(S.periodo === 'ayer'){ var a = E.sumarDias(h, -1); return [a, a]; }
  if(S.periodo === '7') return [E.sumarDias(h, -6), h];
  if(S.periodo === '30') return [E.sumarDias(h, -29), h];
  if(S.periodo === 'mes') return [h.slice(0,8) + '01', h];
  var d = S.desde || h, x = S.hasta || h;
  return d <= x ? [d, x] : [x, d];
}
async function nombres(){
  var r = await sb.from('perfiles').select('id,nombre,rol,activo,sucursal').order('nombre');
  if(r.error) throw r.error;
  S.perfiles = r.data || [];
  S.nom = {}; S.perfiles.forEach(function(p){ S.nom[p.id] = p.nombre; });
}

/* ---------- Resumen ---------- */
async function cargarResumen(){
  var rg = rango();
  S.rg = rg;
  var suc = S.rsuc === 'todas' ? null : S.rsuc;
  S.rp = await todo(function(){
    var q = sb.from('pedidos').select('id,folio,fecha,cliente,total,pago,estado,motivo_cancel,sucursal,actualizado,pedido_items(nombre,cantidad,tamano,subtotal)')
      .gte('fecha', rg[0]).lte('fecha', rg[1]).in('estado', ['entregado','cancelado','vencido']);
    if(suc) q = q.eq('sucursal', suc);
    return q.order('id');
  });
  S.rv = await todo(function(){
    var q = sb.from('ventas').select('id,fecha,tipo,total,estado,sucursal').gte('fecha', rg[0]).lte('fecha', rg[1]).neq('tipo', 'venta');
    if(suc) q = q.eq('sucursal', suc);
    return q.order('id');
  });
  var pq = sb.from('pedidos_pastel').select('total,pagado').eq('estado','pendiente');
  if(suc) pq = pq.eq('sucursal', suc);
  var p = await pq;
  if(p.error) throw p.error; S.saldoPend = (p.data || []).reduce(function(s, x){ return s + (x.total - x.pagado); }, 0);
  await E.cargarSucursales();
}
function calc(){
  var R = {total:0, pedidos:0, piezas:0, pago:{tienda:0, transferencia:0}, dias:{}, prods:{}, porSuc:{}, perdidos:[], pasteles:0};
  S.rp.forEach(function(p){
    if(p.estado !== 'entregado'){ R.perdidos.push(p); return; }
    var t = Number(p.total);
    R.total += t; R.pedidos++; R.pago[p.pago === 'transferencia' ? 'transferencia' : 'tienda'] += t;
    R.dias[p.fecha] = (R.dias[p.fecha] || 0) + t; R.porSuc[p.sucursal] = (R.porSuc[p.sucursal] || 0) + t;
    (p.pedido_items || []).forEach(function(it){
      var k = it.nombre + (it.tamano === 'g' ? ' (G)' : it.tamano === 'ch' ? ' (Ch)' : '');
      R.prods[k] = R.prods[k] || {n:0, $:0}; R.prods[k].n += it.cantidad; R.prods[k].$ += Number(it.subtotal); R.piezas += it.cantidad;
    });
  });
  S.rv.forEach(function(v){ if(v.estado !== 'cancelada') R.pasteles += Number(v.total); });
  return R;
}
function vistaResumen(){
  var R = calc(), rg = S.rg || [S.hoy, S.hoy];
  var P = [['hoy','Hoy'],['ayer','Ayer'],['7','7 días'],['30','30 días'],['mes','Este mes'],['rango','Elegir fechas']];
  var h = '<h2 style="margin-bottom:6px">Resumen</h2><p style="margin:0 0 12px;color:#5c4f4c">Lo que se vendió por la página (pedidos entregados). El cobro y el corte se hacen en su caja de siempre.</p>';
  if(S.sucs.length > 1) h += '<div class="chips" aria-label="Sucursal">' + [['todas','Todas las sucursales']].concat(S.sucs.map(function(s){ return [s.id, s.nombre]; })).map(function(s){
    return '<button data-a="rsuc" data-s="' + esc(s[0]) + '" class="' + (S.rsuc === s[0] ? 'on' : '') + '">' + esc(s[1]) + '</button>'; }).join('') + '</div>';
  h += '<div class="chips">' + P.map(function(p){ return '<button data-a="per" data-p="' + p[0] + '" class="' + (S.periodo === p[0] ? 'on' : '') + '">' + p[1] + '</button>'; }).join('') + '</div>';
  if(S.periodo === 'rango') h += '<div class="form"><div class="grid3"><div class="fld"><label for="rD">Desde</label><input id="rD" type="date" value="' + esc(rg[0]) + '"></div><div class="fld"><label for="rH">Hasta</label><input id="rH" type="date" value="' + esc(rg[1]) + '"></div><div class="fld"><label>&nbsp;</label><button class="btn-r" data-a="rangoOk" style="width:100%">Ver</button></div></div></div>';
  h += '<div class="kpis">' +
    '<div class="kpi"><small>Vendido por la página</small><b>' + fm(R.total) + '</b><em>' + R.pedidos + (R.pedidos === 1 ? ' pedido entregado' : ' pedidos entregados') + ' · promedio ' + fm(R.pedidos ? Math.round(R.total / R.pedidos) : 0) + '</em></div>' +
    '<div class="kpi"><small>Piezas vendidas</small><b>' + R.piezas + '</b><em>' + Object.keys(R.prods).length + ' productos distintos</em></div>' +
    '<div class="kpi"><small>Pasteles por encargo</small><b>' + fm(R.pasteles) + '</b><em>Anticipos y saldos recibidos · por cobrar ' + fm(S.saldoPend) + '</em></div></div>';
  var dias = Object.keys(R.dias).sort(), mx = Math.max.apply(null, [1].concat(dias.map(function(d){ return R.dias[d]; })));
  h += '<div class="box"><h3>Vendido por día</h3>' + (dias.length ? '<div class="bars">' + dias.map(function(d){
    return '<div class="bc"><span>' + fm(R.dias[d]) + '</span><div class="bb" style="height:' + Math.max(2, Math.round(R.dias[d] / mx * 110)) + 'px"></div><span>' + d.slice(8) + '/' + d.slice(5,7) + '</span></div>'; }).join('') + '</div>' : '<div class="empty">Sin pedidos entregados en este periodo.</div>') + '</div>';
  if(S.rsuc === 'todas' && S.sucs.length > 1){
    var mxs = Math.max.apply(null, [1].concat(S.sucs.map(function(s){ return R.porSuc[s.id] || 0; })));
    h += '<div class="box"><h3>Por sucursal</h3>' + S.sucs.map(function(s){
      var v = R.porSuc[s.id] || 0;
      return '<div class="hbar"><span class="l">' + esc(s.nombre) + '</span><div class="t"><div class="f" style="width:' + Math.round(v / mxs * 100) + '%"></div></div><span class="v">' + fm(v) + '</span></div>'; }).join('') + '<div style="height:8px"></div></div>';
  }
  h += '<div class="box"><h3>Cómo eligieron pagar</h3>' + [['tienda','En tienda'],['transferencia','Transferencia']].map(function(m){
    var pc = R.total ? Math.round(R.pago[m[0]] / R.total * 100) : 0;
    return '<div class="hbar"><span class="l">' + m[1] + '</span><div class="t"><div class="f" style="width:' + pc + '%"></div></div><span class="v">' + fm(R.pago[m[0]]) + '</span></div>'; }).join('') + '<div style="height:8px"></div></div>';
  var top = Object.keys(R.prods).map(function(k){ return [k, R.prods[k]]; }).sort(function(a, b){ return b[1].n - a[1].n; }).slice(0, 10);
  var tm = top.length ? top[0][1].n : 1;
  h += '<div class="box"><h3>Lo que más se vende</h3>' + (top.length ? top.map(function(t){
    return '<div class="hbar"><span class="l">' + esc(t[0]) + '</span><div class="t"><div class="f" style="width:' + Math.round(t[1].n / tm * 100) + '%"></div></div><span class="v">' + t[1].n + ' · ' + fm(t[1].$) + '</span></div>'; }).join('') + '<div style="height:8px"></div>' : '<div class="empty">Sin ventas.</div>') + '</div>';
  h += '<div class="box"><h3>Pedidos que no se entregaron (' + R.perdidos.length + ')</h3>' + (R.perdidos.length ? '<div class="scroll"><table><tr><th>Folio</th><th>Fecha</th><th>Sucursal</th><th>Monto</th><th>Qué pasó</th></tr>' + R.perdidos.slice().reverse().map(function(p){
    return '<tr><td>' + esc(p.folio) + '</td><td>' + esc(p.fecha) + '</td><td>' + esc(E.sucNombre(p.sucursal)) + '</td><td>' + fm(p.total) + '</td><td>' + (p.estado === 'vencido' ? 'No lo recogieron' : 'Cancelado' + (p.motivo_cancel ? ': ' + esc(p.motivo_cancel) : '')) + '</td></tr>'; }).join('') + '</table></div>' : '<div class="empty">Todos los pedidos se entregaron.</div>') + '</div>';
  h += '<div class="ctl"><button class="btn-y" data-a="excel">Descargar Excel del periodo</button></div>';
  return h;
}
function csvCampo(v){
  var s = String(v == null ? '' : v);
  if(/^[=+\-@\t\r]/.test(s)) s = "'" + s;            // evita fórmulas maliciosas al abrir en Excel
  return '"' + s.replace(/"/g,'""') + '"';
}
function excel(){
  var L = [['Sucursal','Fecha','Folio','Cliente','Producto','Tamaño','Cantidad','Subtotal','Total del pedido','Cómo eligió pagar','Estado']];
  S.rp.forEach(function(p){
    var base = [E.sucNombre(p.sucursal), p.fecha, p.folio, p.cliente];
    var fin = [p.total, PAGO_EXCEL[p.pago] || p.pago || '', EST_EXCEL[p.estado] || p.estado];
    var its = p.pedido_items || [];
    if(!its.length) L.push(base.concat(['', '', '', '']).concat(fin));
    its.forEach(function(it){ L.push(base.concat([it.nombre, it.tamano === 'g' ? 'Grande' : it.tamano === 'ch' ? 'Chico' : '', it.cantidad, it.subtotal]).concat(fin)); });
  });
  var txt = '﻿' + L.map(function(r){ return r.map(csvCampo).join(','); }).join('\r\n');
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], {type:'text/csv;charset=utf-8'}));
  a.download = 'ventas-pagina-el-taller_' + (S.rsuc === 'todas' ? 'todas' : S.rsuc) + '_' + S.rg[0] + '_a_' + S.rg[1] + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 2000);
}
var PAGO_EXCEL = {tienda:'En tienda', transferencia:'Transferencia'}, EST_EXCEL = {entregado:'Entregado', cancelado:'Cancelado', vencido:'No lo recogieron'};
async function reabrir(f, suc){
  var r = await sb.rpc('et_reabrir_dia', {p_fecha: f, p_suc: suc});
  if(r.error) throw r.error;
  S.abierto = null; E.ok('Día ' + f + ' reabierto.');
  await cargarResumen();
}
async function fondoOk(){
  var v = num(val('fnV')); if(isNaN(v) || v < 0) throw new Error('Monto inválido.');
  var sf = S.rsuc === 'todas' ? S.suc : S.rsuc;
  var r = await sb.rpc('et_guardar_fondo', {p_suc: sf, p_fondo: v});
  if(r.error) throw r.error;
  await E.cargarSucursales();
  S.abierto = null; E.ok('Fondo de caja de ' + E.sucNombre(sf) + ' guardado.');
}

/* ---------- Costos ---------- */
async function cargarCostos(){
  var r = await sb.from('costos').select('*').order('nombre');
  if(r.error) throw r.error;
  S.costos = r.data || [];
}
var TIPO_C = {menu:'Bebida / bowl', dia:'Menú del día', opcion:'Pastel (opción)', pedido:'Pedido'};
function vistaCostos(){
  var h = '<h2 style="margin-bottom:6px">Costos de materiales</h2><p style="margin:0 0 14px;color:#5c4f4c">Los empleados pueden capturarlos pero no verlos. Con estos datos se calcula la ganancia real del Resumen.</p><div class="box">';
  if(!S.costos.length) h += '<div class="empty">Todavía no hay costos capturados.</div>';
  S.costos.forEach(function(c){
    var tipo = c.clave.split(':')[0];
    h += '<div class="row"><div class="nm"><b>' + esc(c.nombre) + '</b><small>' + (TIPO_C[tipo] || tipo) + ' · actualizado ' + E.fechaHoraMX(c.actualizado) + '</small></div>' +
      '<span class="money">' + fm(c.costo) + (c.costo_grande != null ? ' / G ' + fm(c.costo_grande) : '') + '</span>' +
      '<button class="btn-p btn-s" data-a="abrir" data-k="cc:' + esc(c.clave) + '">Cambiar</button></div>';
    if(S.abierto === 'cc:' + c.clave) h += E.costoForm(c.clave, c.nombre, tipo === 'menu');
  });
  return h + '</div>';
}

/* ---------- Historial ---------- */
async function cargarHistorial(){
  var r = await sb.from('historial_precios').select('*').order('en', {ascending:false}).limit(300);
  if(r.error) throw r.error;
  S.hist = r.data || [];
  await nombres();
}
var TABLA = {menu_items:'Menú de bebidas', productos_dia:'Menú del día', pastel_opciones:'Pasteles', ajustes:'Ajuste', costos:'Costos'};
var CAMPO = {precio:'Precio', precio_grande:'Precio grande', costo:'Costo', costo_grande:'Costo grande', valor:'Valor', alta:'Alta', activo:'Visible', promo:'Promoción'};
function vistaHistorial(){
  var h = '<h2 style="margin-bottom:12px">Historial de cambios</h2><div class="box"><div class="scroll"><table><tr><th>Cuándo</th><th>Quién</th><th>Dónde</th><th>Qué</th><th>Cambio</th></tr>';
  if(!S.hist.length) h += '<tr><td colspan="5">Todavía no hay cambios.</td></tr>';
  S.hist.forEach(function(x){
    var cambio;
    if(x.campo === 'promo') cambio = esc(x.detalle || '');
    else if(x.campo === 'alta') cambio = 'Agregado' + (x.despues != null ? ' con ' + fm(x.despues) : '');
    else if(x.campo === 'activo') cambio = Number(x.despues) === 1 ? 'Se prendió' : 'Se apagó';
    else cambio = fm(x.antes) + ' → ' + fm(x.despues);
    var nomX = {pastel_base:'Precio base del pastel', fondo_caja:'Fondo de caja'}[x.nombre] || x.nombre;
    h += '<tr><td>' + E.fechaHoraMX(x.en) + '</td><td>' + esc(S.nom[x.por] || 'Sistema') + '</td><td>' + (TABLA[x.tabla] || esc(x.tabla)) + '</td><td>' + esc(nomX) + ' <small>(' + (CAMPO[x.campo] || esc(x.campo)) + ')</small></td><td><b>' + cambio + '</b></td></tr>';
  });
  return h + '</table></div></div>';
}

/* ---------- Equipo ---------- */
async function cargarEquipo(){
  await nombres();
  var s = await sb.rpc('et_sesiones'); if(s.error) throw s.error; S.ses = s.data || [];
  var i = await sb.from('invitaciones').select('*').order('creado', {ascending:false}).limit(30); if(i.error) throw i.error; S.inv = i.data || [];
  await E.cargarSucursales();
}
function dispositivo(ua){
  ua = ua || '';
  var so = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Dispositivo';
  var nav = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return so + (nav ? ' · ' + nav : '');
}
function vistaEquipo(){
  var h = '<h2 style="margin-bottom:12px">Equipo</h2>';
  h += '<div class="box"><h3>Personas</h3>';
  S.perfiles.forEach(function(p){
    var yo = S.user && p.id === S.user.id;
    var n = S.ses.filter(function(s){ return s.usuario === p.id; }).length;
    var selP = (p.rol === 'trabajador' && S.sucs.length > 1)
      ? '<label class="mini"><span>Sucursal</span><select data-a="perSuc" data-id="' + esc(p.id) + '" aria-label="Sucursal de ' + esc(p.nombre) + '"><option value="">Todas</option>' + S.sucs.map(function(s){ return '<option value="' + esc(s.id) + '"' + (p.sucursal === s.id ? ' selected' : '') + '>' + esc(s.nombre) + '</option>'; }).join('') + '</select></label>'
      : '';
    h += '<div class="row' + (p.activo ? '' : ' off') + '"><div class="nm"><b>' + esc(p.nombre) + (yo ? ' (tú)' : '') + '</b><small>' + (p.rol === 'trabajador' ? 'Empleado · ' + (p.sucursal ? esc(E.sucNombre(p.sucursal)) : 'todas las sucursales') : 'Administrador · todas las sucursales') + ' · ' + n + ' dispositivo(s) conectado(s)</small></div>' + selP +
      '<span class="tag ' + (p.activo ? 'y' : 'g') + '">' + (p.activo ? 'Activo' : 'Desactivado') + '</span>' +
      (yo ? '' : (p.activo ? '<button class="btn-o btn-s" data-a="abrir" data-k="des:' + p.id + '">Desactivar</button>' : '<button class="btn-y btn-s" data-a="react" data-id="' + p.id + '">Reactivar</button>')) + '</div>';
    if(S.abierto === 'des:' + p.id) h += '<div class="inline">¿Desactivar a <b>' + esc(p.nombre) + '</b>? Se cierran todos sus dispositivos y ya no podrá entrar.<div class="acts"><button class="btn-o" data-a="cerrar">No</button><button class="btn-r" data-a="desOk" data-id="' + p.id + '">Sí, desactivar</button></div></div>';
  });
  h += '</div>';
  h += '<div class="box"><h3>Dispositivos conectados (' + S.ses.length + ')</h3>';
  if(!S.ses.length) h += '<div class="empty">No hay sesiones abiertas.</div>';
  S.ses.forEach(function(s){
    h += '<div class="row"><div class="nm"><b>' + esc(s.nombre) + ' · ' + esc(dispositivo(s.dispositivo)) + '</b><small>Entró ' + E.fechaHoraMX(s.inicio) + ' · último uso ' + E.fechaHoraMX(s.ultimo_uso) + (s.ip ? ' · IP ' + esc(s.ip) : '') + '</small></div>' +
      '<button class="btn-o btn-s" data-a="sesCerrar" data-id="' + esc(s.sesion) + '">Cerrar sesión</button></div>';
  });
  h += '<div class="in" style="font-size:13px;color:#5c4f4c">Al cerrar una sesión, ese dispositivo pierde el acceso en máximo una hora (o de inmediato al recargar).</div></div>';
  h += '<div class="box"><h3>Códigos de invitación</h3><div class="in">' +
    '<div class="grid3"><div class="fld"><label for="ivD">Válido por (días)</label><input id="ivD" type="number" min="1" max="30" value="7"></div>' +
    '<div class="fld"><label for="ivU">Personas que lo pueden usar</label><input id="ivU" type="number" min="1" max="50" value="1"></div>' +
    '<div class="fld"><label for="ivS">Sucursal</label><select id="ivS"><option value="">Todas</option>' + S.sucs.map(function(s){ return '<option value="' + esc(s.id) + '"' + (s.id === S.suc ? ' selected' : '') + '>' + esc(s.nombre) + '</option>'; }).join('') + '</select></div></div>' +
    '<div class="acts" style="justify-content:flex-start"><button class="btn-r" data-a="invCrear">Generar código</button></div>';
  if(S.codigoNuevo) h += '<div style="margin-top:12px">Comparte este código con tu equipo:<br><span class="code">' + esc(S.codigoNuevo) + '</span><div class="ctl"><button class="btn-y btn-s" data-a="invCopiar">Copiar</button><button class="btn-p btn-s" data-a="invWa">Enviar por WhatsApp</button></div></div>';
  h += '</div>';
  S.inv.forEach(function(i){
    var vig = i.activo && new Date(i.expira) > new Date() && i.usos < i.usos_max;
    h += '<div class="row' + (vig ? '' : ' off') + '"><div class="nm"><b style="font-family:monospace;letter-spacing:2px">' + esc(i.codigo) + '</b><small>' + (i.sucursal ? esc(E.sucNombre(i.sucursal)) : 'Todas las sucursales') + ' · usado ' + i.usos + ' de ' + i.usos_max + ' · vence ' + E.fechaHoraMX(i.expira) + '</small></div>' +
      '<span class="tag ' + (vig ? 'y' : 'g') + '">' + (vig ? 'Vigente' : 'No vigente') + '</span>' +
      (vig ? '<button class="btn-o btn-s" data-a="invOff" data-id="' + esc(i.codigo) + '">Desactivar</button>' : '') + '</div>';
  });
  return h + '</div>';
}
async function desOk(id){ var r = await sb.rpc('et_desactivar', {p_usuario:id}); if(r.error) throw r.error; S.abierto = null; E.ok('Cuenta desactivada y sesiones cerradas.'); await cargarEquipo(); }
async function react(id){ var r = await sb.from('perfiles').update({activo:true}).eq('id', id).select(); if(r.error) throw r.error; E.ok('Cuenta reactivada.'); await cargarEquipo(); }
async function sesCerrar(id){ var r = await sb.rpc('et_cerrar_sesion', {p_sesion:id}); if(r.error) throw r.error; E.ok('Sesión cerrada.'); await cargarEquipo(); }
async function invCrear(){
  var d = parseInt(val('ivD'), 10), u = parseInt(val('ivU'), 10);
  if(!(d >= 1 && d <= 30)) throw new Error('Días entre 1 y 30.');
  if(!(u >= 1 && u <= 50)) throw new Error('Personas entre 1 y 50.');
  var s = val('ivS') || null;
  var r = await sb.rpc('et_crear_invitacion', {p_dias:d, p_usos:u, p_suc:s}); if(r.error) throw r.error;
  S.codigoNuevo = r.data; S.codigoSuc = s; E.ok('Código generado' + (s ? ' para ' + E.sucNombre(s) : '') + '.'); await cargarEquipo();
}
async function invOff(c){ var r = await sb.from('invitaciones').update({activo:false}).eq('codigo', c); if(r.error) throw r.error; await cargarEquipo(); }
function invTexto(){ return 'Te invito al panel de El Taller Repostería' + (S.codigoSuc ? ' (' + E.sucNombre(S.codigoSuc) + ')' : '') + '. Entra a ' + location.origin + location.pathname + ', elige "Soy nuevo: tengo un código" y usa este código: ' + S.codigoNuevo; }
async function perSuc(id, suc){
  var r = await sb.from('perfiles').update({sucursal: suc || null}).eq('id', id).select();
  if(r.error) throw r.error;
  E.ok('Sucursal actualizada. Si la persona tiene el panel abierto, verá el cambio al recargar.');
  await cargarEquipo();
}

/* ---------- Sucursales (Administrador) ---------- */
async function cargarSucAdmin(){ await E.cargarSucursales(); }
function sucForm(s){
  var e = s || {}, k = s ? s.id : 'nueva';
  var w = e.whatsapp ? String(e.whatsapp).replace(/^52/, '') : '';
  return '<div class="' + (s ? 'inline' : 'form') + '">' + (s ? '' : '<h3>Nueva sucursal</h3>') +
    '<div class="grid2">' +
    '<div class="fld"><label for="sN_' + k + '">Nombre</label><input id="sN_' + k + '" type="text" maxlength="60" value="' + esc(e.nombre) + '" placeholder="Sucursal Querétaro"></div>' +
    '<div class="fld"><label for="sC_' + k + '">Ciudad</label><input id="sC_' + k + '" type="text" maxlength="60" value="' + esc(e.ciudad) + '"></div>' +
    '<div class="fld"><label for="sW_' + k + '">WhatsApp (10 dígitos) · obligatorio para pedidos en línea</label><input id="sW_' + k + '" type="tel" inputmode="numeric" maxlength="14" value="' + esc(w) + '"></div>' +
    '<div class="fld"><label for="sD_' + k + '">Dirección</label><input id="sD_' + k + '" type="text" maxlength="160" value="' + esc(e.direccion) + '"></div>' +
    '</div>' +
    '<div class="fld"><label><input id="sA_' + k + '" type="checkbox"' + (e.activa === false ? '' : ' checked') + '> Mostrar en el sitio</label><div class="note">Si la apagas, los clientes ya no pueden elegirla ni hacer pedidos ahí.</div></div>' +
    '<div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="sucGuardar" data-id="' + esc(k) + '">Guardar</button></div></div>';
}
function vistaSucAdmin(){
  var h = '<h2 style="margin-bottom:6px">Sucursales</h2><p style="margin:0 0 14px;color:#5c4f4c">Cada sucursal tiene su propio menú, precios, caja, corte y pedidos en línea. El WhatsApp de cada una es al que escriben los clientes desde el sitio.</p>' +
    '<div class="ctl" style="margin-bottom:14px"><button class="btn-y" data-a="abrir" data-k="sucNueva">+ Nueva sucursal</button></div>';
  if(S.abierto === 'sucNueva') h += sucForm(null);
  h += '<div class="box">';
  S.sucs.forEach(function(s){
    h += '<div class="row' + (s.activa ? '' : ' off') + '"><div class="nm"><b>' + esc(s.nombre) + '</b><small>' + esc(s.ciudad || 'Sin ciudad') + ' · ' + (s.whatsapp ? 'WhatsApp ' + esc(String(s.whatsapp).replace(/^52/, '')) : 'Sin WhatsApp (se usa el de Plaza Pascal)') + '</small>' +
      '<small>' + (s.activa ? '<span class="tag y">En el sitio</span>' : '<span class="tag g">Oculta</span>') + ' ' + (s.pedidos_activos ? '<span class="tag y">Recibe pedidos</span>' : '<span class="tag g">Pedidos en pausa</span>') + '</small></div>' +
      '<button class="btn-p btn-s" data-a="abrir" data-k="suc:' + esc(s.id) + '">Editar</button></div>';
    if(S.abierto === 'suc:' + s.id) h += sucForm(s);
  });
  h += '</div>';
  if(S.sucs.length > 1){
    var op = S.sucs.map(function(s){ return '<option value="' + esc(s.id) + '">' + esc(s.nombre) + '</option>'; }).join('');
    h += '<div class="box"><h3>Copiar menú de bebidas y desayunos</h3><div class="in">' +
      '<p style="margin:0 0 10px;color:#5c4f4c">Copia los productos con sus precios y fotos. Lo que ya exista en la sucursal destino no se toca. Después puedes cambiar los precios de cada una por separado.</p>' +
      '<div class="grid3"><div class="fld"><label for="cmD">Copiar de</label><select id="cmD">' + op + '</select></div>' +
      '<div class="fld"><label for="cmH">A</label><select id="cmH">' + S.sucs.map(function(s, i){ return '<option value="' + esc(s.id) + '"' + (i === 1 ? ' selected' : '') + '>' + esc(s.nombre) + '</option>'; }).join('') + '</select></div>' +
      '<div class="fld"><label>&nbsp;</label><button class="btn-r" data-a="copiarMenu" style="width:100%">Copiar menú</button></div></div></div></div>';
  }
  return h;
}
function slug(t){ return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^sucursal\s+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20); }
async function sucGuardar(k){
  var nombre = val('sN_' + k).trim();
  if(nombre.length < 2) throw new Error('Escribe el nombre de la sucursal.');
  var w = val('sW_' + k).replace(/\D/g, '');
  if(w && w.length !== 10 && !(w.length === 12 && w.indexOf('52') === 0)) throw new Error('El WhatsApp debe tener 10 dígitos.');
  var id = k;
  if(k === 'nueva'){
    id = slug(nombre);
    if(id.length < 2) throw new Error('Usa un nombre con letras o números.');
    if(S.sucs.some(function(s){ return s.id === id; })) throw new Error('Ya existe una sucursal con un nombre parecido.');
  }
  var r = await sb.rpc('et_guardar_sucursal', {p_id:id, p_nombre:nombre, p_ciudad:val('sC_' + k), p_direccion:val('sD_' + k), p_whatsapp:w, p_activa:E.checked('sA_' + k)});
  if(r.error) throw r.error;
  await E.cargarSucursales();
  S.abierto = null; E.ok('Sucursal guardada.');
}
async function copiarMenu(){
  var de = val('cmD'), a = val('cmH');
  if(de === a) throw new Error('Elige dos sucursales distintas.');
  var r = await sb.rpc('et_copiar_menu', {p_desde:de, p_hacia:a});
  if(r.error) throw r.error;
  E.ok(r.data ? 'Se copiaron ' + r.data + ' productos a ' + E.sucNombre(a) + '.' : E.sucNombre(a) + ' ya tenía todos esos productos.');
}

Object.assign(E.VISTAS, {resumen:vistaResumen, costos:vistaCostos, historial:vistaHistorial, equipo:vistaEquipo, sucursales:vistaSucAdmin});
Object.assign(E.CARGAS, {resumen:cargarResumen, costos:cargarCostos, historial:cargarHistorial, equipo:cargarEquipo, sucursales:cargarSucAdmin});
Object.assign(E, {excel:excel, reabrir:reabrir, fondoOk:fondoOk, desOk:desOk, react:react, sesCerrar:sesCerrar, invCrear:invCrear, invOff:invOff, invTexto:invTexto, cargarResumen:cargarResumen,
  perSuc:perSuc, sucGuardar:sucGuardar, copiarMenu:copiarMenu});
})();


/* ================= Bloque 3b: Pedidos en línea ================= */
(function(){
'use strict';
var E = window.__ET, sb = E.sb, S = E.S, esc = E.esc, fm = E.fm, val = E.val;

var EST = {nuevo:'Nuevo', preparando:'En preparación', listo:'Listo para recoger', entregado:'Entregado', cancelado:'Cancelado', vencido:'No lo recogieron'};
function hhmm(t){ return t ? String(t).slice(0, 5) : ''; }
async function cargarEnLinea(){
  await sb.rpc('et_revisar_pedidos', {p_suc: S.suc});      // vence los que no se recogieron a tiempo
  var r = await sb.from('pedidos').select('*, pedido_items(nombre,cantidad,tamano,subtotal,promo,origen)')
    .eq('sucursal', S.suc).or('estado.in.(nuevo,preparando,listo),fecha.eq.' + S.hoy).order('creado');
  if(r.error) throw r.error;
  S.pedl = r.data || [];
  S.nuevosEnLinea = S.pedl.filter(function(p){ return p.estado === 'nuevo'; }).length;
  S.actEnLinea = new Date();
  await E.cargarSucursales();
}
function minutosPara(ts){ return Math.round((new Date(ts) - new Date()) / 60000); }
function cuando(ts){
  var m = minutosPara(ts);
  if(m > 0) return 'en ' + (m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min');
  if(m === 0) return 'ahora';
  return 'hace ' + (-m >= 60 ? Math.floor(-m / 60) + ' h ' + (-m % 60) + ' min' : -m + ' min');
}
function detalle(p){
  return (p.pedido_items || []).map(function(i){
    return '<li><b>' + i.cantidad + ' ×</b> ' + esc(i.nombre) + (i.tamano === 'g' ? ' (grande)' : i.tamano === 'ch' ? ' (chico)' : '') + (i.promo ? ' <span class="tag r">' + esc(i.promo) + '</span>' : '') + '</li>';
  }).join('');
}
function tarjeta(p){
  var transf = p.pago === 'transferencia';
  var h = '<div class="pedl est-' + p.estado + '">' +
    '<div class="pedl-top"><div><b class="folio">' + esc(p.folio || ('#' + p.id)) + '</b> · ' + esc(p.cliente) + '</div><span class="money">' + fm(p.total) + '</span></div>' +
    '<div class="pedl-meta"><span>Pidió a las <b>' + E.horaMX(p.creado) + '</b> (' + cuando(p.creado) + ')</span> · ' + (transf ? '<span class="tag y">Transferencia</span>' : '<span>Paga en tienda</span>') + ' · <span>Tel. ' + esc(p.telefono) + '</span></div>' +
    '<ul class="pedl-items">' + detalle(p) + '</ul><div class="ctl">';
  if(p.estado === 'nuevo') h += '<button class="btn-r btn-s" data-a="enlEstado" data-id="' + p.id + '" data-e="preparando">Empezar a preparar</button>';
  if(p.estado === 'preparando') h += '<button class="btn-r btn-s" data-a="enlEstado" data-id="' + p.id + '" data-e="listo">Ya está listo</button>';
  if(p.estado === 'listo') h += '<button class="btn-r btn-s" data-a="enlWa" data-id="' + p.id + '">Avisar por WhatsApp que está listo</button>';
  else if(transf) h += '<button class="btn-y btn-s" data-a="enlWa" data-id="' + p.id + '" data-m="banco">Mandar datos bancarios</button>';
  h += '<button class="' + (p.estado === 'listo' ? 'btn-y' : 'btn-p') + ' btn-s" data-a="abrir" data-k="ent:' + p.id + '">Entregar</button>' +
    (p.estado === 'listo' ? '' : '<button class="btn-o btn-s" data-a="enlWa" data-id="' + p.id + '">Escribir al cliente</button>') +
    '<button class="btn-o btn-s" data-a="abrir" data-k="pcan:' + p.id + '">Cancelar</button></div>';
  if(S.abierto === 'ent:' + p.id){
    h += '<div class="inline">¿Entregar el pedido <b>' + esc(p.folio) + '</b> a ' + esc(p.cliente) + ' por <b>' + fm(p.total) + '</b>?' +
      '<div class="fld"><div class="note">El cobro se hace en su caja de siempre. Aquí solo queda como vendido.</div></div><div class="acts"><button class="btn-o" data-a="cerrar">Volver</button><button class="btn-r" data-a="enlEntregar" data-id="' + p.id + '">Sí, entregado</button></div></div>';
  }
  if(S.abierto === 'pcan:' + p.id){
    h += '<div class="inline"><div class="fld"><label for="pcM">Motivo</label><select id="pcM"><option value="">Elige un motivo</option><option>El cliente canceló</option><option>Se acabó un producto</option><option>Pedido falso o no contestan</option><option value="otro">Otro</option></select></div>' +
      '<div class="fld"><label for="pcO">Detalle (si elegiste "Otro")</label><input id="pcO" type="text" maxlength="200"></div>' +
      '<div class="fld"><div class="note">Las piezas apartadas regresan al menú del día.</div></div>' +
      '<div class="acts"><button class="btn-o" data-a="cerrar">Volver</button><button class="btn-r" data-a="enlCancelar" data-id="' + p.id + '">Cancelar pedido</button></div></div>';
  }
  return h + '</div>';
}
function ajustesForm(s){
  return '<div class="inline"><h3 style="margin-bottom:8px">Ajustes de pedidos en línea · ' + esc(s.nombre) + '</h3><div class="grid3">' +
    '<div class="fld"><label for="ajP">Minutos para preparar bebidas y desayunos</label><input id="ajP" type="number" min="5" max="120" step="5" value="' + esc(s.prep_min) + '"></div>' +
    '<div class="fld"><label for="ajL">Desayunos hasta las</label><input id="ajL" type="time" value="' + esc(hhmm(s.limite_desayunos)) + '"><div class="note">Vacío = todo el día.</div></div>' +
    '<div class="fld"><label for="ajT">Esperar al cliente (minutos)</label><input id="ajT" type="number" min="10" max="240" step="5" value="' + esc(s.tolerancia_min) + '"><div class="note">Cuenta desde que lo marcas como listo. Si no pasan, se cancela solo y las piezas regresan al menú.</div></div>' +
    '<div class="fld"><label for="ajA">Reciben pedidos desde</label><input id="ajA" type="time" value="' + esc(hhmm(s.abre)) + '"></div>' +
    '<div class="fld"><label for="ajC">Hasta</label><input id="ajC" type="time" value="' + esc(hhmm(s.cierra)) + '"></div>' +
    '</div><div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="enlAjustes">Guardar ajustes</button></div></div>';
}
function vistaEnLinea(){
  var s = E.sucActual() || {};
  var h = '<h2 style="margin-bottom:6px">Pedidos en línea · ' + esc(s.nombre || '') + '</h2>' +
    '<p style="margin:0 0 12px;color:#5c4f4c">Los clientes apartan desde el sitio y pagan al recoger o por transferencia. Cuando marques un pedido como listo, avísale por WhatsApp con el botón rojo. Esta pantalla se actualiza sola' + (S.actEnLinea ? ' (última vez ' + E.horaMX(S.actEnLinea) + ')' : '') + '.</p>';
  h += '<div class="box"><div class="row"><div class="nm"><b>' + (s.pedidos_activos ? 'Recibiendo pedidos' : 'Pedidos en pausa') + '</b><small>' +
    (s.pedidos_activos ? 'Horario ' + hhmm(s.abre) + ' a ' + hhmm(s.cierra) + ' · ' + s.prep_min + ' min de preparación' + (s.limite_desayunos ? ' · desayunos hasta las ' + hhmm(s.limite_desayunos) : '') : 'El sitio muestra los productos pero no deja pedir.') + '</small></div>' +
    '<span class="tag ' + (s.pedidos_activos ? 'y' : 'g') + '">' + (s.pedidos_activos ? 'Activo' : 'Pausado') + '</span>' +
    '<button class="' + (s.pedidos_activos ? 'btn-o' : 'btn-r') + ' btn-s" data-a="enlTog">' + (s.pedidos_activos ? 'Pausar pedidos' : 'Reanudar pedidos') + '</button>' +
    '<button class="btn-p btn-s" data-a="abrir" data-k="ajustes">Ajustes</button></div>';
  if(S.abierto === 'ajustes') h += ajustesForm(s);
  h += '</div>';
  var act = S.pedl.filter(function(p){ return ['nuevo','preparando','listo'].indexOf(p.estado) >= 0; });
  if(!act.length) h += '<div class="box"><div class="empty">No hay pedidos pendientes. Cuando un cliente confirme desde el sitio, aparece aquí y suena un aviso.</div></div>';
  if(act.length){   // en el iPad horizontal se ve como tablero de 3 columnas
    h += '<div class="tablero">';
    [['nuevo','Nuevos'],['preparando','En preparación'],['listo','Listos para recoger']].forEach(function(g){
      var ps = act.filter(function(p){ return p.estado === g[0]; });
      h += '<div class="col' + (ps.length ? '' : ' vacia') + '"><div class="box"><h3>' + g[1] + ' <span class="tag">' + ps.length + '</span></h3>' +
        (ps.length ? '<div class="in pedl-lista">' + ps.map(tarjeta).join('') + '</div>' : '<div class="vacio">Sin pedidos aquí.</div>') + '</div></div>';
    });
    h += '</div>';
  }
  var cer = S.pedl.filter(function(p){ return ['entregado','cancelado','vencido'].indexOf(p.estado) >= 0; });
  if(cer.length){
    h += '<div class="box"><h3>Cerrados hoy (' + cer.length + ')</h3><div class="scroll"><table><tr><th>Folio</th><th>Cliente</th><th>Total</th><th>Estado</th></tr>' +
      cer.map(function(p){ return '<tr><td>' + esc(p.folio) + '</td><td>' + esc(p.cliente) + '</td><td>' + fm(p.total) + '</td><td>' + esc(EST[p.estado]) + (p.motivo_cancel ? ' · ' + esc(p.motivo_cancel) : '') + '</td></tr>'; }).join('') + '</table></div></div>';
  }
  return h;
}
function porId(id){ return S.pedl.filter(function(p){ return String(p.id) === String(id); })[0]; }
async function enlEstado(id, e){
  var r = await sb.rpc('et_pedido_estado', {p_pedido: Number(id), p_estado: e}); if(r.error) throw r.error;
  await cargarEnLinea();
}
async function enlEntregar(id){
  var p = porId(id);
  var r = await sb.rpc('et_entregar_sin_cobro', {p_pedido: Number(id)}); if(r.error) throw r.error;
  S.abierto = null; E.ok('Pedido ' + (p ? p.folio : '') + ' entregado.');
  await cargarEnLinea();
}
async function enlCancelar(id){
  var m = val('pcM'); if(m === 'otro') m = val('pcO').trim();
  if(!m || m.length < 3) throw new Error('Elige o escribe el motivo.');
  var r = await sb.rpc('et_cancelar_pedido', {p_pedido: Number(id), p_motivo: m}); if(r.error) throw r.error;
  S.abierto = null; E.ok('Pedido cancelado. Las piezas regresaron al menú.');
  await cargarEnLinea();
}
function enlWa(id, modo){
  var p = porId(id); if(!p) return;
  var s = E.sucActual() || {};
  var transf = p.pago === 'transferencia';
  var txt = modo === 'banco'
    ? 'Hola ' + p.cliente + ', gracias por tu pedido ' + p.folio + ' en El Taller (' + (s.nombre || '') + '). El total es ' + fm(p.total) + '. Estos son los datos para la transferencia: '
    : p.estado === 'listo'
    ? 'Hola ' + p.cliente + ', tu pedido ' + p.folio + ' de El Taller (' + (s.nombre || '') + ') ya está listo para recoger. Total ' + fm(p.total) + (transf ? ' (transferencia; si aún no la haces, puedes pagar al llegar).' : ', pagas al recoger.') + ' ¡Te esperamos!'
    : 'Hola ' + p.cliente + ', te escribimos de El Taller (' + (s.nombre || '') + ') sobre tu pedido ' + p.folio + '.';
  window.open('https://wa.me/52' + encodeURIComponent(p.telefono) + '?text=' + encodeURIComponent(txt), '_blank', 'noopener,noreferrer');
}
async function guardarAjustes(cambios){
  var s = E.sucActual(); if(!s) return;
  var x = Object.assign({p_suc:s.id, p_activos:s.pedidos_activos, p_prep:s.prep_min, p_limite:s.limite_desayunos || null,
    p_abre:hhmm(s.abre), p_cierra:hhmm(s.cierra), p_tolerancia:s.tolerancia_min}, cambios);
  var r = await sb.rpc('et_ajustes_pedidos', x); if(r.error) throw r.error;
  await E.cargarSucursales();
}
async function enlTog(){
  var s = E.sucActual(); if(!s) return;
  await guardarAjustes({p_activos: !s.pedidos_activos});
  E.ok(s.pedidos_activos ? 'Pedidos en pausa: el sitio ya no deja pedir.' : 'Listo: el sitio vuelve a recibir pedidos.');
}
async function enlAjustes(){
  var p = parseInt(val('ajP'), 10), t = parseInt(val('ajT'), 10), a = val('ajA'), c = val('ajC'), l = val('ajL');
  if(!(p >= 5 && p <= 120)) throw new Error('La preparación debe ser de 5 a 120 minutos.');
  if(!(t >= 10 && t <= 240)) throw new Error('La espera debe ser de 10 a 240 minutos.');
  if(!a || !c || c <= a) throw new Error('Revisa el horario: debe cerrar después de abrir.');
  await guardarAjustes({p_prep:p, p_tolerancia:t, p_abre:a, p_cierra:c, p_limite: l || null});
  S.abierto = null; E.ok('Ajustes guardados.');
}
/* Cuántos pedidos nuevos hay (para el numerito de la pestaña) */
async function contarNuevos(){
  if(!S.suc) return 0;
  var r = await sb.from('pedidos').select('id', {count:'exact', head:true}).eq('sucursal', S.suc).eq('estado', 'nuevo');
  if(r.error) return S.nuevosEnLinea;
  return r.count || 0;
}
/* ---------- Vendido hoy: pedidos de la página entregados hoy (sin cobro en el panel) ---------- */
var PAGO_TXT = {tienda:'Paga en tienda', transferencia:'Transferencia'};
async function cargarVendido(){
  var r = await sb.from('pedidos').select('id,folio,cliente,total,pago,estado,actualizado,pedido_items(nombre,cantidad,tamano,subtotal)')
    .eq('sucursal', S.suc).eq('fecha', S.hoy).eq('estado', 'entregado').order('actualizado', {ascending:false});
  if(r.error) throw r.error;
  S.vendido = r.data || [];
  await E.cargarSucursales();
}
function vistaVendido(){
  var tot = S.vendido.reduce(function(s, p){ return s + Number(p.total); }, 0), piezas = {};
  S.vendido.forEach(function(p){ (p.pedido_items || []).forEach(function(it){ var k = it.nombre + (it.tamano === 'g' ? ' (G)' : it.tamano === 'ch' ? ' (Ch)' : ''); piezas[k] = (piezas[k] || 0) + it.cantidad; }); });
  var h = '<h2 style="margin-bottom:6px">Vendido hoy · ' + esc(E.sucNombre(S.suc)) + '</h2><p style="margin:0 0 14px;color:#5c4f4c">Pedidos de la página que ya se entregaron hoy. El cobro se hace en su caja de siempre.</p>';
  h += '<div class="kpis"><div class="kpi"><small>Vendido hoy</small><b>' + fm(tot) + '</b><em>' + S.vendido.length + (S.vendido.length === 1 ? ' pedido entregado' : ' pedidos entregados') + '</em></div>' +
    '<div class="kpi"><small>Piezas</small><b>' + Object.keys(piezas).reduce(function(s, k){ return s + piezas[k]; }, 0) + '</b><em>' + Object.keys(piezas).length + ' productos distintos</em></div></div>';
  h += '<div class="box"><h3>Pedidos entregados</h3>';
  if(!S.vendido.length) h += '<div class="empty">Todavía no se entrega ningún pedido hoy.</div>';
  S.vendido.forEach(function(p){
    h += '<div class="row"><div class="nm"><b>' + esc(p.folio) + ' · ' + esc(p.cliente) + '</b><small>' + E.horaMX(p.actualizado) + ' · ' + esc(PAGO_TXT[p.pago] || p.pago || '') + '</small><small>' +
      (p.pedido_items || []).map(function(it){ return it.cantidad + ' × ' + esc(it.nombre); }).join(', ') + '</small></div><span class="money">' + fm(p.total) + '</span></div>';
  });
  return h + '</div>';
}
Object.assign(E.VISTAS, {enlinea:vistaEnLinea, vendido:vistaVendido});
Object.assign(E.CARGAS, {enlinea:cargarEnLinea, vendido:cargarVendido});
Object.assign(E, {enlEstado:enlEstado, enlEntregar:enlEntregar, enlCancelar:enlCancelar, enlWa:enlWa, enlTog:enlTog, enlAjustes:enlAjustes,
  cargarEnLinea:cargarEnLinea, contarNuevos:contarNuevos});
})();

/* ================= Bloque 5: Contenido del sitio (solo Administrador) =================
   Textos y fotos de la página, experiencias y catálogo de pasteles.
   La página usa lo que hay aquí; si algo se deja vacío, muestra lo original. */
(function(){
'use strict';
var E = window.__ET, sb = E.sb, S = E.S, esc = E.esc, fm = E.fm, num = E.num, val = E.val;

var TXT = [
  ['inicio_etiqueta', 'Inicio · etiqueta chica', 'El Taller Repostería & Coffee Bar', 1],
  ['inicio_titulo', 'Inicio · título (Enter = salto de línea)', 'Todo lo que horneamos,\nhecho para compartir', 2],
  ['inicio_texto', 'Inicio · texto', 'Pasteles, pan, galletas y café — elige un diseño o crea el tuyo, y cotiza directo por WhatsApp.', 2],
  ['quienes_etiqueta', 'Quiénes somos · etiqueta', 'Quiénes somos', 1],
  ['quienes_titulo', 'Quiénes somos · título', 'Horneado con oficio, todos los días', 1],
  ['quienes_texto', 'Quiénes somos · texto (deja una línea en blanco entre párrafos)', 'En El Taller Repostería creemos que cada pastel, pan o galleta debe sentirse hecho a mano — porque lo es. Trabajamos todos los días desde temprano para que encuentres siempre algo recién salido del horno.\n\nElegimos nuestros ingredientes con cuidado y ajustamos cada receta hasta que queda como nos gustaría comerla nosotros mismos.', 5],
  ['equipo_texto', 'El equipo · texto', 'Las personas que hornean, decoran y arman cada pedido, todos los días.', 2],
  ['experiencias_texto', 'Temporadas y experiencias · texto de arriba', 'Cada temporada sacamos algo nuevo: Día del Niño, Día de las Madres, Halloween… y además abrimos el taller para que vengas a decorar tu propio pastel.', 3],
  ['materiales_etiqueta', 'Materiales · etiqueta', 'Responsible Baking', 1],
  ['materiales_titulo', 'Materiales · título', 'Nuestros materiales', 1],
  ['materiales_texto', 'Materiales · texto (deja una línea en blanco entre párrafos)', 'Lo primero que queremos que sepas es que la calidad de nuestros pasteles es una de nuestras mayores prioridades.\n\nTrabajamos con buttercream, una crema elaborada con ingredientes de alta calidad y de origen animal, lo que le da una textura más suave, un sabor más rico y una mejor estabilidad en comparación con otras opciones como la crema chantilly o coberturas vegetales.\n\nEsto nos permite ofrecerte pasteles no solo visualmente hermosos, sino también deliciosos y con una mejor duración y estructura para cada diseño.\n\nCada pastel está hecho con dedicación, cuidando cada detalle para que tu experiencia sea tan especial como el momento que estás celebrando.', 7]
];
var GRUPOS = [['inicio', 'Fotos del inicio', 'Van rotando en la portada.'], ['quienes', 'Foto de "Quiénes somos"', 'Se muestra la primera.'], ['equipo', 'Fotos del equipo', 'Van rotando junto al texto del equipo.']];
var TIPOS = [['pastel', 'Pasteles'], ['diseno', 'Diseños'], ['especial', 'Especiales']];

function aviso(t){ return '<p style="margin:0 0 14px;color:#5c4f4c">' + t + '</p>'; }
function miniFoto(r, nombre){
  if(r.foto_path) return E.phHTML(nombre, r.foto_path);
  return '<div class="ph" aria-hidden="true" style="font-size:11px;text-align:center;line-height:1.1">Foto<br>original</div>';
}
function flechas(tabla, id){
  return '<button class="btn-p btn-s" data-a="ctMover" data-t="' + tabla + '" data-id="' + id + '" data-d="-1" aria-label="Subir">↑</button>' +
         '<button class="btn-p btn-s" data-a="ctMover" data-t="' + tabla + '" data-id="' + id + '" data-d="1" aria-label="Bajar">↓</button>';
}
function confirmarBorrar(clave, tabla, id, nombre){
  if(S.abierto !== clave) return '';
  return '<div class="inline">¿Borrar <b>' + esc(nombre) + '</b>? No se puede deshacer.<div class="acts"><button class="btn-o" data-a="cerrar">No</button>' +
    '<button class="btn-r" data-a="ctBorrar" data-t="' + tabla + '" data-id="' + id + '">Sí, borrar</button></div></div>';
}
var TABLAS = {sitio_fotos:1, experiencias:1, catalogo:1};
function filas(tabla){ return tabla === 'sitio_fotos' ? S.cFotos : tabla === 'experiencias' ? S.cExp : S.cCat; }

/* ---------- Página: textos y fotos ---------- */
async function cargarPagina(){
  var t = await sb.from('sitio_textos').select('clave,valor'); if(t.error) throw t.error;
  S.cTxt = {}; (t.data || []).forEach(function(r){ S.cTxt[r.clave] = r.valor; });
  var f = await sb.from('sitio_fotos').select('*').order('orden').order('id'); if(f.error) throw f.error;
  S.cFotos = f.data || [];
}
function vistaPagina(){
  var h = '<h2 style="margin-bottom:6px">Página</h2>' + aviso('Cambia los textos y las fotos de la página. Si borras un texto completo, la página vuelve a mostrar el original.');
  h += '<div class="box"><h3>Textos</h3><div class="in">';
  TXT.forEach(function(x){
    var v = (S.cTxt && S.cTxt[x[0]] != null && S.cTxt[x[0]] !== '') ? S.cTxt[x[0]] : x[2];
    h += '<div class="fld"><label for="tx_' + x[0] + '">' + esc(x[1]) + '</label>' +
      (x[3] > 1 ? '<textarea id="tx_' + x[0] + '" rows="' + x[3] + '" maxlength="3000" style="height:auto;min-height:' + (x[3] * 24 + 20) + 'px">' + esc(v) + '</textarea>'
                : '<input id="tx_' + x[0] + '" type="text" maxlength="120" value="' + esc(v) + '">') + '</div>';
  });
  h += '<div class="acts"><button class="btn-r" data-a="ctTextos">Guardar textos</button></div></div></div>';
  GRUPOS.forEach(function(g){
    var fs = S.cFotos.filter(function(f){ return f.grupo === g[0]; });
    h += '<div class="box"><h3>' + g[1] + ' <span class="tag">' + fs.length + '</span></h3><div class="in" style="padding-top:6px">' + aviso(g[2] + ' Si quitas todas, se muestran las originales.') +
      '<button class="btn-y btn-s" data-a="abrir" data-k="cf:' + g[0] + '">+ Agregar foto</button></div>';
    if(S.abierto === 'cf:' + g[0]) h += '<div class="inline"><div class="fld"><label for="cfFoto">Foto</label><input id="cfFoto" type="file" accept="image/*"></div>' +
      '<div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="ctFotoNueva" data-g="' + g[0] + '">Subir foto</button></div></div>';
    fs.forEach(function(f, k){
      h += '<div class="row' + (f.activo ? '' : ' off') + '">' + miniFoto(f, g[1]) + '<div class="nm"><b>Foto ' + (k + 1) + '</b><small>' + (f.foto_path ? 'Subida desde el panel' : 'Foto original de la página') + '</small></div>' +
        '<div class="ctl">' + flechas('sitio_fotos', f.id) + '<button class="btn-o btn-s" data-a="abrir" data-k="bf:' + f.id + '">Quitar</button></div>' +
        confirmarBorrar('bf:' + f.id, 'sitio_fotos', f.id, 'la foto ' + (k + 1)) + '</div>';
    });
    h += '</div>';
  });
  return h;
}
async function guardarTextos(){
  var filasTxt = TXT.map(function(x){
    var v = val('tx_' + x[0]).replace(/\r/g, '');
    return {clave:x[0], valor: v.trim() === x[2].trim() ? '' : v.trim(), actualizado: new Date().toISOString()};
  }).filter(function(r){ return (S.cTxt[r.clave] || '') !== r.valor; });
  if(!filasTxt.length){ E.ok('No había cambios en los textos.'); return; }
  var r = await sb.from('sitio_textos').upsert(filasTxt, {onConflict:'clave'}); if(r.error) throw r.error;
  E.ok('Textos guardados. Ya se ven en la página.');
}
async function fotoNueva(grupo){
  if(['inicio','quienes','equipo'].indexOf(grupo) < 0) return;
  var path = await E.subirFoto('cfFoto', 'sitio', 1600); if(!path) throw new Error('Elige una foto.');
  var ult = S.cFotos.filter(function(f){ return f.grupo === grupo; }).reduce(function(m, f){ return Math.max(m, f.orden || 0); }, 0);
  var r = await sb.from('sitio_fotos').insert({grupo:grupo, foto_path:path, orden:ult + 10}); if(r.error) throw r.error;
  S.abierto = null; E.ok('Foto agregada.');
}

/* ---------- Experiencias ---------- */
async function cargarExp(){
  var r = await sb.from('experiencias').select('*').order('destacada', {ascending:false}).order('orden').order('id'); if(r.error) throw r.error;
  S.cExp = r.data || [];
}
function expForm(x){
  var e = x || {};
  var sucs = '<option value="">Todas las sucursales</option>' + S.sucs.map(function(s){ return '<option value="' + esc(s.id) + '"' + (e.sucursal === s.id ? ' selected' : '') + '>' + esc(s.nombre) + '</option>'; }).join('');
  return '<div class="' + (x ? 'inline' : 'form') + '">' + (x ? '' : '<h3>Nueva experiencia</h3>') +
    '<div class="grid2"><div class="fld"><label for="exT">Título</label><input id="exT" type="text" maxlength="80" value="' + esc(e.titulo) + '"></div>' +
    '<div class="fld"><label for="exE">Etiqueta (ej. Taller, Temporada)</label><input id="exE" type="text" maxlength="40" value="' + esc(e.etiqueta) + '"></div></div>' +
    '<div class="fld"><label for="exX">Texto (opcional)</label><textarea id="exX" maxlength="400">' + esc(e.texto) + '</textarea></div>' +
    '<div class="grid2"><div class="fld"><label for="exS">Sucursal</label><select id="exS">' + sucs + '</select></div>' +
    '<div class="fld"><label><input id="exD" type="checkbox"' + (e.destacada ? ' checked' : '') + '> Destacada (sale grande)</label></div></div>' +
    '<div class="grid2"><div class="fld"><label for="exFe">Fecha de la experiencia (opcional)</label><input id="exFe" type="date" value="' + esc(e.fecha) + '"></div>' +
    '<div class="fld"><label for="exH">Hora (opcional)</label><input id="exH" type="time" value="' + esc(e.hora ? String(e.hora).slice(0, 5) : '') + '"></div></div>' +
    '<div class="grid2"><div class="fld"><label for="exP">Precio por persona (opcional)</label><input id="exP" type="text" inputmode="decimal" maxlength="10" placeholder="Ej. 350" value="' + esc(e.precio == null ? '' : e.precio) + '"></div>' +
    '<div class="fld"><label for="exL">Lugares disponibles (vacío = sin límite)</label><input id="exL" type="number" inputmode="numeric" min="0" max="999" step="1" value="' + esc(e.lugares == null ? '' : e.lugares) + '"></div></div>' +
    '<div class="note" style="margin:-4px 0 10px">Con fecha, la tarjeta se oculta sola al día siguiente. En la página sale el botón "Aparta tu lugar", que abre WhatsApp con el nombre y la fecha.</div>' +
    '<div class="grid2"><div class="fld"><label for="exI">Se muestra desde (opcional)</label><input id="exI" type="date" value="' + esc(e.desde) + '"></div>' +
    '<div class="fld"><label for="exF">Se oculta después del (opcional)</label><input id="exF" type="date" value="' + esc(e.hasta) + '"></div></div>' +
    '<div class="fld"><label for="exFoto">' + (x && (x.foto_path || x.img_base) ? 'Cambiar foto' : 'Foto') + '</label><input id="exFoto" type="file" accept="image/*"></div>' +
    '<div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="ctExpGuardar"' + (x ? ' data-id="' + x.id + '"' : '') + '>Guardar</button></div></div>';
}
function vistaExp(){
  var hoy = S.hoy;
  var h = '<h2 style="margin-bottom:6px">Experiencias</h2>' + aviso('Talleres, temporadas y eventos que salen en la portada. Con las fechas se muestran y se ocultan solos.');
  h += '<div class="box"><div class="in" style="padding-top:12px"><button class="btn-y btn-s" data-a="abrir" data-k="exNueva">+ Agregar experiencia</button></div>';
  if(S.abierto === 'exNueva') h += '<div style="padding:0 16px 12px">' + expForm(null) + '</div>';
  if(!S.cExp.length) h += '<div class="empty">Todavía no hay experiencias.</div>';
  S.cExp.forEach(function(x){
    var estado = !x.activo ? 'Oculta' : (x.fecha && x.fecha < hoy) ? 'Ya pasó' : (x.hasta && x.hasta < hoy) ? 'Ya terminó' : (x.desde && x.desde > hoy) ? 'Próximamente' : 'Visible';
    var datos = [x.fecha ? x.fecha + (x.hora ? ' ' + String(x.hora).slice(0, 5) : '') : '', x.precio != null ? fm(x.precio) + ' por persona' : '', x.lugares == null ? '' : x.lugares === 0 ? 'Lleno' : x.lugares === 1 ? 'Queda 1 lugar' : 'Quedan ' + x.lugares + ' lugares'].filter(Boolean).join(' · ');
    var fechas = (x.desde || x.hasta) ? ' · ' + (x.desde ? 'del ' + x.desde : '') + (x.hasta ? ' al ' + x.hasta : '') : '';
    h += '<div class="row' + (estado === 'Visible' ? '' : ' off') + '">' + miniFoto(x, x.titulo) +
      '<div class="nm"><b>' + esc(x.titulo) + (x.destacada ? ' <span class="tag y">Destacada</span>' : '') + '</b><small>' + esc(x.sucursal ? E.sucNombre(x.sucursal) : 'Todas las sucursales') + esc(fechas) + '</small>' + (datos ? '<small>' + esc(datos) + '</small>' : '') + '<small>' + esc(estado) + '</small></div>' +
      '<div class="ctl">' + (x.lugares == null ? '' : '<button class="btn-o btn-s" data-a="ctLug" data-id="' + x.id + '" data-d="-1" aria-label="Un lugar menos"' + (x.lugares === 0 ? ' disabled' : '') + '>−1 lugar</button><button class="btn-o btn-s" data-a="ctLug" data-id="' + x.id + '" data-d="1" aria-label="Un lugar más">+1</button>') +
      '<button class="' + (x.activo ? 'btn-r' : 'btn-o') + ' btn-s" data-a="ctTog" data-t="experiencias" data-id="' + x.id + '">' + (x.activo ? 'Visible' : 'Oculta') + '</button>' +
      flechas('experiencias', x.id) +
      '<button class="btn-p btn-s" data-a="abrir" data-k="exE:' + x.id + '">Editar</button><button class="btn-o btn-s" data-a="abrir" data-k="exB:' + x.id + '">Borrar</button></div>';
    if(S.abierto === 'exE:' + x.id) h += expForm(x);
    h += confirmarBorrar('exB:' + x.id, 'experiencias', x.id, x.titulo) + '</div>';
  });
  return h + '</div>';
}
async function expGuardar(id){
  var titulo = val('exT').replace(/\s+/g, ' ').trim();
  if(titulo.length < 2) throw new Error('Escribe el título.');
  var d = {titulo:titulo, etiqueta:val('exE').trim() || null, texto:val('exX').trim() || null, sucursal:val('exS') || null,
    destacada:E.checked('exD'), desde:val('exI') || null, hasta:val('exF') || null};
  if(d.desde && d.hasta && d.hasta < d.desde) throw new Error('La fecha de fin debe ser después del inicio.');
  d.fecha = val('exFe') || null; d.hora = val('exH') || null;
  if(d.hora && !d.fecha) throw new Error('Pon también la fecha de la experiencia.');
  var pr = val('exP').trim(); d.precio = null;
  if(pr){ var n = num(pr); if(!(n > 0 && n <= 100000)) throw new Error('Revisa el precio por persona.'); d.precio = n; }
  var lg = val('exL').trim(); d.lugares = null;
  if(lg !== ''){ var l = Number(lg); if(!(Number.isInteger(l) && l >= 0 && l <= 999)) throw new Error('Los lugares deben ser un número entero de 0 a 999.'); d.lugares = l; }
  var foto = await E.subirFoto('exFoto', 'sitio'); if(foto) d.foto_path = foto;
  var r;
  if(id) r = await sb.from('experiencias').update(d).eq('id', id);
  else { if(!foto) throw new Error('Agrega una foto para la experiencia.'); d.orden = S.cExp.reduce(function(m, x){ return Math.max(m, x.orden || 0); }, 0) + 10; r = await sb.from('experiencias').insert(d); }
  if(r.error) throw r.error;
  S.abierto = null; E.ok(id ? 'Experiencia actualizada.' : 'Experiencia agregada.');
}

/* ---------- Catálogo ---------- */
async function cargarCat(){
  var r = await sb.from('catalogo').select('*').order('orden').order('id'); if(r.error) throw r.error;
  S.cCat = r.data || [];
  var o = await sb.from('pastel_opciones').select('paso,nombre').in('paso', ['base','relleno','cobertura']).order('orden');
  S.cOpc = o.error ? [] : (o.data || []);
}
function lista(id, paso){
  return '<datalist id="' + id + '">' + S.cOpc.filter(function(o){ return o.paso === paso; }).map(function(o){ return '<option value="' + esc(o.nombre) + '">'; }).join('') + '</datalist>';
}
function catForm(x, tipo){
  var e = x || {}; tipo = x ? x.tipo : tipo;
  var esPastel = tipo === 'pastel';
  var ocultos = e.ocultar_en || [];
  return '<div class="' + (x ? 'inline' : 'form') + '">' + (x ? '' : '<h3>Agregar a ' + esc(TIPOS.filter(function(t){ return t[0] === tipo; })[0][1]) + '</h3>') +
    '<div class="grid2"><div class="fld"><label for="caN">Nombre</label><input id="caN" type="text" maxlength="80" value="' + esc(e.nombre) + '"></div>' +
    '<div class="fld"><label for="caP">' + (esPastel ? 'Precio fijo (vacío = lo calcula el personalizador)' : 'Precio desde') + '</label><input id="caP" type="text" inputmode="decimal" value="' + esc(e.precio) + '"></div></div>' +
    '<div class="fld"><label for="caD">Descripción</label><textarea id="caD" maxlength="600">' + esc(e.descripcion) + '</textarea></div>' +
    (esPastel ? '<div class="grid3"><div class="fld"><label for="caB">Bizcocho</label><input id="caB" list="dlB" maxlength="80" value="' + esc(e.base) + '">' + lista('dlB', 'base') + '</div>' +
      '<div class="fld"><label for="caR">Relleno</label><input id="caR" list="dlR" maxlength="80" value="' + esc(e.relleno) + '">' + lista('dlR', 'relleno') + '</div>' +
      '<div class="fld"><label for="caC">Cobertura</label><input id="caC" list="dlC" maxlength="80" value="' + esc(e.cobertura) + '">' + lista('dlC', 'cobertura') + '</div></div>' : '') +
    '<div class="grid2"><div class="fld"><label for="caE">Etiqueta en la foto (opcional, ej. Especialidad)</label><input id="caE" type="text" maxlength="30" value="' + esc(e.badge) + '"></div>' +
    '<div class="fld"><label for="caFoto">' + (x && (x.foto_path || x.img_base) ? 'Cambiar foto' : 'Foto') + '</label><input id="caFoto" type="file" accept="image/*"></div></div>' +
    (S.sucs.length > 1 ? '<div class="fld"><label>No mostrar en</label>' + S.sucs.map(function(s){ return '<label style="display:inline-flex;gap:6px;margin-right:14px;font-weight:400"><input type="checkbox" class="caOc" value="' + esc(s.id) + '"' + (ocultos.indexOf(s.id) >= 0 ? ' checked' : '') + '> ' + esc(s.nombre) + '</label>'; }).join('') + '</div>' : '') +
    '<div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="ctCatGuardar" data-tipo="' + tipo + '"' + (x ? ' data-id="' + x.id + '"' : '') + '>Guardar</button></div></div>';
}
function vistaCat(){
  var h = '<h2 style="margin-bottom:6px">Catálogo</h2>' + aviso('Los pasteles, diseños y especiales que salen en la página de Pasteles. Los bizcochos, rellenos y coberturas se cambian en Pasteles → Personalizador.');
  TIPOS.forEach(function(t){
    var xs = S.cCat.filter(function(x){ return x.tipo === t[0]; });
    h += '<div class="box"><h3>' + t[1] + ' <span class="tag">' + xs.length + '</span></h3><div class="in" style="padding-top:6px"><button class="btn-y btn-s" data-a="abrir" data-k="caN:' + t[0] + '">+ Agregar</button></div>';
    if(S.abierto === 'caN:' + t[0]) h += '<div style="padding:0 16px 12px">' + catForm(null, t[0]) + '</div>';
    xs.forEach(function(x){
      var oc = (x.ocultar_en || []).map(E.sucNombre).join(', ');
      h += '<div class="row' + (x.activo ? '' : ' off') + '">' + miniFoto(x, x.nombre) +
        '<div class="nm"><b>' + esc(x.nombre) + (x.badge ? ' <span class="tag y">' + esc(x.badge) + '</span>' : '') + '</b><small>' + (x.precio == null ? (t[0] === 'pastel' ? 'Precio del personalizador' : 'A cotizar') : 'Desde ' + fm(x.precio)) + (oc ? ' · no se muestra en ' + esc(oc) : '') + '</small></div>' +
        '<div class="ctl"><button class="' + (x.activo ? 'btn-r' : 'btn-o') + ' btn-s" data-a="ctTog" data-t="catalogo" data-id="' + x.id + '">' + (x.activo ? 'Visible' : 'Oculto') + '</button>' +
        flechas('catalogo', x.id) +
        '<button class="btn-p btn-s" data-a="abrir" data-k="caE:' + x.id + '">Editar</button><button class="btn-o btn-s" data-a="abrir" data-k="caB:' + x.id + '">Borrar</button></div>';
      if(S.abierto === 'caE:' + x.id) h += catForm(x);
      h += confirmarBorrar('caB:' + x.id, 'catalogo', x.id, x.nombre) + '</div>';
    });
    h += '</div>';
  });
  return h;
}
async function catGuardar(id, tipo){
  if(['pastel','diseno','especial'].indexOf(tipo) < 0) return;
  var nombre = val('caN').replace(/\s+/g, ' ').trim();
  if(nombre.length < 2) throw new Error('Escribe el nombre.');
  var p = val('caP').trim(), precio = p === '' ? null : num(p);
  if(precio !== null && (isNaN(precio) || precio < 0)) throw new Error('Precio inválido.');
  var d = {nombre:nombre, precio:precio, descripcion:val('caD').trim() || null, badge:val('caE').trim() || null,
    ocultar_en: Array.prototype.filter.call(document.querySelectorAll('.caOc'), function(c){ return c.checked; }).map(function(c){ return c.value; })};
  if(tipo === 'pastel'){ d.base = val('caB').trim() || null; d.relleno = val('caR').trim() || null; d.cobertura = val('caC').trim() || null; }
  var foto = await E.subirFoto('caFoto', 'sitio'); if(foto) d.foto_path = foto;
  var r;
  if(id) r = await sb.from('catalogo').update(d).eq('id', id);
  else { d.tipo = tipo; d.orden = S.cCat.filter(function(x){ return x.tipo === tipo; }).reduce(function(m, x){ return Math.max(m, x.orden || 0); }, 0) + 10; r = await sb.from('catalogo').insert(d); }
  if(r.error) throw (/duplicate/i.test(r.error.message) ? new Error('Ya existe "' + nombre + '" en esta sección.') : r.error);
  S.abierto = null; E.ok(id ? 'Guardado.' : nombre + ' agregado al catálogo.');
}

/* ---------- Comunes: mostrar/ocultar, mover, borrar ---------- */
async function tog(tabla, id){
  if(!TABLAS[tabla] || tabla === 'sitio_fotos') return;
  var x = filas(tabla).filter(function(r){ return String(r.id) === String(id); })[0]; if(!x) return;
  var r = await sb.from(tabla).update({activo: !x.activo}).eq('id', id); if(r.error) throw r.error;
}
async function lugares(id, delta){
  var x = S.cExp.filter(function(r){ return String(r.id) === String(id); })[0]; if(!x || x.lugares == null) return;
  var n = Math.max(0, Math.min(999, x.lugares + (delta > 0 ? 1 : -1)));
  var r = await sb.from('experiencias').update({lugares: n}).eq('id', id); if(r.error) throw r.error;
  E.ok(n === 0 ? x.titulo + ': ya está lleno.' : x.titulo + ': ' + (n === 1 ? 'queda 1 lugar.' : 'quedan ' + n + ' lugares.'));
}
async function mover(tabla, id, dir){
  if(!TABLAS[tabla]) return;
  var xs = filas(tabla), x = xs.filter(function(r){ return String(r.id) === String(id); })[0]; if(!x) return;
  var grupo = xs.filter(function(r){ return tabla === 'sitio_fotos' ? r.grupo === x.grupo : tabla === 'catalogo' ? r.tipo === x.tipo : r.destacada === x.destacada; });
  var i = grupo.indexOf(x), j = i + Number(dir); if(j < 0 || j >= grupo.length) return;
  // se renumera el grupo completo para que el orden quede limpio
  var nuevo = grupo.slice(); nuevo.splice(i, 1); nuevo.splice(j, 0, x);
  for(var k = 0; k < nuevo.length; k++){
    if(nuevo[k].orden === (k + 1) * 10) continue;
    var r = await sb.from(tabla).update({orden:(k + 1) * 10}).eq('id', nuevo[k].id); if(r.error) throw r.error;
  }
}
async function borrar(tabla, id){
  if(!TABLAS[tabla]) return;
  var r = await sb.from(tabla).delete().eq('id', id); if(r.error) throw r.error;
  S.abierto = null; E.ok('Borrado.');
}

E.VISTAS.pagina = vistaPagina; E.CARGAS.pagina = cargarPagina;
E.VISTAS.experiencias = vistaExp; E.CARGAS.experiencias = cargarExp;
E.VISTAS.catalogo = vistaCat; E.CARGAS.catalogo = cargarCat;
S.cTxt = {}; S.cFotos = []; S.cExp = []; S.cCat = []; S.cOpc = [];
E.ACC_EXTRA = {
  ctTextos: function(b, correr){ return correr(b, guardarTextos, true); },
  ctFotoNueva: function(b, correr){ return correr(b, function(){ return fotoNueva(b.getAttribute('data-g')); }, true); },
  ctExpGuardar: function(b, correr){ return correr(b, function(){ return expGuardar(b.getAttribute('data-id')); }, true); },
  ctCatGuardar: function(b, correr){ return correr(b, function(){ return catGuardar(b.getAttribute('data-id'), b.getAttribute('data-tipo')); }, true); },
  ctTog: function(b, correr){ return correr(null, function(){ return tog(b.getAttribute('data-t'), b.getAttribute('data-id')); }, true); },
  ctLug: function(b, correr){ return correr(null, function(){ return lugares(b.getAttribute('data-id'), Number(b.getAttribute('data-d'))); }, true); },
  ctMover: function(b, correr){ return correr(null, function(){ return mover(b.getAttribute('data-t'), b.getAttribute('data-id'), b.getAttribute('data-d')); }, true); },
  ctBorrar: function(b, correr){ return correr(b, function(){ return borrar(b.getAttribute('data-t'), b.getAttribute('data-id')); }, true); }
};
})();

/* ================= Bloque 6: Merch (solo Administrador) =================
   Sudaderas, gorras y más. Se piden por WhatsApp desde la página. */
(function(){
'use strict';
var E = window.__ET, sb = E.sb, S = E.S, esc = E.esc, fm = E.fm, num = E.num, val = E.val;
var TALLAS = ['XS','S','M','L','XL','XXL','Unitalla'];
var FOTOS_BASE = {'merch-bekind':'merch-bekind.webp'};   // fotos que vienen con la página

function fotoMerch(x){
  if(x.foto_path) return E.phHTML(x.nombre, x.foto_path);
  var u = FOTOS_BASE[x.img_base];
  return u ? '<div class="ph" style="background-image:url(\'' + u + '\')" aria-hidden="true"></div>' : E.phHTML(x.nombre, null);
}
function porId(id){ return S.mMer.filter(function(r){ return String(r.id) === String(id); })[0]; }

async function cargarMerch(){
  var r = await sb.from('mercancia').select('*').order('orden').order('id'); if(r.error) throw r.error;
  S.mMer = r.data || [];
}
function merchForm(x){
  var e = x || {}, tallas = e.tallas || [], ago = e.agotadas || [], ocultos = e.ocultar_en || [];
  var sel = TALLAS.map(function(t, i){
    var v = tallas.indexOf(t) < 0 ? '' : (ago.indexOf(t) < 0 ? 'si' : 'ago');
    return '<div class="fld" style="margin-top:0"><label for="mrT' + i + '">' + esc(t) + '</label><select id="mrT' + i + '">' +
      '<option value=""' + (v === '' ? ' selected' : '') + '>No</option>' +
      '<option value="si"' + (v === 'si' ? ' selected' : '') + '>Sí, hay</option>' +
      '<option value="ago"' + (v === 'ago' ? ' selected' : '') + '>Agotada</option></select></div>';
  }).join('');
  return '<div class="' + (x ? 'inline' : 'form') + '">' + (x ? '' : '<h3>Nuevo producto de merch</h3>') +
    '<div class="grid2"><div class="fld"><label for="mrN">Nombre</label><input id="mrN" type="text" maxlength="80" value="' + esc(e.nombre) + '" placeholder="Ej. Sudadera Be Kind"></div>' +
    '<div class="fld"><label for="mrP">Precio (vacío = pregunta por WhatsApp)</label><input id="mrP" type="text" inputmode="decimal" value="' + esc(e.precio) + '"></div></div>' +
    '<div class="fld"><label for="mrD">Descripción (opcional)</label><textarea id="mrD" maxlength="300">' + esc(e.descripcion) + '</textarea></div>' +
    '<div class="grid2"><div class="fld"><label for="mrE">Etiqueta en la foto (opcional, ej. Nuevo)</label><input id="mrE" type="text" maxlength="20" value="' + esc(e.etiqueta) + '"></div>' +
    '<div class="fld"><label for="mrFoto">' + (x && (x.foto_path || x.img_base) ? 'Cambiar foto' : 'Foto') + '</label><input id="mrFoto" type="file" accept="image/*"></div></div>' +
    '<div class="fld"><label>Tallas</label><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px">' + sel + '</div>' +
    '<div class="note">Si no lleva talla (ej. termo o tote bag), deja todas en "No".</div></div>' +
    (S.sucs.length > 1 ? '<div class="fld"><label>No mostrar en</label>' + S.sucs.map(function(s){ return '<label style="display:inline-flex;gap:6px;margin-right:14px;font-weight:400"><input type="checkbox" class="mrOc" value="' + esc(s.id) + '"' + (ocultos.indexOf(s.id) >= 0 ? ' checked' : '') + '> ' + esc(s.nombre) + '</label>'; }).join('') + '</div>' : '') +
    '<div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="mrGuardar"' + (x ? ' data-id="' + x.id + '"' : '') + '>Guardar</button></div></div>';
}
function vistaMerch(){
  var h = '<h2 style="margin-bottom:6px">Merch</h2><p style="margin:0 0 14px;color:#5c4f4c">Sudaderas, gorras y todo lo que vayan sacando. Sale en la portada de la página y los clientes la piden por WhatsApp a su sucursal.</p>';
  h += '<div class="box"><div class="in" style="padding-top:12px"><button class="btn-y btn-s" data-a="abrir" data-k="mrNuevo">+ Agregar producto</button></div>';
  if(S.abierto === 'mrNuevo') h += '<div style="padding:0 16px 12px">' + merchForm(null) + '</div>';
  if(!S.mMer.length) h += '<div class="empty">Todavía no hay merch. Agrega el primer producto con su foto.</div>';
  S.mMer.forEach(function(x){
    var t = (x.tallas || []).filter(function(s){ return (x.agotadas || []).indexOf(s) < 0; });
    var a = (x.tallas || []).filter(function(s){ return (x.agotadas || []).indexOf(s) >= 0; });
    var oc = (x.ocultar_en || []).map(E.sucNombre).join(', ');
    var info = (x.precio == null ? 'Sin precio (se pregunta por WhatsApp)' : fm(x.precio)) +
      ((x.tallas || []).length ? ' · Tallas: ' + (t.length ? t.join(', ') : 'ninguna disponible') + (a.length ? ' (agotada: ' + a.join(', ') + ')' : '') : '') +
      (oc ? ' · no se muestra en ' + oc : '');
    h += '<div class="row' + (x.activo && !x.agotado ? '' : ' off') + '">' + fotoMerch(x) +
      '<div class="nm"><b>' + esc(x.nombre) + (x.etiqueta ? ' <span class="tag y">' + esc(x.etiqueta) + '</span>' : '') + (x.agotado ? ' <span class="tag">Agotado</span>' : '') + '</b><small>' + esc(info) + '</small></div>' +
      '<div class="ctl"><button class="' + (x.activo ? 'btn-r' : 'btn-o') + ' btn-s" data-a="mrTog" data-c="activo" data-id="' + x.id + '">' + (x.activo ? 'Visible' : 'Oculto') + '</button>' +
      '<button class="btn-o btn-s" data-a="mrTog" data-c="agotado" data-id="' + x.id + '">' + (x.agotado ? 'Ya hay otra vez' : 'Marcar agotado') + '</button>' +
      '<button class="btn-p btn-s" data-a="mrMover" data-id="' + x.id + '" data-d="-1" aria-label="Subir">↑</button>' +
      '<button class="btn-p btn-s" data-a="mrMover" data-id="' + x.id + '" data-d="1" aria-label="Bajar">↓</button>' +
      '<button class="btn-p btn-s" data-a="abrir" data-k="mrE:' + x.id + '">Editar</button><button class="btn-o btn-s" data-a="abrir" data-k="mrB:' + x.id + '">Borrar</button></div>';
    if(S.abierto === 'mrE:' + x.id) h += merchForm(x);
    if(S.abierto === 'mrB:' + x.id) h += '<div class="inline">¿Borrar <b>' + esc(x.nombre) + '</b>? No se puede deshacer. Si solo se acabó, mejor usa "Agotado".<div class="acts"><button class="btn-o" data-a="cerrar">No</button>' +
      '<button class="btn-r" data-a="mrBorrar" data-id="' + x.id + '">Sí, borrar</button></div></div>';
    h += '</div>';
  });
  return h + '</div>';
}
async function guardar(id){
  var nombre = val('mrN').replace(/\s+/g, ' ').trim();
  if(nombre.length < 2) throw new Error('Escribe el nombre.');
  var p = val('mrP').trim(), precio = p === '' ? null : num(p);
  if(precio !== null && (isNaN(precio) || precio <= 0 || precio > 100000)) throw new Error('Revisa el precio: debe ser mayor a $0 y menor a $100,000. Si no tiene precio, déjalo vacío.');
  var tallas = [], agotadas = [];
  TALLAS.forEach(function(t, i){ var v = val('mrT' + i); if(v){ tallas.push(t); if(v === 'ago') agotadas.push(t); } });
  var d = {nombre:nombre, precio:precio, descripcion:val('mrD').trim() || null, etiqueta:val('mrE').trim() || null, tallas:tallas, agotadas:agotadas,
    ocultar_en: Array.prototype.filter.call(document.querySelectorAll('.mrOc'), function(c){ return c.checked; }).map(function(c){ return c.value; })};
  var foto = await E.subirFoto('mrFoto', 'sitio'); if(foto){ d.foto_path = foto; d.img_base = null; }
  var r;
  if(id) r = await sb.from('mercancia').update(d).eq('id', id);
  else { if(!foto) throw new Error('Agrega una foto del producto.'); d.orden = S.mMer.reduce(function(m, x){ return Math.max(m, x.orden || 0); }, 0) + 10; r = await sb.from('mercancia').insert(d); }
  if(r.error) throw (/duplicate/i.test(r.error.message) ? new Error('Ya existe un producto llamado "' + nombre + '".') : r.error);
  S.abierto = null; E.ok(id ? 'Guardado.' : nombre + ' ya sale en la página.');
}
async function tog(id, campo){
  if(campo !== 'activo' && campo !== 'agotado') return;
  var x = porId(id); if(!x) return;
  var d = {}; d[campo] = !x[campo];
  var r = await sb.from('mercancia').update(d).eq('id', id); if(r.error) throw r.error;
}
async function mover(id, dir){
  var x = porId(id); if(!x) return;
  var i = S.mMer.indexOf(x), j = i + Number(dir); if(j < 0 || j >= S.mMer.length) return;
  var nuevo = S.mMer.slice(); nuevo.splice(i, 1); nuevo.splice(j, 0, x);
  for(var k = 0; k < nuevo.length; k++){
    if(nuevo[k].orden === (k + 1) * 10) continue;
    var r = await sb.from('mercancia').update({orden:(k + 1) * 10}).eq('id', nuevo[k].id); if(r.error) throw r.error;
  }
}
async function borrar(id){
  var r = await sb.from('mercancia').delete().eq('id', id); if(r.error) throw r.error;
  S.abierto = null; E.ok('Borrado.');
}

E.VISTAS.merch = vistaMerch; E.CARGAS.merch = cargarMerch;
S.mMer = [];
E.ACC_EXTRA = E.ACC_EXTRA || {};
E.ACC_EXTRA.mrGuardar = function(b, correr){ return correr(b, function(){ return guardar(b.getAttribute('data-id')); }, true); };
E.ACC_EXTRA.mrTog = function(b, correr){ return correr(null, function(){ return tog(b.getAttribute('data-id'), b.getAttribute('data-c')); }, true); };
E.ACC_EXTRA.mrMover = function(b, correr){ return correr(null, function(){ return mover(b.getAttribute('data-id'), b.getAttribute('data-d')); }, true); };
E.ACC_EXTRA.mrBorrar = function(b, correr){ return correr(b, function(){ return borrar(b.getAttribute('data-id')); }, true); };
})();

/* ================= Bloque 7: Apariencia (solo Administrador) =================
   Colores, fondo, tipografía y fotos de portadas. Lo vacío = lo original de la marca. */
(function(){
'use strict';
var E = window.__ET, sb = E.sb, S = E.S, esc = E.esc, val = E.val;
var SB_PUB = 'https://kizywhlnahblwhapfznt.supabase.co/storage/v1/object/public/';
var COLORES = [
  ['color_rojo',  'Principal (botones y títulos)', '#C0272D'],
  ['color_vino',  'Oscuro (encabezados vino)',     '#8f1c21'],
  ['color_crema', 'Paneles y tarjetas',            '#FFFAC6'],
  ['color_rosa',  'Acento (rosa)',                 '#F6C9CE'],
  ['color_tinta', 'Texto y bordes',                '#241010'],
  ['color_fondo', 'Fondo detrás del patrón',       '#EDB9BD']
];
var FUENTES_TIT = ['Playfair Display','Lora','Merriweather','DM Serif Display','Fraunces','Cormorant Garamond','Abril Fatface','Pacifico','Lobster','Dancing Script','Amatic SC','Fredoka','Baloo 2','Poppins','Montserrat','Josefin Sans','Comfortaa','Raleway'];
var FUENTES_TXT = ['Inter','Poppins','Montserrat','Nunito','Lato','Open Sans','Raleway','Quicksand','Work Sans','DM Sans','Karla','Source Sans 3','Josefin Sans'];
var PORTADAS = [
  ['hero_pasteles', 'Portada de la página Pasteles', 'Van rotando arriba de la página.'],
  ['hero_dia', 'Portada de Menú del día', 'Van rotando arriba de la página.'],
  ['hero_menu', 'Portada de Bebidas', 'Van rotando arriba de la página.'],
  ['hero_desayunos', 'Portada de Desayunos', 'Van rotando arriba de la página.'],
  ['hero_bowls', 'Portada de Bowls', 'Van rotando arriba de la página.'],
  ['tile_dia', 'Acceso "Menú del día" en la portada', 'Se usa la primera foto.'],
  ['tile_pasteles', 'Acceso "Pasteles" en la portada', 'Se usa la primera foto.'],
  ['tile_menu', 'Acceso "Bebidas" en la portada', 'Se usa la primera foto.'],
  ['tile_desayunos', 'Acceso "Desayunos" en la portada', 'Se usa la primera foto.'],
  ['tile_bowls', 'Acceso "Bowls" en la portada', 'Se usa la primera foto.']
];
var HEX = /^#[0-9A-Fa-f]{6}$/, NOMBRE = /^[A-Za-z0-9 ]{2,40}$/;

function T(k){ return S.apTema[k] || ''; }
function lum(hex){
  var n = parseInt(hex.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255].map(function(v){ v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contraste(a, b){ var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
function colorActual(k){ var d = COLORES.filter(function(c){ return c[0] === k; })[0]; return T(k) || d[2]; }
function cargarFuente(n){
  if(!n || !NOMBRE.test(n) || document.querySelector('link[data-fprev="' + n + '"]')) return;
  var l = document.createElement('link'); l.rel = 'stylesheet'; l.setAttribute('data-fprev', n);
  l.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(n).replace(/%20/g, '+') + '&display=swap';
  document.head.appendChild(l);
}
function caraPropia(fam, archivo){
  if(!archivo || document.getElementById('fp-' + fam)) return;
  var st = document.createElement('style'); st.id = 'fp-' + fam;
  st.textContent = "@font-face{font-family:'" + fam + "';src:url('" + SB_PUB + 'fuentes/' + archivo + "');font-display:swap;}";
  document.head.appendChild(st);
}

async function cargarApariencia(){
  var t = await sb.from('sitio_tema').select('clave,valor'); if(t.error) throw t.error;
  S.apTema = {}; (t.data || []).forEach(function(r){ S.apTema[r.clave] = r.valor; });
  var p = await sb.from('sitio_portadas').select('*').order('orden').order('id'); if(p.error) throw p.error;
  S.apPort = p.data || [];
}

function selFuente(id, lista, actual, original){
  var enLista = !actual || lista.indexOf(actual) >= 0;
  return '<select id="' + id + '" data-fsel="1"><option value="">' + original + '</option>' +
    lista.map(function(f){ return '<option' + (f === actual ? ' selected' : '') + '>' + esc(f) + '</option>'; }).join('') +
    '<option value="__otra"' + (enLista ? '' : ' selected') + '>Otra de Google Fonts…</option></select>' +
    '<input id="' + id + 'O" type="text" maxlength="40" placeholder="Nombre exacto, ej. Bebas Neue" value="' + (enLista ? '' : esc(actual)) + '" style="margin-top:6px' + (enLista ? ';display:none' : '') + '">';
}
function bloqueFuente(tipo, titulo, lista, original){
  var k = tipo === 'tit' ? 'fuente_titulos' : 'fuente_texto', ka = k + '_archivo';
  var h = '<div class="fld"><label for="ap_' + tipo + '">' + titulo + '</label>';
  if(T(ka)) h += '<div class="row" style="padding:8px 0;border:none"><div class="nm"><b>Usando su propio archivo de letra</b><small>' + esc(T(ka)) + '</small></div><button class="btn-o btn-s" data-a="apQuitarFuente" data-k="' + ka + '">Quitar archivo</button></div>';
  else h += selFuente('ap_' + tipo, lista, T(k), original);
  h += '<div class="note" style="margin-top:8px">¿Tiene su propia letra? Sube el archivo (.woff2, .woff, .ttf u .otf, máx. 2 MB):</div><input id="ap_' + tipo + 'F" type="file" accept=".woff2,.woff,.ttf,.otf"></div>';
  return h;
}
function previa(){
  var c = {}; COLORES.forEach(function(x){ c[x[0]] = colorActual(x[0]); });
  var ft = T('fuente_titulos_archivo') ? "'ETPrevT'" : (T('fuente_titulos') ? "'" + T('fuente_titulos') + "'" : 'Georgia');
  var fx = T('fuente_texto_archivo') ? "'ETPrevX'" : (T('fuente_texto') ? "'" + T('fuente_texto') + "'" : "'Helvetica Neue'");
  return '<div id="apPrev" style="background:' + c.color_fondo + ';padding:16px;border:2px solid ' + c.color_tinta + '">' +
    '<div data-p="vino" style="background:' + c.color_vino + ';padding:12px 14px;margin-bottom:12px;box-shadow:4px 4px 0 ' + c.color_tinta + '"><div style="color:' + c.color_crema + ';font-size:11px;letter-spacing:2px;font-weight:700">HECHO EN EL TALLER</div><div data-p="tit" style="color:#fff;font-size:22px;font-family:' + ft + ',Georgia,serif">Nuestra merch</div></div>' +
    '<div data-p="card" style="background:' + c.color_crema + ';border:2px solid ' + c.color_tinta + ';box-shadow:4px 4px 0 ' + c.color_tinta + ';padding:12px;max-width:260px">' +
    '<div data-p="tit2" style="color:' + c.color_tinta + ';font-size:17px;font-weight:700;font-family:' + ft + ',Georgia,serif">Sudadera Be Kind</div>' +
    '<div data-p="txt" style="color:' + c.color_tinta + ';font-size:13px;margin:4px 0 8px;font-family:' + fx + ',Arial,sans-serif">Sudadera negra con nuestro lema en la espalda.</div>' +
    '<div style="display:flex;gap:6px;margin-bottom:8px"><span data-p="chip" style="border:2px solid ' + c.color_tinta + ';padding:6px 10px;font-weight:700;background:' + c.color_rosa + '">M</span><span data-p="chip2" style="border:2px solid ' + c.color_rojo + ';padding:6px 10px;font-weight:700;background:' + c.color_rojo + ';color:#fff">L</span></div>' +
    '<div data-p="btn" style="background:' + c.color_rojo + ';color:#fff;border:2px solid ' + c.color_tinta + ';padding:10px;text-align:center;font-weight:700">Pedir por WhatsApp</div></div></div>' +
    '<div id="apAviso" class="note" style="margin-top:8px"></div>';
}
function avisoContraste(c){
  var a = [];
  if(contraste(c.color_tinta, c.color_crema) < 4.5) a.push('El texto se lee poco sobre los paneles: usa un texto más oscuro o paneles más claros.');
  if(contraste('#FFFFFF', c.color_rojo) < 3) a.push('Las letras blancas de los botones se leen poco: usa un color principal más fuerte.');
  if(contraste('#FFFFFF', c.color_vino) < 3) a.push('Las letras blancas de los encabezados se leen poco: usa un color oscuro más fuerte.');
  return a.length ? 'Ojo: ' + a.join(' ') : 'Los colores se leen bien.';
}

function vistaApariencia(){
  var h = '<h2 style="margin-bottom:6px">Apariencia</h2><p style="margin:0 0 14px;color:#5c4f4c">Colores, fondo, tipografía y fotos de portadas de la página. Si algo no te gusta, "Volver a lo original" regresa todo a la marca.</p>';
  h += '<div class="box"><h3>Vista previa</h3><div class="in">' + previa() + '</div></div>';
  h += '<div class="box"><h3>Colores</h3><div class="in"><div class="grid3">' + COLORES.map(function(x){
    return '<div class="fld"><label for="ap_' + x[0] + '">' + esc(x[1]) + '</label><input id="ap_' + x[0] + '" type="color" data-col="' + x[0] + '" value="' + esc(colorActual(x[0]).toLowerCase()) + '" style="padding:2px 4px;height:46px"><div class="note">' + (T(x[0]) ? 'Cambiado · original ' + x[2] : 'Original de la marca') + '</div></div>';
  }).join('') + '</div></div></div>';
  var tipo = T('fondo_tipo') || 'patron';
  h += '<div class="box"><h3>Fondo de la página</h3><div class="in">' +
    [['patron','Patrón de dibujos de la marca'],['imagen','Una imagen propia'],['color','Color liso (el "Fondo detrás del patrón" de arriba)']].map(function(o){
      return '<label style="display:flex;gap:8px;align-items:center;margin:6px 0;font-weight:400"><input type="radio" name="apFt" value="' + o[0] + '"' + (tipo === o[0] ? ' checked' : '') + ' style="width:22px;height:22px"> ' + o[1] + '</label>'; }).join('') +
    '<div class="grid2"><div class="fld"><label for="apFondo">Imagen de fondo' + (T('fondo_imagen') ? ' (ya hay una; sube otra para cambiarla)' : '') + '</label><input id="apFondo" type="file" accept="image/*"></div>' +
    '<div class="fld"><label for="apModo">Cómo se acomoda la imagen</label><select id="apModo"><option value="mosaico"' + (T('fondo_modo') !== 'cubrir' ? ' selected' : '') + '>Mosaico (se repite, ideal para patrones)</option><option value="cubrir"' + (T('fondo_modo') === 'cubrir' ? ' selected' : '') + '>Cubrir toda la pantalla (ideal para una foto)</option></select></div></div></div></div>';
  h += '<div class="box"><h3>Tipografía</h3><div class="in">' +
    bloqueFuente('tit', 'Letra de los títulos', FUENTES_TIT, 'Original (Georgia)') +
    bloqueFuente('txt', 'Letra del texto', FUENTES_TXT, 'Original (Helvetica)') +
    '<div class="note">Las letras de la lista son de Google Fonts y se pueden usar gratis en la página.</div></div></div>';
  h += '<div class="box"><div class="in" style="padding-top:12px"><div class="acts"><button class="btn-r" data-a="apGuardar">Guardar apariencia</button><button class="btn-o" data-a="abrir" data-k="apReset">Volver a lo original</button></div>' +
    (S.abierto === 'apReset' ? '<div class="inline">¿Regresar colores, fondo y letras a los originales de la marca? (Las fotos de portadas no cambian.)<div class="acts"><button class="btn-o" data-a="cerrar">No</button><button class="btn-r" data-a="apReset">Sí, volver a lo original</button></div></div>' : '') + '</div></div>';
  h += '<h3 style="margin:22px 0 8px">Fotos de portadas</h3><p style="margin:0 0 10px;color:#5c4f4c">Las fotos grandes de arriba de cada página y las de los accesos de la portada. Las de Inicio, Quiénes somos y Equipo están en "Textos y fotos"; las de eventos, en "Experiencias".</p>';
  PORTADAS.forEach(function(g){
    var fs = S.apPort.filter(function(f){ return f.seccion === g[0]; });
    h += '<div class="box"><h3>' + esc(g[1]) + ' <span class="tag">' + fs.length + '</span></h3><div class="in" style="padding-top:6px"><p style="margin:0 0 10px;color:#5c4f4c">' + esc(g[2]) + ' Si quitas todas, se usan las originales.</p><button class="btn-y btn-s" data-a="abrir" data-k="apF:' + g[0] + '">+ Agregar foto</button></div>';
    if(S.abierto === 'apF:' + g[0]) h += '<div class="inline"><div class="fld"><label for="apPF">Foto</label><input id="apPF" type="file" accept="image/*"></div><div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="apPortNueva" data-s="' + g[0] + '">Subir foto</button></div></div>';
    fs.forEach(function(f, k){
      h += '<div class="row">' + (f.foto_path ? E.phHTML(g[1], f.foto_path) : '<div class="ph" aria-hidden="true" style="font-size:11px;text-align:center;line-height:1.1">Foto<br>original</div>') +
        '<div class="nm"><b>Foto ' + (k + 1) + (k === 0 && g[0].indexOf('tile_') === 0 ? ' (la que se ve)' : '') + '</b><small>' + (f.foto_path ? 'Subida desde el panel' : 'Foto original de la página') + '</small></div>' +
        '<div class="ctl"><button class="btn-p btn-s" data-a="apPortMover" data-id="' + f.id + '" data-d="-1" aria-label="Subir">↑</button><button class="btn-p btn-s" data-a="apPortMover" data-id="' + f.id + '" data-d="1" aria-label="Bajar">↓</button>' +
        '<button class="btn-o btn-s" data-a="abrir" data-k="apQ:' + f.id + '">Quitar</button></div>' +
        (S.abierto === 'apQ:' + f.id ? '<div class="inline">¿Quitar la foto ' + (k + 1) + '?<div class="acts"><button class="btn-o" data-a="cerrar">No</button><button class="btn-r" data-a="apPortQuitar" data-id="' + f.id + '">Sí, quitar</button></div></div>' : '') + '</div>';
    });
    h += '</div>';
  });
  setTimeout(montarPrevia, 0);
  return h;
}

/* Vista previa en vivo mientras se eligen colores y letras */
function leerColores(){
  var c = {}; COLORES.forEach(function(x){ var el = document.getElementById('ap_' + x[0]); c[x[0]] = el && HEX.test(el.value) ? el.value : colorActual(x[0]); }); return c;
}
function nombreElegido(tipo){
  var s = document.getElementById('ap_' + tipo); if(!s) return null;
  if(s.value === '__otra'){ var o = (document.getElementById('ap_' + tipo + 'O') || {}).value || ''; o = o.replace(/\s+/g, ' ').trim(); return NOMBRE.test(o) ? o : ''; }
  return s.value;
}
function montarPrevia(){
  var p = document.getElementById('apPrev'); if(!p) return;
  if(T('fuente_titulos_archivo')) caraPropia('ETPrevT', T('fuente_titulos_archivo'));
  if(T('fuente_texto_archivo')) caraPropia('ETPrevX', T('fuente_texto_archivo'));
  cargarFuente(T('fuente_titulos')); cargarFuente(T('fuente_texto'));
  actualizarPrevia();
}
function actualizarPrevia(){
  var p = document.getElementById('apPrev'); if(!p) return;
  var c = leerColores(), q = function(s){ return p.querySelector('[data-p="' + s + '"]'); };
  p.style.background = c.color_fondo; p.style.borderColor = c.color_tinta;
  q('vino').style.background = c.color_vino; q('vino').style.boxShadow = '4px 4px 0 ' + c.color_tinta; q('vino').firstChild.style.color = c.color_crema;
  q('card').style.background = c.color_crema; q('card').style.borderColor = c.color_tinta; q('card').style.boxShadow = '4px 4px 0 ' + c.color_tinta;
  q('tit2').style.color = c.color_tinta; q('txt').style.color = c.color_tinta;
  q('chip').style.background = c.color_rosa; q('chip').style.borderColor = c.color_tinta;
  q('chip2').style.background = c.color_rojo; q('chip2').style.borderColor = c.color_rojo;
  q('btn').style.background = c.color_rojo; q('btn').style.borderColor = c.color_tinta;
  var ft = nombreElegido('tit'), fx = nombreElegido('txt');
  if(ft !== null){ cargarFuente(ft); q('tit').style.fontFamily = q('tit2').style.fontFamily = (ft ? "'" + ft + "'," : '') + 'Georgia,serif'; }
  if(fx !== null){ cargarFuente(fx); q('txt').style.fontFamily = (fx ? "'" + fx + "'," : '') + "'Helvetica Neue',Arial,sans-serif"; }
  var a = document.getElementById('apAviso'); if(a) a.textContent = avisoContraste(c);
}
document.addEventListener('input', function(e){ if(e.target && e.target.id && e.target.id.indexOf('ap_') === 0) actualizarPrevia(); });
document.addEventListener('change', function(e){
  var t = e.target; if(!t || !t.getAttribute) return;
  if(t.getAttribute('data-fsel')){ var o = document.getElementById(t.id + 'O'); if(o) o.style.display = t.value === '__otra' ? '' : 'none'; actualizarPrevia(); }
});

async function subirFuente(inputId){
  var inp = document.getElementById(inputId); if(!inp || !inp.files || !inp.files[0]) return null;
  var f = inp.files[0], m = /\.(woff2|woff|ttf|otf)$/i.exec(f.name);
  if(!m) throw new Error('El archivo de letra debe ser .woff2, .woff, .ttf u .otf.');
  if(f.size > 2 * 1024 * 1024) throw new Error('El archivo de letra pesa más de 2 MB.');
  var ext = m[1].toLowerCase(), nombre = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)) + '.' + ext;
  var cuerpo = new Blob([f], {type: 'font/' + ext});   // el tipo correcto aunque Windows lo marque distinto
  var r = await sb.storage.from('fuentes').upload(nombre, cuerpo, {contentType: 'font/' + ext, cacheControl: '31536000', upsert: false});
  if(r.error) throw r.error;
  return nombre;
}
async function guardar(){
  var filas = [], borrar = [];
  function poner(k, v){ if(v) filas.push({clave:k, valor:v, actualizado:new Date().toISOString()}); else borrar.push(k); }
  COLORES.forEach(function(x){
    var v = (val('ap_' + x[0]) || '').toLowerCase();
    if(!HEX.test(v)) throw new Error('Color inválido.');
    poner(x[0], v === x[2].toLowerCase() ? '' : v);
  });
  var tipo = (document.querySelector('input[name="apFt"]:checked') || {}).value || 'patron';
  var foto = await E.subirFoto('apFondo', 'sitio', 1600);
  var img = foto || T('fondo_imagen');
  if(tipo === 'imagen' && !img) throw new Error('Sube una imagen para el fondo, o elige otra opción.');
  poner('fondo_tipo', tipo === 'patron' ? '' : tipo);
  if(foto) poner('fondo_imagen', foto);
  poner('fondo_modo', val('apModo') === 'cubrir' ? 'cubrir' : '');
  [['tit','fuente_titulos'],['txt','fuente_texto']].forEach(function(f){
    var n = nombreElegido(f[0]);
    if(n === null) return;                                   // usa archivo propio
    if(document.getElementById('ap_' + f[0]).value === '__otra' && !n) throw new Error('Escribe el nombre de la letra de Google Fonts (solo letras, números y espacios).');
    poner(f[1], n);
  });
  var at = await subirFuente('ap_titF'); if(at){ poner('fuente_titulos_archivo', at); }
  var ax = await subirFuente('ap_txtF'); if(ax){ poner('fuente_texto_archivo', ax); }
  borrar = borrar.filter(function(k){ return S.apTema[k] != null; });
  if(filas.length){ var r = await sb.from('sitio_tema').upsert(filas, {onConflict:'clave'}); if(r.error) throw r.error; }
  if(borrar.length){ var d = await sb.from('sitio_tema').delete().in('clave', borrar); if(d.error) throw d.error; }
  E.ok('Apariencia guardada. Ya se ve en la página (recárgala para verla).');
}
async function reset(){
  var d = await sb.from('sitio_tema').delete().in('clave', COLORES.map(function(x){ return x[0]; }).concat(['fondo_tipo','fondo_imagen','fondo_modo','fuente_titulos','fuente_texto','fuente_titulos_archivo','fuente_texto_archivo']));
  if(d.error) throw d.error;
  S.abierto = null; E.ok('Listo: la página volvió a los colores, fondo y letras originales.');
}
async function quitarFuente(k){
  if(k !== 'fuente_titulos_archivo' && k !== 'fuente_texto_archivo') return;
  var d = await sb.from('sitio_tema').delete().eq('clave', k); if(d.error) throw d.error;
  E.ok('Se quitó el archivo de letra.');
}
async function portNueva(sec){
  if(!PORTADAS.some(function(g){ return g[0] === sec; })) return;
  var path = await E.subirFoto('apPF', 'sitio', 1600); if(!path) throw new Error('Elige una foto.');
  var ult = S.apPort.filter(function(f){ return f.seccion === sec; }).reduce(function(m, f){ return Math.max(m, f.orden || 0); }, 0);
  var r = await sb.from('sitio_portadas').insert({seccion:sec, foto_path:path, orden:ult + 10}); if(r.error) throw r.error;
  S.abierto = null; E.ok('Foto agregada.');
}
async function portMover(id, dir){
  var x = S.apPort.filter(function(r){ return String(r.id) === String(id); })[0]; if(!x) return;
  var g = S.apPort.filter(function(r){ return r.seccion === x.seccion; });
  var i = g.indexOf(x), j = i + Number(dir); if(j < 0 || j >= g.length) return;
  var n = g.slice(); n.splice(i, 1); n.splice(j, 0, x);
  for(var k = 0; k < n.length; k++){
    if(n[k].orden === (k + 1) * 10) continue;
    var r = await sb.from('sitio_portadas').update({orden:(k + 1) * 10}).eq('id', n[k].id); if(r.error) throw r.error;
  }
}
async function portQuitar(id){
  var r = await sb.from('sitio_portadas').delete().eq('id', id); if(r.error) throw r.error;
  S.abierto = null; E.ok('Foto quitada.');
}

E.VISTAS.apariencia = vistaApariencia; E.CARGAS.apariencia = cargarApariencia;
S.apTema = {}; S.apPort = [];
E.ACC_EXTRA = E.ACC_EXTRA || {};
E.ACC_EXTRA.apGuardar = function(b, correr){ return correr(b, guardar, true); };
E.ACC_EXTRA.apReset = function(b, correr){ return correr(b, reset, true); };
E.ACC_EXTRA.apQuitarFuente = function(b, correr){ return correr(b, function(){ return quitarFuente(b.getAttribute('data-k')); }, true); };
E.ACC_EXTRA.apPortNueva = function(b, correr){ return correr(b, function(){ return portNueva(b.getAttribute('data-s')); }, true); };
E.ACC_EXTRA.apPortMover = function(b, correr){ return correr(null, function(){ return portMover(b.getAttribute('data-id'), b.getAttribute('data-d')); }, true); };
E.ACC_EXTRA.apPortQuitar = function(b, correr){ return correr(b, function(){ return portQuitar(b.getAttribute('data-id')); }, true); };
})();

/* ================= Bloque 8: Espacio (solo Administrador) =================
   Cuánto ocupan las fotos y letras y la base de datos (Supabase, plan gratis),
   qué pesa más, dónde se usa cada foto y botón para borrar lo que ya no se usa. */
(function(){
'use strict';
var E = window.__ET, sb = E.sb, S = E.S, esc = E.esc;
var LIM_BD = 500 * 1024 * 1024, LIM_ARCH = 1024 * 1024 * 1024;
function mb(b){ b = Number(b) || 0; return b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toLocaleString('es-MX', {maximumFractionDigits: b < 100 * 1048576 ? 1 : 0}) + ' MB'; }
function gb(b){ return (b / 1073741824).toLocaleString('es-MX', {maximumFractionDigits: 1}) + ' GB'; }
function nivel(p){ return p >= 90 ? ['r', 'Casi lleno'] : p >= 70 ? ['y', 'Ojo'] : ['g', 'Bien']; }
function graceDias(ruta){ return ruta.indexOf('productos/dia/') === 0 ? 2 : 7; }
async function cargarEspacio(){
  var res = await Promise.all([sb.rpc('et_uso_espacio'), sb.rpc('et_fotos_donde')]);
  if(res[0].error) throw res[0].error; if(res[1].error) throw res[1].error;
  var donde = {}; (res[1].data || []).forEach(function(x){ (donde[x.ruta] = donde[x.ruta] || []).push(x.donde); });
  var u = res[0].data || {}, arch = u.archivos || [];
  S.esp = {r2: {limite: LIM_ARCH, archivos: arch, total: arch.reduce(function(s, a){ return s + Number(a.tam || 0); }, 0)}, donde: donde, bd: Number(u.bd) || 0};
  revisarAlerta();
}
function revisarAlerta(){
  if(!S.esp) return;
  var p = Math.max(S.esp.r2.total / S.esp.r2.limite * 100, S.esp.bd / LIM_BD * 100);
  S.alertaEspacio = p >= 80 ? 'El espacio va al ' + Math.round(p) + ' %. Revisa Ajustes → Espacio y borra lo que ya no se usa.' : '';
}
async function revisarEspacio(){ try{ await cargarEspacio(); if(S.alertaEspacio) E.pintar(); }catch(e){ /* sin aviso si no se pudo revisar */ } }
function barra(usado, limite, titulo, detalle){
  var p = limite ? usado / limite * 100 : 0, n = nivel(p);
  return '<div class="kpi"><small>' + titulo + '</small><b>' + (p < 1 ? (p ? '<1' : '0') : Math.round(p)) + ' %</b>' +
    '<div class="hbar" style="padding:6px 0"><div class="t"><div class="f" style="width:' + Math.max(p ? 1 : 0, Math.min(100, p)).toFixed(1) + '%"></div></div></div>' +
    '<em>' + detalle + ' · <span class="tag ' + n[0] + '">' + n[1] + '</span></em></div>';
}
function mini(a){
  if(/^fuentes\//.test(a.ruta)) return '<div class="ph" aria-hidden="true" style="font-size:20px">Aa</div>';
  return '<div class="ph" aria-hidden="true" style="background-image:url(\'' + esc(E.fotoUrl(a.ruta.replace(/^productos\//, ''))) + '\')"></div>';
}
function nombre(ruta){
  var m = /^productos\/(dia|menu|sitio)\//.exec(ruta);
  return m ? ({dia: 'Foto del menú del día', menu: 'Foto del menú', sitio: 'Foto de la página'})[m[1]] : 'Letra subida';
}
function vistaEspacio(){
  var h = '<h2 style="margin-bottom:6px">Espacio</h2><p style="margin:0 0 12px;color:#5c4f4c">Fotos y letras ocupan el almacenamiento (1 GB gratis); pedidos, menú y textos, la base de datos (500 MB gratis). Lo que ya no se usa se borra solo cada mañana: las fotos del día a los 2 días y lo demás a los 7.</p>';
  if(!S.esp) return h + '<div class="box"><div class="empty">No se pudo leer el espacio. Intenta otra vez en un momento.</div></div>';
  var arch = S.esp.r2.archivos || [], d = S.esp.donde;
  var sinUso = arch.filter(function(a){ return !d[a.ruta]; }), pesoSin = sinUso.reduce(function(s, a){ return s + a.tam; }, 0);
  h += '<div class="kpis">' +
    barra(S.esp.r2.total, S.esp.r2.limite, 'Fotos y letras', mb(S.esp.r2.total) + ' de ' + gb(S.esp.r2.limite)) +
    barra(S.esp.bd, LIM_BD, 'Base de datos', mb(S.esp.bd) + ' de 500 MB') +
    '<div class="kpi"><small>Archivos</small><b>' + arch.length + '</b><em>' + sinUso.length + ' sin uso · ' + mb(pesoSin) + '</em></div></div>';
  h += '<div class="box"><h3>Fotos y letras sin uso (' + sinUso.length + ')</h3>';
  if(!sinUso.length) h += '<div class="empty">Todo lo que está guardado se usa en la página.</div>';
  else {
    h += '<div class="in" style="padding-top:6px"><button class="btn-o btn-s" data-a="abrir" data-k="espTodo">Borrar las ' + sinUso.length + ' sin uso (' + mb(pesoSin) + ')</button></div>';
    if(S.abierto === 'espTodo') h += '<div class="inline">¿Borrar <b>' + sinUso.length + '</b> archivos que ya no se usan? No se puede deshacer, pero ninguno sale en la página.<div class="acts"><button class="btn-o" data-a="cerrar">Volver</button><button class="btn-r" data-a="espBorrarTodo">Sí, borrar</button></div></div>';
    sinUso.slice().sort(function(a, b){ return b.tam - a.tam; }).slice(0, 60).forEach(function(a){
      var dias = Math.max(0, graceDias(a.ruta) - Math.floor((Date.now() - Date.parse(a.subido)) / 86400000));
      h += '<div class="row">' + mini(a) + '<div class="nm"><b>' + nombre(a.ruta) + ' · ' + mb(a.tam) + '</b><small>Subida ' + esc(E.fechaHoraMX(a.subido)) + '</small><small>' + (dias ? 'Se borra sola en ' + dias + (dias === 1 ? ' día' : ' días') : 'Se borra sola mañana temprano') + '</small></div>' +
        '<div class="ctl"><button class="btn-o btn-s" data-a="espBorrar" data-r="' + esc(a.ruta) + '">Borrar</button></div></div>';
    });
  }
  h += '</div>';
  var top = arch.slice().sort(function(a, b){ return b.tam - a.tam; }).slice(0, 15);
  h += '<div class="box"><h3>Lo que más pesa</h3>' + (top.length ? top.map(function(a){
    var u = d[a.ruta];
    return '<div class="row">' + mini(a) + '<div class="nm"><b>' + mb(a.tam) + ' · ' + nombre(a.ruta) + '</b><small>' + (u ? esc(u.slice(0, 3).join(' · ')) + (u.length > 3 ? ' y ' + (u.length - 3) + ' más' : '') : 'No sale en la página') + '</small></div>' +
      (u ? '<span class="tag y">En uso</span>' : '<span class="tag g">Sin uso</span>') + '</div>'; }).join('') : '<div class="empty">Todavía no hay fotos subidas desde el panel.</div>') + '</div>';
  return h;
}
async function quitar(ruta){
  if(S.esp && S.esp.donde[ruta]) throw new Error('Esa foto se está usando en la página.');
  var i = ruta.indexOf('/'), r = await sb.storage.from(ruta.slice(0, i)).remove([ruta.slice(i + 1)]);
  if(r.error) throw r.error;
  if(!r.data || !r.data.length) throw new Error('No se pudo borrar ese archivo.');
}
async function borrarUna(ruta){
  await quitar(ruta);
  E.ok('Archivo borrado.'); await cargarEspacio();
}
async function borrarTodo(){
  var d = S.esp.donde, lista = (S.esp.r2.archivos || []).filter(function(a){ return !d[a.ruta]; }), n = 0, fallas = 0;
  for(var i = 0; i < lista.length; i++){ try{ await quitar(lista[i].ruta); n++; }catch(e){ fallas++; } }
  S.abierto = null; E.ok('Se borraron ' + n + ' archivos' + (fallas ? ' (' + fallas + ' no se pudieron: ya se usan o falló la conexión)' : '') + '.');
  await cargarEspacio();
}
E.VISTAS.espacio = vistaEspacio; E.CARGAS.espacio = cargarEspacio; E.revisarEspacio = revisarEspacio;
E.ACC_EXTRA = E.ACC_EXTRA || {};
E.ACC_EXTRA.espBorrar = function(b, correr){ return correr(b, function(){ return borrarUna(b.getAttribute('data-r')); }, true); };
E.ACC_EXTRA.espBorrarTodo = function(b, correr){ return correr(b, borrarTodo, true); };
})();

/* ================= Bloque 9: Datos bancarios (solo Administrador) =================
   Una cuenta por sucursal. El cliente solo los ve al pagar por transferencia, con su pedido. */
(function(){
'use strict';
var E = window.__ET, sb = E.sb, S = E.S, esc = E.esc, val = E.val;
var BANCOS = ['BBVA','Banorte','Santander','Banamex','HSBC','Scotiabank','Inbursa','Banco Azteca','BanCoppel','Banregio','Afirme','Hey Banco','Nu','Mercado Pago','Spin by OXXO','Klar','Stori'];
async function cargarBanco(){
  await E.cargarSucursales();
  var r = await sb.from('sucursal_banco').select('*'); if(r.error) throw r.error;
  S.banco = {}; (r.data || []).forEach(function(b){ S.banco[b.sucursal] = b; });
}
function soloDigitos(v){ return String(v || '').replace(/\D/g, ''); }
function clabeOk(c){   // dígito verificador de la CLABE (pesos 3, 7, 1)
  if(!/^\d{18}$/.test(c)) return false;
  var p = [3, 7, 1], s = 0; for(var i = 0; i < 17; i++) s += (Number(c[i]) * p[i % 3]) % 10;
  return (10 - s % 10) % 10 === Number(c[17]);
}
function tarjetaOk(t){   // algoritmo de Luhn
  if(!/^\d{16}$/.test(t)) return false;
  var s = 0; for(var i = 0; i < 16; i++){ var d = Number(t[15 - i]); if(i % 2){ d *= 2; if(d > 9) d -= 9; } s += d; }
  return s % 10 === 0;
}
function ultimos(n){ return '•••• ' + String(n).slice(-4); }
function respaldo(){ for(var i = 0; i < S.sucs.length; i++){ if(S.banco[S.sucs[i].id]) return S.sucs[i]; } return null; }
function formBanco(s, b, k){
  b = b || {};
  return '<div class="inline"><datalist id="bkLista">' + BANCOS.map(function(x){ return '<option value="' + esc(x) + '">'; }).join('') + '</datalist>' +
    '<div class="grid2"><div class="fld"><label for="bkB' + k + '">Banco</label><input id="bkB' + k + '" type="text" list="bkLista" maxlength="40" value="' + esc(b.banco) + '" autocomplete="off"></div>' +
    '<div class="fld"><label for="bkT' + k + '">A nombre de (titular)</label><input id="bkT' + k + '" type="text" maxlength="80" value="' + esc(b.titular) + '" autocomplete="off"></div></div>' +
    '<div class="grid2"><div class="fld"><label for="bkC' + k + '">CLABE (18 dígitos)</label><input id="bkC' + k + '" type="text" inputmode="numeric" maxlength="22" value="' + esc(b.clabe) + '" autocomplete="off"></div>' +
    '<div class="fld"><label for="bkN' + k + '">Número de tarjeta (16 dígitos, opcional)</label><input id="bkN' + k + '" type="text" inputmode="numeric" maxlength="22" value="' + esc(b.tarjeta) + '" autocomplete="off"></div></div>' +
    '<div class="fld"><div class="note">Pon al menos la CLABE o la tarjeta. Revisamos que los números estén completos y bien escritos.</div></div>' +
    '<div class="acts"><button class="btn-o" data-a="cerrar">Cancelar</button><button class="btn-r" data-a="bkGuardar" data-s="' + esc(s.id) + '" data-k="' + k + '">Guardar datos</button></div></div>';
}
function vistaBanco(){
  var h = '<h2 style="margin-bottom:6px">Datos bancarios</h2><p style="margin:0 0 12px;color:#5c4f4c">Cuando un cliente elige pagar por transferencia, al confirmar su pedido ve estos datos con el total y su folio como concepto, y un botón para mandar el comprobante por WhatsApp a la sucursal. No se muestran a nadie más.</p>';
  if(!S.banco) return h + '<div class="box"><div class="empty">Cargando…</div></div>';
  var r = respaldo();
  h += '<div class="box">';
  S.sucs.forEach(function(s, k){
    var b = S.banco[s.id];
    var det = b ? esc(b.banco) + ' · ' + esc(b.titular) + (b.clabe ? ' · CLABE ' + ultimos(b.clabe) : '') + (b.tarjeta ? ' · Tarjeta ' + ultimos(b.tarjeta) : '')
      : (r ? 'Sin datos propios: se muestran los de ' + esc(r.nombre) + '.' : 'Sin datos: los clientes tendrán que pedirlos por WhatsApp.');
    h += '<div class="row"><div class="nm"><b>' + esc(s.nombre) + '</b><small>' + det + '</small></div>' +
      '<span class="tag ' + (b ? 'y' : 'g') + '">' + (b ? 'Con datos' : 'Sin datos') + '</span>' +
      '<div class="ctl"><button class="btn-p btn-s" data-a="abrir" data-k="bkE:' + k + '">' + (b ? 'Editar' : 'Agregar datos') + '</button>' +
      (b ? '<button class="btn-o btn-s" data-a="abrir" data-k="bkQ:' + k + '">Quitar</button>' : '') + '</div>';
    if(S.abierto === 'bkE:' + k) h += formBanco(s, b, k);
    if(S.abierto === 'bkQ:' + k) h += '<div class="inline">¿Quitar los datos bancarios de <b>' + esc(s.nombre) + '</b>?' + (r && r.id !== s.id ? '' : ' Los clientes de esta sucursal tendrán que pedirlos por WhatsApp.') +
      '<div class="acts"><button class="btn-o" data-a="cerrar">Volver</button><button class="btn-r" data-a="bkQuitar" data-s="' + esc(s.id) + '">Sí, quitar</button></div></div>';
    h += '</div>';
  });
  return h + '</div>';
}
async function guardarBanco(suc, k){
  var banco = val('bkB' + k).replace(/\s+/g, ' ').trim(), titular = val('bkT' + k).replace(/\s+/g, ' ').trim();
  var clabe = soloDigitos(val('bkC' + k)), tarjeta = soloDigitos(val('bkN' + k));
  if(banco.length < 2) throw new Error('Escribe el banco.');
  if(titular.length < 3) throw new Error('Escribe a nombre de quién está la cuenta.');
  if(!clabe && !tarjeta) throw new Error('Pon la CLABE o el número de tarjeta.');
  if(clabe && !clabeOk(clabe)) throw new Error('La CLABE no es válida: deben ser 18 dígitos. Revísala, puede tener un número cambiado.');
  if(tarjeta && !tarjetaOk(tarjeta)) throw new Error('El número de tarjeta no es válido: deben ser 16 dígitos. Revísalo.');
  var r = await sb.from('sucursal_banco').upsert({sucursal: suc, banco: banco, titular: titular, clabe: clabe || null, tarjeta: tarjeta || null, actualizado: new Date().toISOString()}, {onConflict: 'sucursal'});
  if(r.error) throw r.error;
  S.abierto = null; E.ok('Datos bancarios guardados para ' + E.sucNombre(suc) + '.');
}
async function quitarBanco(suc){
  var r = await sb.from('sucursal_banco').delete().eq('sucursal', suc); if(r.error) throw r.error;
  S.abierto = null; E.ok('Se quitaron los datos bancarios de ' + E.sucNombre(suc) + '.');
}
E.VISTAS.banco = vistaBanco; E.CARGAS.banco = cargarBanco;
E.ACC_EXTRA = E.ACC_EXTRA || {};
E.ACC_EXTRA.bkGuardar = function(b, correr){ return correr(b, function(){ return guardarBanco(b.getAttribute('data-s'), b.getAttribute('data-k')); }, true); };
E.ACC_EXTRA.bkQuitar = function(b, correr){ return correr(b, function(){ return quitarBanco(b.getAttribute('data-s')); }, true); };
E.bancoValida = {clabe: clabeOk, tarjeta: tarjetaOk};
})();

/* ================= Bloque 4: eventos ================= */
(function(){
'use strict';
var E = window.__ET, S = E.S;
var ocupado = false;

/* ---- Estados de carga ---- */
function cargandoPanel(texto){
  var fila = '<div class="sk-row"><div style="flex:1"><div class="sk-l sk" style="width:55%;margin-bottom:8px"></div><div class="sk-l sk" style="width:30%"></div></div><div class="sk-btn sk"></div></div>';
  var caja = '<div class="sk-box" aria-hidden="true"><div class="sk-t sk"></div>' + fila + fila + fila + '</div>';
  return '<div class="loading" role="status"><span class="spin" aria-hidden="true"></span>' + E.esc(texto || 'Cargando…') + '</div>' + caja + caja;
}
/* Pone el botón en "ocupado" (con su texto), muestra la barrita de arriba y regresa todo al terminar */
function textoOcupado(btn){
  var f = btn && btn.closest ? btn.closest('.form, .inline, .login, .box') : null;
  var archivo = f && Array.prototype.some.call(f.querySelectorAll('input[type=file]'), function(i){ return i.files && i.files.length; });
  return archivo ? 'Subiendo foto…' : 'Guardando…';
}
function marcarOcupado(btn, texto){
  document.body.classList.add('ocupado');
  E.$('app').setAttribute('aria-busy', 'true');
  if(!btn) return null;
  var antes = btn.innerHTML;
  btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  btn.innerHTML = '<span class="spin" aria-hidden="true"></span>' + E.esc(texto);
  return antes;
}
function quitarOcupado(btn, antes){
  document.body.classList.remove('ocupado');
  E.$('app').removeAttribute('aria-busy');
  if(btn && document.body.contains(btn)){ btn.disabled = false; btn.removeAttribute('aria-busy'); btn.innerHTML = antes; }
}
async function correr(btn, fn, recargar){
  if(ocupado) return;
  ocupado = true;
  var antes = marcarOcupado(btn, textoOcupado(btn));
  S.msg = null;
  try{ await fn(); if(recargar) await E.CARGAS[S.tab](); }
  catch(e){ E.fallo(e); }
  finally{ ocupado = false; quitarOcupado(btn, antes); E.pintar(); }
}
async function conBoton(btn, texto, fn){
  if(ocupado) return;
  ocupado = true;
  var antes = marcarOcupado(btn, texto);
  try{ await fn(); }
  finally{ ocupado = false; quitarOcupado(btn, antes); }
}

var ACC = {
  login: function(b){ return conBoton(b, 'Entrando…', function(){ return E.accionLogin('login'); }); },
  alta: function(b){ return conBoton(b, 'Creando cuenta…', function(){ return E.accionLogin('alta'); }); },
  olvido: function(b){ return conBoton(b, 'Enviando…', function(){ return E.accionLogin('olvido'); }); },
  nueva: function(b){ return conBoton(b, 'Guardando…', function(){ return E.accionLogin('nueva'); }); },
  modo: function(b){ S.modo = b.getAttribute('data-m'); S.msg = null; E.pintar(); },
  salir: function(){ return E.salir(); },
  tab: function(b){ S.tab = b.getAttribute('data-t'); S.abierto = null; S.msg = null; S.ultimo = null; S.codigoNuevo = null; E.pintar(); E.$('app').innerHTML = cargandoPanel('Cargando ' + (b.getAttribute('data-l') || b.textContent).trim().toLowerCase() + '…'); E.$('app').setAttribute('aria-busy', 'true'); return E.cargarTab().then(function(){ E.$('app').removeAttribute('aria-busy'); }); },
  abrir: function(b){ var k = b.getAttribute('data-k'); S.abierto = (S.abierto === k ? null : k); S.msg = null; E.pintar(); var f = document.querySelector('.form input, .inline input, .inline select'); if(f && S.abierto) f.focus(); },
  cerrar: function(){ S.abierto = null; E.pintar(); },
  costoSave: function(b){ return correr(b, function(){ return E.guardarCosto(b.getAttribute('data-k'), b.getAttribute('data-n'), b.getAttribute('data-g') === '1'); }, S.tab === 'costos'); },
  fDia: function(b){ S.filtroDia = b.getAttribute('data-c'); E.pintar(); },
  diaNuevo: function(b){ return correr(b, E.diaNuevo); },
  diaEdit: function(b){ return correr(b, function(){ return E.diaEdit(b.getAttribute('data-id')); }); },
  diaTog: function(b){ var p = E.diaPorId(b.getAttribute('data-id')); return correr(null, function(){ return E.diaUpdate(p.id, {disponible: !p.disponible}); }); },
  diaMas: function(b){ var p = E.diaPorId(b.getAttribute('data-id')); return correr(null, function(){ return E.diaUpdate(p.id, {cantidad: p.cantidad + 1}); }); },
  diaMenos: function(b){ var p = E.diaPorId(b.getAttribute('data-id')); if(p.cantidad < 1) return; return correr(null, function(){ return E.diaUpdate(p.id, {cantidad: p.cantidad - 1}); }); },
  diaAgo: function(b){ return correr(null, function(){ return E.diaUpdate(b.getAttribute('data-id'), {cantidad: 0}); }); },
  diaBorrar: function(b){ return correr(b, async function(){ var r = await E.sb.from('productos_dia').delete().eq('id', b.getAttribute('data-id')); if(r.error) throw r.error; S.abierto = null; E.ok('Producto borrado del menú de hoy.'); }, true); },
  copiarAyer: function(b){ return correr(b, E.copiarAyer); },
  promoOff: function(b){ return correr(b, async function(){
    var tabla = b.getAttribute('data-t'); if(tabla !== 'productos_dia' && tabla !== 'menu_items') return;
    var r = await E.sb.from(tabla).update({promo_tipo:null, promo_n:null, promo_m:null, promo_valor:null}).eq('id', b.getAttribute('data-id'));
    if(r.error) throw r.error; E.ok('Promoción quitada.'); }, true); },
  menuNuevo: function(b){ return correr(b, E.menuNuevo); },
  menuEdit: function(b){ return correr(b, function(){ return E.menuEdit(b.getAttribute('data-id')); }); },
  menuTog: function(b){ return correr(null, function(){ return E.menuTog(b.getAttribute('data-id')); }); },
  opcNuevo: function(b){ return correr(b, function(){ return E.opcNuevo(b.getAttribute('data-p')); }); },
  opcEdit: function(b){ return correr(b, function(){ return E.opcEdit(b.getAttribute('data-id')); }); },
  opcTog: function(b){ return correr(null, function(){ return E.opcTog(b.getAttribute('data-id')); }); },
  baseSave: function(b){ return correr(b, E.baseSave); },
  fCaja: function(b){ S.filtroCaja = b.getAttribute('data-c'); E.pintar(); },
  add: function(b){ E.agregar(b.getAttribute('data-o'), b.getAttribute('data-id'), b.getAttribute('data-t')); },
  tMas: function(b){ var l = S.ticket[+b.getAttribute('data-i')]; if(l) E.agregar(l.origen, l.id, l.tamano); },
  tMenos: function(b){ var i = +b.getAttribute('data-i'); var l = S.ticket[i]; if(!l) return; l.cantidad--; if(l.cantidad <= 0) S.ticket.splice(i, 1); E.repintarCaja(); },
  tVaciar: function(){ S.ticket = []; E.repintarCaja(); },
  pago: function(b){ S.pago = b.getAttribute('data-p'); E.repintarCaja(); },
  cobrar: function(b){ return correr(b, E.cobrar); },
  pedNuevo: function(b){ return correr(b, E.pedNuevo); },
  salCobrar: function(b){ return correr(b, function(){ return E.salCobrar(b.getAttribute('data-id'), b.getAttribute('data-p')); }); },
  cvOk: function(b){ return correr(b, function(){ return E.cvOk(b.getAttribute('data-id')); }); },
  corteOk: function(b){ return correr(b, E.corteOk); },
  per: function(b){ S.periodo = b.getAttribute('data-p'); if(S.periodo === 'rango'){ E.pintar(); return; } return correr(null, E.cargarResumen); },
  rangoOk: function(b){ S.desde = E.val('rD'); S.hasta = E.val('rH'); return correr(b, E.cargarResumen); },
  reabrir: function(b){ return correr(b, function(){ return E.reabrir(b.getAttribute('data-f'), b.getAttribute('data-s')); }); },
  rsuc: function(b){ S.rsuc = b.getAttribute('data-s'); return correr(null, E.cargarResumen); },
  sucGuardar: function(b){ return correr(b, function(){ return E.sucGuardar(b.getAttribute('data-id')); }); },
  copiarMenu: function(b){ return correr(b, E.copiarMenu); },
  enlEstado: function(b){ return correr(b, function(){ return E.enlEstado(b.getAttribute('data-id'), b.getAttribute('data-e')); }); },
  enlEntregar: function(b){ return correr(b, function(){ return E.enlEntregar(b.getAttribute('data-id'), b.getAttribute('data-p')); }); },
  enlCancelar: function(b){ return correr(b, function(){ return E.enlCancelar(b.getAttribute('data-id')); }); },
  enlWa: function(b){ E.enlWa(b.getAttribute('data-id'), b.getAttribute('data-m')); },
  enlTog: function(b){ return correr(b, E.enlTog); },
  enlAjustes: function(b){ return correr(b, E.enlAjustes); },
  fondoOk: function(b){ return correr(b, E.fondoOk); },
  excel: function(){ E.excel(); },
  desOk: function(b){ return correr(b, function(){ return E.desOk(b.getAttribute('data-id')); }); },
  react: function(b){ return correr(b, function(){ return E.react(b.getAttribute('data-id')); }); },
  sesCerrar: function(b){ return correr(b, function(){ return E.sesCerrar(b.getAttribute('data-id')); }); },
  invCrear: function(b){ return correr(b, E.invCrear); },
  invOff: function(b){ return correr(b, function(){ return E.invOff(b.getAttribute('data-id')); }); },
  invCopiar: function(){ if(navigator.clipboard) navigator.clipboard.writeText(S.codigoNuevo).then(function(){ E.ok('Código copiado.'); E.pintar(); }); },
  invWa: function(){ window.open('https://wa.me/?text=' + encodeURIComponent(E.invTexto()), '_blank', 'noopener,noreferrer'); }
};
/* Acciones del Bloque 5 (contenido del sitio) */
Object.keys(E.ACC_EXTRA || {}).forEach(function(k){ ACC[k] = function(b){ return E.ACC_EXTRA[k](b, correr); }; });

document.addEventListener('click', function(e){
  var b = e.target.closest('[data-a]');
  if(!b || b.tagName === 'INPUT' || b.disabled) return;
  var f = ACC[b.getAttribute('data-a')];
  if(f){ e.preventDefault(); f(b); }
});
document.addEventListener('change', function(e){
  var t = e.target;
  if(t.id === 'prT'){ E.promoTipoCambio(); return; }
  if(t.id === 'sucSel'){
    if(ocupado){ t.value = S.suc; return; }
    E.cambiarSucursal(t.value); E.pintar();
    E.$('app').innerHTML = cargandoPanel('Cambiando a ' + E.sucNombre(S.suc) + '…');
    E.cargarTab(); return;
  }
  if(t.getAttribute('data-a') === 'perSuc'){
    correr(null, function(){ return E.perSuc(t.getAttribute('data-id'), t.value); }); return;
  }
  if(t.getAttribute('data-a') === 'diaQty'){
    var n = parseInt(t.value, 10); if(!(n >= 0)) n = 0;
    correr(null, function(){ return E.diaUpdate(t.getAttribute('data-id'), {cantidad: n}); });
  }
});
document.addEventListener('input', function(e){
  var t = e.target;
  if(t.id === 'cBus'){ S.buscaCaja = t.value; var p = E.$('cProds'); if(p) E.repintarCaja(); }
  if(t.id === 'coR' || t.id === 'coC') E.actualizarEsperado();
});
document.addEventListener('keydown', function(e){
  if(e.key !== 'Enter') return;
  var t = e.target; if(!t || t.tagName !== 'INPUT') return;
  var m = {lgE:'login', lgP:'login', alC:'alta', alP:'alta', olE:'olvido', nvP:'nueva'}[t.id];
  if(m){ e.preventDefault(); E.accionLogin(m); }
});

/* Avisos de pedidos en línea: revisa cada 20 segundos */
var previos = null;
function sonar(){
  try{
    var C = window.AudioContext || window.webkitAudioContext; if(!C) return;
    var ctx = sonar.ctx || (sonar.ctx = new C());
    [0, 0.18].forEach(function(dt){
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, ctx.currentTime + dt);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + dt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dt + 0.15);
      o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + dt); o.stop(ctx.currentTime + dt + 0.16);
    });
  }catch(e){}
}
async function revisarPedidos(){
  if(!S.user || !S.perfil || !S.perfil.activo || !S.suc || ocupado || document.hidden) return;
  try{
    if(S.tab === 'enlinea' && !S.abierto){
      await E.cargarEnLinea();
      if(!ocupado && S.tab === 'enlinea' && !S.abierto) E.pintar();
    } else {
      S.nuevosEnLinea = await E.contarNuevos();
      E.pintarBarra();
    }
    if(previos !== null && S.nuevosEnLinea > previos) sonar();
    previos = S.nuevosEnLinea;
  }catch(e){}
}
setInterval(revisarPedidos, 20000);

E.iniciar();
})();
